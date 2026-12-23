import type { Page } from '@playwright/test';
import { test, expect } from '../ayudas/base';
import { consulta } from '../ayudas/base-de-datos';
import { Persona } from '../ayudas/personas';
import { idDeLaCuenta, trabajoAbierto } from '../ayudas/trabajos-de-prueba';

/**
 * Pedido del dueño del 2026-12-10, en un navegador real:
 *  - quien publicó un trabajo abierto ve «Personas que podrían hacer este trabajo» (carrusel), con las etiquetas de cercanía y rubro, e invita a una persona a postularse;
 *  - la persona invitada recibe el aviso en DOAPP y ve «Te invitaron a postularte» en el trabajo;
 *  - quien busca trabajo ve «Trabajos para vos» en el inicio, el carrusel pide más al llegar al final y, si no da su ubicación, se mide desde la dirección de su perfil y se lo dice.
 * Claro y oscuro, en computadora y en celular, sin desborde.
 */
const RUBRO = 'plomeria';

const sinDesborde = async (page: Page) => {
  const sobra = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(sobra, 'la página no debe desbordar a lo ancho').toBeLessThanOrEqual(1);
};

const capturar = async (page: Page, ruta: string) => {
  await page.waitForTimeout(700); // que terminen las transiciones
  await page.screenshot({ path: ruta, fullPage: false });
};

/** La web decide claro u oscuro al abrirse; para mirar el otro modo se pone la clase que usa Tailwind (igual que el botón de modo). */
const ponerModo = async (page: Page, modo: 'claro' | 'oscuro') => {
  await page.evaluate((oscuro) => document.documentElement.classList.toggle('dark', oscuro), modo === 'oscuro');
  expect(await page.evaluate(() => document.documentElement.classList.contains('dark'))).toBe(modo === 'oscuro');
};

async function armarEscena(page: Page, otraPersona: () => Promise<Page>) {
  const cliente = Persona.nueva(page, 'invita');
  await cliente.darseDeAlta();
  const paginaDeQuienTrabaja = await otraPersona();
  const trabajadora = Persona.nueva(paginaDeQuienTrabaja, 'invitada');
  await trabajadora.darseDeAlta();
  const clienteId = await idDeLaCuenta(cliente.correo);
  const trabajadoraId = await idDeLaCuenta(trabajadora.correo);
  const jobId = await trabajoAbierto({ titulo: 'Arreglar la canilla del baño', clienteId });
  // El trabajo y la persona están en Corrientes, a menos de 1 km: «Cerca del trabajo» y «Hace este rubro».
  await consulta('UPDATE jobs SET category = $2, latitude = -27.4698, longitude = -58.8306 WHERE id = $1', [jobId, RUBRO]);
  await consulta(
    "UPDATE users SET role = 'both', profession = 'Plomero matriculado', work_categories = ARRAY[$2], work_any_category = false, work_latitude = -27.47, work_longitude = -58.83 WHERE id = $1",
    [trabajadoraId, RUBRO],
  );
  return { cliente, trabajadora, paginaDeQuienTrabaja, clienteId, trabajadoraId, jobId };
}

test('quien publicó ve las personas sugeridas, invita a una y la persona recibe el aviso y ve la invitación', async ({ page, otraPersona }, info) => {
  test.setTimeout(300_000);
  const { trabajadora, paginaDeQuienTrabaja, trabajadoraId, jobId } = await armarEscena(page, otraPersona);

  await page.goto(`/jobs/${jobId}`);
  const carrusel = page.getByTestId('trabajadores-sugeridos');
  await expect(carrusel).toBeVisible({ timeout: 30_000 });
  const tarjeta = carrusel.getByTestId('sugerido').filter({ hasText: trabajadora.datos.nombre }).first();
  await expect(tarjeta).toBeVisible();
  await expect(tarjeta.getByText('Plomero matriculado')).toBeVisible();
  // Las dos etiquetas salen del servidor (cercanía por escalón de 1 km y rubro); nunca una distancia ni un punto.
  await expect(tarjeta.getByText('Cerca del trabajo')).toBeVisible();
  await expect(tarjeta.getByText('Hace este rubro')).toBeVisible();
  await expect(tarjeta).not.toContainText(/\d+(,\d+)?\s?km/i);
  await ponerModo(page, 'claro');
  await carrusel.scrollIntoViewIfNeeded();
  await capturar(page, info.outputPath('00-sugeridos-claro.png'));

  // Invitar: aparece «Invitado» y queda una sola invitación.
  const invitacion = page.waitForResponse((r) => r.url().includes(`/api/jobs/${jobId}/invitaciones`) && r.request().method() === 'POST');
  await tarjeta.getByTestId('invitar-a-postularse').click();
  expect((await invitacion).status()).toBe(201);
  await expect(tarjeta.getByTestId('sugerido-invitado')).toBeVisible();
  const filas = await consulta<{ n: string }>('SELECT count(*)::text AS n FROM job_invitations WHERE job_id = $1 AND worker_id = $2', [jobId, trabajadoraId]);
  expect(filas[0].n).toBe('1');

  // Al volver a abrir el trabajo sigue invitada (no se puede invitar dos veces).
  await page.reload();
  const otraVez = page.getByTestId('trabajadores-sugeridos').getByTestId('sugerido').filter({ hasText: trabajadora.datos.nombre }).first();
  await expect(otraVez.getByTestId('sugerido-invitado')).toBeVisible({ timeout: 30_000 });
  await expect(otraVez.getByTestId('invitar-a-postularse')).toHaveCount(0);

  // Oscuro y celular.
  await ponerModo(page, 'oscuro');
  await page.getByTestId('trabajadores-sugeridos').scrollIntoViewIfNeeded();
  await capturar(page, info.outputPath('01-sugeridos-oscuro.png'));
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByTestId('trabajadores-sugeridos')).toBeVisible();
  await sinDesborde(page);
  await page.getByTestId('trabajadores-sugeridos').scrollIntoViewIfNeeded();
  await capturar(page, info.outputPath('02-sugeridos-celular.png'));

  // El aviso en DOAPP de quien fue invitada (solo campana: sin correo) y el cartel en el trabajo.
  const avisos = await consulta<{ title: string }>("SELECT title FROM notifications WHERE recipient_id = $1 AND title = 'Te invitaron a postularte'", [trabajadoraId]);
  expect(avisos).toHaveLength(1);
  await paginaDeQuienTrabaja.goto(`/jobs/${jobId}`);
  await expect(paginaDeQuienTrabaja.getByTestId('te-invitaron-a-postularte')).toBeVisible({ timeout: 30_000 });
  await expect(paginaDeQuienTrabaja.getByTestId('trabajadores-sugeridos')).toHaveCount(0); // el carrusel es solo de quien publicó
  await capturar(paginaDeQuienTrabaja, info.outputPath('03-invitada.png'));
});

test('«Trabajos para vos»: carrusel infinito, ubicación negada = dirección del perfil, claro/oscuro y celular', async ({ page, otraPersona }, info) => {
  test.setTimeout(300_000);
  const { trabajadora, clienteId, jobId } = await armarEscena(page, otraPersona);
  // La que busca trabajo es la segunda persona: entra a la portada con su cuenta. Su navegador niega la ubicación (como quien toca «No permitir»).
  const quienBusca = trabajadora.page;
  await quienBusca.addInitScript(() => {
    navigator.geolocation.getCurrentPosition = (_ok, error) => error?.({ code: 1, message: 'denied', PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 } as GeolocationPositionError);
  });
  // Más trabajos de su rubro que los de una página (8): el carrusel tiene que pedir la que sigue.
  for (let i = 0; i < 11; i += 1) {
    const id = await trabajoAbierto({ titulo: `Trabajo de plomería número ${i + 1}`, clienteId });
    await consulta('UPDATE jobs SET category = $2, latitude = -27.4698, longitude = -58.8306 WHERE id = $1', [id, RUBRO]);
  }
  expect(jobId).toBeTruthy();

  await quienBusca.goto('/');
  const seccion = quienBusca.getByTestId('trabajos-para-vos');
  await expect(seccion).toBeVisible({ timeout: 40_000 });
  await seccion.scrollIntoViewIfNeeded();
  await expect(seccion.getByTestId('trabajo-sugerido').first()).toBeVisible();
  // Va ARRIBA del título «Trabajos Disponibles» (QA del 2026-12-11: debajo se leía como parte de la lista general).
  const tituloDeLaLista = quienBusca.locator('[data-onboarding="jobs-list-title"]');
  await expect(tituloDeLaLista).toBeAttached();
  const cajaSeccion = await seccion.boundingBox();
  const cajaTitulo = await tituloDeLaLista.boundingBox();
  expect(cajaSeccion && cajaTitulo && cajaSeccion.y + cajaSeccion.height <= cajaTitulo.y + 1).toBe(true);
  // Las tarjetas llevan a `/jobs/:id`, con las etiquetas del servidor.
  expect(await seccion.getByTestId('trabajo-sugerido').first().getByRole('link').getAttribute('href')).toMatch(/^\/jobs\/[0-9a-f-]{36}$/);
  await expect(seccion.getByTestId('coincidencias-del-trabajo').first()).toContainText('Va con tus intereses');
  const primeraPagina = await seccion.getByTestId('trabajo-sugerido').count();
  expect(primeraPagina).toBeLessThanOrEqual(8);

  // Infinito: al llegar al final se pide la página que sigue y aparecen más.
  await seccion.getByTestId('carrusel-de-trabajos').evaluate((el) => {
    el.scrollLeft = el.scrollWidth;
  });
  await expect.poll(async () => seccion.getByTestId('trabajo-sugerido').count(), { timeout: 20_000 }).toBeGreaterThan(primeraPagina);

  // Es desplegable (pedido del dueño, 2026-12-23): se pliega tocando el título, se acuerda al volver y, desplegado, el carrusel sigue donde estaba.
  const titulo = seccion.getByRole('button', { name: 'Trabajos para vos', exact: true });
  await titulo.click();
  await expect(seccion).toHaveAttribute('data-abierto', 'false');
  await expect(seccion.getByTestId('carrusel-de-trabajos')).toBeHidden();
  await quienBusca.reload();
  await expect(quienBusca.getByTestId('trabajos-para-vos')).toHaveAttribute('data-abierto', 'false', { timeout: 40_000 });
  await quienBusca.getByTestId('trabajos-para-vos').getByRole('button', { name: 'Trabajos para vos', exact: true }).click();
  await expect(seccion.getByTestId('trabajo-sugerido').first()).toBeVisible();

  // Sin la ubicación del navegador, se mide desde la dirección del perfil y se dice (no es un error).
  await seccion.getByTestId('usar-mi-ubicacion-sugeridos').click();
  const origen = seccion.getByTestId('origen-de-la-ubicacion');
  await expect(origen).toContainText('No pudimos ver tu ubicación', { timeout: 20_000 });
  await expect(origen).toContainText('dirección de tu perfil');
  await expect(seccion.getByTestId('trabajo-sugerido').first()).toBeVisible();
  await capturar(quienBusca, info.outputPath('10-trabajos-para-vos-claro.png'));

  await ponerModo(quienBusca, 'oscuro');
  await seccion.scrollIntoViewIfNeeded();
  await capturar(quienBusca, info.outputPath('11-trabajos-para-vos-oscuro.png'));
  await quienBusca.setViewportSize({ width: 390, height: 844 });
  await expect(seccion).toBeVisible();
  await sinDesborde(quienBusca);
  await seccion.scrollIntoViewIfNeeded();
  await capturar(quienBusca, info.outputPath('12-trabajos-para-vos-celular.png'));
});
