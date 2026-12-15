import type { Page } from '@playwright/test';
import { test, expect } from '../ayudas/base';
import { consulta } from '../ayudas/base-de-datos';
import { Persona } from '../ayudas/personas';

/**
 * Pedidos del dueño del 2026-12-08 sobre el perfil, en un navegador real y con dos personas:
 *  - los rubros en los que trabaja, con título y profesión (y «Elegir mis rubros» en el propio si no eligió ninguno);
 *  - «Ofrezco mis servicios» es solo un botón con su «i»;
 *  - «Ver lo que construiste este año» va en la tarjeta de «Trabajos completados por categoría», y el código de invitación debajo de esa tarjeta;
 *  - experiencia y currículum descargable, encendidos desde un engranaje (Privacidad 1.7).
 * Y uno de la portada del mismo día: la oferta de lanzamiento («Primeras 2.000 personas…») se cuenta en el aviso de la beta y dice que se usa a partir del fin
 * de la beta (la sección de la portada que la repite, del rediseño del 2026-12-09, aclara lo mismo).
 */
const capturar = async (page: Page, ruta: string) => {
  await page.waitForTimeout(700); // que terminen las transiciones
  await page.screenshot({ path: ruta, fullPage: true });
};
const idDe = async (correo: string) => (await consulta<{ id: string }>('SELECT id FROM users WHERE lower(email) = lower($1)', [correo]))[0].id;
const PDF = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n');

test('portada: el aviso de la beta cuenta la oferta de lanzamiento y dice que se usa a partir del fin de la beta', async ({ page }, info) => {
  test.setTimeout(120_000);
  const fase = (await (await page.request.get('/api/config/phase')).json())?.data;
  await page.goto('/');
  // La portada lleva dos títulos de nivel 1 (el de la página y el de la presentación): alcanza con ver el primero.
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible({ timeout: 20_000 });
  const beneficio = page.getByTestId('beneficio-de-lanzamiento');
  if (!fase?.isBeta) {
    // Fuera de la beta el aviso amarillo no existe (el verde dice que ya empezó).
    await expect(beneficio).toHaveCount(0);
    return;
  }
  await expect(beneficio).toBeVisible();
  await expect(beneficio).toContainText('2.000');
  await expect(beneficio).toContainText('a partir del fin de la beta');
  // La oferta se cuenta SOLO en el aviso de la beta (2026-12-10: «mostrarlo solo en "Estás en la beta de DOAPP"»): la portada no tiene una sección propia.
  await expect(page.getByTestId('oferta-de-lanzamiento')).toHaveCount(0);
  await capturar(page, info.outputPath('00-portada-aviso-de-la-beta-claro.png'));
  await page.evaluate(() => document.documentElement.classList.add('dark'));
  await page.setViewportSize({ width: 390, height: 844 });
  await capturar(page, info.outputPath('00-portada-aviso-de-la-beta-celular-oscuro.png'));
});

test('perfil: rubros a la vista, botón de servicios con su «i» y tarjetas en su lugar', async ({ page }, info) => {
  test.setTimeout(180_000);
  const ana = Persona.nueva(page, 'rubros');
  await ana.darseDeAlta();
  const id = await idDe(ana.correo);

  // Ofrece servicios y todavía no eligió rubros: el perfil propio le ofrece elegirlos.
  await consulta("UPDATE users SET role = 'both', profession = NULL, work_categories = '{}', work_any_category = false WHERE id = $1", [id]);
  await page.goto(`/profile/${id}`);
  const elegir = page.getByTestId('elegir-mis-rubros');
  await expect(elegir).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('rubros-del-perfil')).toContainText('Rubros en los que trabajás');
  await expect(elegir).toHaveAttribute('href', '/settings?tab=address');

  // Con rubros y profesión: se ven con su título.
  await consulta("UPDATE users SET profession = 'Plomero matriculado', work_categories = ARRAY['plomeria'] WHERE id = $1", [id]);
  await page.reload();
  const rubros = page.getByTestId('rubros-del-perfil');
  await expect(rubros).toBeVisible({ timeout: 20_000 });
  await expect(rubros.getByTestId('profesion-del-perfil')).toHaveText('Plomero matriculado');
  await expect(rubros.getByTestId('rubro-del-perfil')).toHaveCount(1);
  await expect(page.getByTestId('elegir-mis-rubros')).toHaveCount(0);

  // «Ofrezco mis servicios»: el botón y la «i»; la explicación sale al pasar por la «i», no como párrafo.
  const servicios = page.getByTestId('ofrezco-mis-servicios');
  await expect(servicios.getByRole('switch')).toBeVisible();
  await expect(page.getByText('Siempre podés publicar trabajos y postularte')).toHaveCount(0);
  await servicios.getByTestId('info-icono').hover();
  await expect(page.getByRole('tooltip')).toContainText('Siempre podés publicar trabajos y postularte');
  await page.mouse.move(0, 0);

  // «Ver lo que construiste este año» dentro de la tarjeta por categoría, y el código de invitación debajo.
  const categorias = page.getByTestId('tarjeta-por-categoria');
  await expect(categorias.getByTestId('enlace-mi-resumen')).toBeVisible();
  const invitacion = page.getByTestId('tarjeta-codigo-de-invitacion');
  if ((await invitacion.count()) > 0) {
    const [arriba, abajo] = [await categorias.boundingBox(), await invitacion.boundingBox()];
    expect(abajo!.y).toBeGreaterThan(arriba!.y + arriba!.height - 1);
  }
  await capturar(page, info.outputPath('01-perfil-propio-claro.png'));
  await page.evaluate(() => document.documentElement.classList.add('dark'));
  await capturar(page, info.outputPath('02-perfil-propio-oscuro.png'));
  await page.setViewportSize({ width: 390, height: 844 });
  await capturar(page, info.outputPath('03-perfil-propio-celular-oscuro.png'));
});

test('experiencia y currículum: se encienden desde el engranaje, se cargan y otra persona los ve y descarga', async ({ page, otraPersona }, info) => {
  test.setTimeout(300_000);
  const ana = Persona.nueva(page, 'cv');
  await ana.darseDeAlta();
  const visita = Persona.nueva(await otraPersona(), 'recluta');
  await visita.darseDeAlta();
  const id = await idDe(ana.correo);
  await consulta("UPDATE users SET role = 'both' WHERE id = $1", [id]);

  // Nace apagada: ni la dueña ve la sección hasta encenderla.
  await page.goto(`/profile/${id}`);
  const engranaje = page.getByTestId('engranaje-del-perfil');
  await expect(engranaje).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('experiencia-del-perfil')).toHaveCount(0);
  await engranaje.click();
  const ajustes = page.getByTestId('ajustes-del-perfil');
  await expect(ajustes).toBeVisible();
  const interruptor = ajustes.getByRole('switch', { name: 'Mostrar experiencia y currículum en mi perfil' });
  await expect(interruptor).toHaveAttribute('aria-checked', 'false');
  await capturar(page, info.outputPath('01-engranaje-abierto.png'));
  await interruptor.click();
  await expect(interruptor).toHaveAttribute('aria-checked', 'true');
  // «Configurar el perfil» es una ventana desde el 2026-12-11 (pedido del dueño): se cierra para volver al perfil.
  await page.keyboard.press('Escape');
  await expect(ajustes).toBeHidden();
  const seccion = page.getByTestId('experiencia-del-perfil');
  await expect(seccion).toBeVisible();

  // Cargar un puesto: Enter no guarda (solo el botón). Editar y subir el currículum van en una ventana desde el 2026-12-11 (pedido del dueño);
  // en la tarjeta del perfil solo se descarga.
  await seccion.getByTestId('editar-experiencia').click();
  const ventana = page.getByTestId('ventana-de-experiencia');
  const editor = ventana.getByTestId('editor-de-experiencia');
  await editor.getByLabel('Qué hacías').fill('Desarrolladora backend');
  await editor.getByLabel('Qué hacías').press('Enter');
  await expect(editor).toBeVisible();
  await editor.getByLabel('Dónde (opcional)').fill('Estudio Norte');
  await editor.getByLabel('Desde').fill('2021-03');
  await editor.getByLabel('Trabajo acá actualmente').check();
  await editor.getByLabel('Qué lograste o con qué trabajabas (opcional)').fill('Node, PostgreSQL y pagos con Mercado Pago');
  await editor.getByTestId('guardar-experiencia').click();
  const puesto = seccion.getByTestId('puesto-de-experiencia');
  await expect(puesto).toContainText('Desarrolladora backend', { timeout: 20_000 });
  await expect(puesto).toContainText('marzo 2021 – actualidad');

  // Subir el currículum (PDF), desde la ventana; al cerrarla la tarjeta lo ofrece para descargar.
  await seccion.getByTestId('editar-experiencia').click();
  await ventana.getByTestId('elegir-curriculum').setInputFiles({ name: 'mi-cv.pdf', mimeType: 'application/pdf', buffer: PDF });
  await expect(ventana.getByTestId('curriculum-subido')).toBeVisible({ timeout: 20_000 });
  await page.keyboard.press('Escape');
  await expect(ventana).toBeHidden();
  await expect(seccion.getByTestId('curriculum-en-la-tarjeta')).toBeVisible();
  await capturar(page, info.outputPath('02-experiencia-propia-claro.png'));
  await page.evaluate(() => document.documentElement.classList.add('dark'));
  await capturar(page, info.outputPath('03-experiencia-propia-oscuro.png'));

  // Otra persona la ve y descarga el PDF.
  await visita.page.goto(`/profile/${id}`);
  const ajena = visita.page.getByTestId('experiencia-del-perfil');
  await expect(ajena).toBeVisible({ timeout: 20_000 });
  await expect(ajena.getByTestId('puesto-de-experiencia')).toContainText('Estudio Norte');
  await expect(visita.page.getByTestId('engranaje-del-perfil')).toHaveCount(0);
  const [descarga] = await Promise.all([visita.page.waitForEvent('download'), ajena.getByTestId('descargar-curriculum').click()]);
  expect(descarga.suggestedFilename()).toMatch(/^curriculum-.+\.pdf$/);
  await visita.page.setViewportSize({ width: 390, height: 844 });
  await capturar(visita.page, info.outputPath('04-experiencia-vista-por-otra-persona-celular.png'));

  // Apagada desde el engranaje: desaparece para los demás y el PDF deja de descargarse.
  await engranaje.click();
  await expect(interruptor).toBeVisible();
  await interruptor.click();
  await expect(interruptor).toHaveAttribute('aria-checked', 'false');
  await visita.page.reload();
  await expect(visita.page.getByRole('tab', { name: 'Publicaciones' })).toBeVisible({ timeout: 20_000 });
  await expect(visita.page.getByTestId('experiencia-del-perfil')).toHaveCount(0);
  expect((await visita.page.request.get(`/api/users/${id}/curriculum`)).status()).toBe(404);

  // Quitar el PDF (se vuelve a encender para ver la sección).
  await interruptor.click();
  await expect(interruptor).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Escape');
  await expect(ajustes).toBeHidden();
  await seccion.getByTestId('editar-experiencia').click();
  await ventana.getByRole('button', { name: 'Quitar' }).click();
  await ventana.getByTestId('confirmar-quitar-curriculum').click();
  await expect(ventana.getByTestId('curriculum-subido')).toHaveCount(0, { timeout: 20_000 });
  await page.keyboard.press('Escape');
  await expect(seccion.getByTestId('curriculum-en-la-tarjeta')).toHaveCount(0);
  const [{ cv }] = await consulta<{ cv: string | null }>('SELECT cv_file AS cv FROM users WHERE id = $1', [id]);
  expect(cv).toBeNull();
});
