import type { Page } from '@playwright/test';
import { test, expect } from '../ayudas/base';
import { consulta, contratosGratisQueQuedan } from '../ayudas/base-de-datos';
import { correo } from '../ayudas/gemelos-cliente';
import { Persona } from '../ayudas/personas';

/**
 * La encuesta de mercado y su regalo (pedido del dueño, 2026-12-05), como la vive una persona: contesta sin cuenta, deja su correo en el último paso, le llega un código por correo,
 * lo abre desde el enlace sin cuenta, se crea una cuenta, lo canjea y comprueba que no se puede volver a usar. Las respuestas se guardan SIN el correo.
 */
const grupo = (page: Page, titulo: RegExp) => page.getByRole('group', { name: titulo });
const siguiente = (page: Page) => page.getByRole('button', { name: /^Siguiente/ }).click();

async function aceptarYEmpezar(page: Page): Promise<void> {
  await page.goto('/encuesta');
  await expect(page.getByRole('heading', { name: 'Contanos cómo trabajás y contratás servicios' })).toBeVisible();
  const empezar = page.getByRole('button', { name: /Empezar la encuesta/ });
  await expect(empezar).toBeDisabled(); // sin aceptar no se empieza
  await page.getByLabel('Participo de forma voluntaria y soy mayor de 18 años.').check();
  await expect(empezar).toBeEnabled();
  await empezar.click();
}

async function sobreVos(page: Page): Promise<void> {
  await page.getByLabel('¿En qué rango de edad estás?').selectOption('25 a 34');
  await page.getByLabel('¿Dónde vivís?').selectOption('Corrientes');
  await grupo(page, /¿Cuál es tu situación actual\?/).getByLabel('Trabajo por cuenta propia o hago changas', { exact: true }).check();
  await grupo(page, /¿Qué actividades realizás/).getByLabel('Ofrecer servicios', { exact: true }).check();
}

async function ofrecer(page: Page): Promise<void> {
  await grupo(page, /¿Qué oficios realizás o podrías ofrecer\?/).getByLabel('Electricidad', { exact: true }).check();
  await grupo(page, /¿Estás matriculado\/a/).getByLabel('Mi oficio no requiere matrícula', { exact: true }).check();
  await grupo(page, /¿Qué inconvenientes encontrás al ofrecer servicios\?/).getByLabel('Encontrar clientes', { exact: true }).check();
}

async function opinion(page: Page): Promise<void> {
  await grupo(page, /¿Cómo encontrás trabajos o trabajadores hoy\?/).getByLabel('WhatsApp', { exact: true }).check();
  await grupo(page, /¿Qué funciones valorarías/).getByLabel('Calificaciones y referencias', { exact: true }).check();
  await grupo(page, /¿Usarías una aplicación/).getByLabel('Probablemente sí', { exact: true }).check();
  await grupo(page, /¿Qué modalidad de pago preferirías/).getByLabel('Comisión sobre el trabajo', { exact: true }).check();
}

const sinDesborde = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

test('contestar la encuesta, recibir el regalo por correo y canjearlo una sola vez', async ({ page, otraPersona }, info) => {
  const direccion = `regalo.${Date.now().toString(36)}@e2e.doapp.test`;
  const respuestasAntes = Number((await consulta<{ n: string }>('SELECT count(*)::text AS n FROM survey_responses'))[0].n);
  const abierta = Date.now();
  await aceptarYEmpezar(page);

  // Paso 1: si falta algo, avisa cuál y no avanza.
  await expect(page.getByText('Paso 1 de 3')).toBeVisible(); // todavía no dijo qué hace: solo las secciones de todos (y el regalo)
  await siguiente(page);
  await expect(page.getByRole('alert').filter({ hasText: 'Respondé: ¿En qué rango de edad estás?' })).toBeVisible();
  await sobreVos(page);
  await expect(page.getByText('Paso 1 de 4')).toBeVisible(); // al elegir «Ofrecer servicios» se suma su sección
  await page.waitForTimeout(500);
  await page.screenshot({ path: info.outputPath('1-sobre-vos.png'), fullPage: true });
  await siguiente(page);

  // Paso 2: «Ninguno» no se combina con otras respuestas (se desmarcan solas).
  await expect(page.getByRole('heading', { name: 'Ofrecer servicios' })).toBeFocused();
  const inconvenientes = grupo(page, /¿Qué inconvenientes encontrás al ofrecer servicios\?/);
  await inconvenientes.getByLabel('Encontrar clientes', { exact: true }).check();
  await inconvenientes.getByLabel('Ninguno', { exact: true }).check();
  await expect(inconvenientes.getByLabel('Encontrar clientes', { exact: true })).not.toBeChecked();
  await inconvenientes.getByLabel('Encontrar clientes', { exact: true }).check();
  await expect(inconvenientes.getByLabel('Ninguno', { exact: true })).not.toBeChecked();
  await ofrecer(page);
  await siguiente(page);

  // Paso 3: opinión. Atrás conserva lo contestado.
  await opinion(page);
  await page.getByRole('button', { name: /Atrás/ }).click();
  await expect(grupo(page, /¿Qué oficios realizás o podrías ofrecer\?/).getByLabel('Electricidad', { exact: true })).toBeChecked();
  await siguiente(page);
  await expect(grupo(page, /¿Cómo encontrás trabajos o trabajadores hoy\?/).getByLabel('WhatsApp', { exact: true })).toBeChecked();
  await siguiente(page);

  // Último paso: el regalo. Un correo mal escrito se corrige antes de mandar.
  await expect(page.getByText('Paso 4 de 4')).toBeVisible();
  await expect(page.getByText('Último paso')).toBeVisible();
  await expect(page.getByText(/una publicación libre de comisión/).first()).toBeVisible();
  await page.locator('#correo-del-regalo').fill('esto-no-es-un-correo');
  await page.getByRole('button', { name: /Enviar y recibir mi regalo/ }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Revisá el correo' })).toBeVisible();
  await page.locator('#correo-del-regalo').fill(direccion);
  await page.waitForTimeout(500);
  await page.screenshot({ path: info.outputPath('2-tu-regalo.png'), fullPage: true });

  // Mandar demasiado rápido (menos de 20 segundos desde que abrió la encuesta) no es una persona leyendo: se rechaza y las respuestas siguen ahí.
  if (Date.now() - abierta < 19_000) {
    await page.getByRole('button', { name: /Enviar y recibir mi regalo/ }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'demasiado rápido' })).toBeVisible();
    expect(Number((await consulta<{ n: string }>('SELECT count(*)::text AS n FROM survey_responses'))[0].n)).toBe(respuestasAntes);
  }
  await page.waitForTimeout(Math.max(0, 21_000 - (Date.now() - abierta)));
  await page.getByRole('button', { name: /Enviar y recibir mi regalo/ }).click();
  await expect(page.getByRole('heading', { name: '¡Gracias por tu tiempo!' })).toBeVisible();
  await expect(page.getByText(direccion)).toBeVisible();
  await page.waitForTimeout(500);
  await page.screenshot({ path: info.outputPath('3-gracias.png'), fullPage: true });

  // Qué se guardó: las respuestas, SIN correo ni hora; el correo, aparte.
  const respuestas = await consulta<{ answers: Record<string, unknown>; day: string }>('SELECT answers, day::text AS day FROM survey_responses ORDER BY id DESC LIMIT 1');
  expect(Number((await consulta<{ n: string }>('SELECT count(*)::text AS n FROM survey_responses'))[0].n)).toBe(respuestasAntes + 1);
  expect(respuestas[0].answers).toMatchObject({ provincia: 'Corrientes', rol: 'Ofrecer servicios', oficios: ['Electricidad'], problemas_trabajador: ['Encontrar clientes'], intencion: 'Probablemente sí' });
  expect(JSON.stringify(respuestas[0])).not.toContain('@');
  expect(respuestas[0].answers.servicios).toBeUndefined(); // lo de «contratar» no le tocaba
  const regalos = await consulta<{ redeemed_at: string | null; sent_at: string | null }>('SELECT redeemed_at, sent_at FROM survey_gifts WHERE email = $1', [direccion]);
  expect(regalos).toHaveLength(1);
  expect(regalos[0].sent_at).not.toBeNull();
  expect(regalos[0].redeemed_at).toBeNull();

  // El correo trae el código y el enlace.
  const mail = await correo.esperar(direccion, /Tu regalo por completar la encuesta/i);
  const enlace = correo.enlace(mail, /\/regalo\/ENC-/);
  const codigo = decodeURIComponent(enlace.split('/regalo/')[1]);
  expect(codigo).toMatch(/^ENC-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  expect(await correo.cuantos(direccion, /Tu regalo por completar la encuesta/i)).toBe(1);

  // Sin cuenta se ve que el regalo está, pero para canjearlo hay que entrar o crear una cuenta.
  await page.goto(enlace);
  await expect(page.getByRole('heading', { name: 'Tu regalo de DOAPP' })).toBeVisible();
  await expect(page.getByText(codigo)).toBeVisible();
  await expect(page.getByRole('link', { name: /Ingresar y canjear/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /Crear mi cuenta/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /Canjear mi regalo/ })).toHaveCount(0);
  await page.waitForTimeout(500);
  await page.screenshot({ path: info.outputPath('4-regalo-sin-cuenta.png'), fullPage: true });

  // Con una cuenta (correo confirmado) se canjea: suma UNA publicación libre de comisión.
  const persona = Persona.nueva(page, 'canje');
  await persona.darseDeAlta();
  const antes = await contratosGratisQueQuedan(persona.correo);
  await page.goto(enlace);
  await page.getByRole('button', { name: /Canjear mi regalo/ }).click();
  await expect(page.getByRole('heading', { name: '¡Regalo canjeado!' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Publicar un trabajo' })).toBeVisible();
  await page.waitForTimeout(500);
  await page.screenshot({ path: info.outputPath('5-canjeado.png'), fullPage: true });
  expect(await contratosGratisQueQuedan(persona.correo)).toBe(antes + 1);
  const [canjeado] = await consulta<{ email: string | null; redeemed_by: string | null }>('SELECT email, redeemed_by FROM survey_gifts WHERE redeemed_at IS NOT NULL ORDER BY redeemed_at DESC LIMIT 1');
  expect(canjeado.email).toBeNull(); // el correo se borró al canjear
  expect(canjeado.redeemed_by).not.toBeNull();

  // De un solo uso: otra vez (misma persona o cualquier otra) ya no.
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Este regalo ya se usó' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Canjear mi regalo/ })).toHaveCount(0);
  const otra = Persona.nueva(await otraPersona(), 'intruso');
  await otra.darseDeAlta();
  const antesOtra = await contratosGratisQueQuedan(otra.correo);
  await otra.page.goto(enlace);
  await expect(otra.page.getByRole('heading', { name: 'Este regalo ya se usó' })).toBeVisible();
  expect(await contratosGratisQueQuedan(otra.correo)).toBe(antesOtra);

  // Llegó un solo correo con el regalo (que un mismo correo, con puntos o «+etiqueta», no reciba otro, lo prueba `tests/integration/encuesta.test.ts`).
  expect(await correo.cuantos(direccion, /Tu regalo por completar la encuesta/i)).toBe(1);
});

test('escribir el código a mano: mal escrito y que no existe se explican, sin ofrecer canjear @celular', async ({ page }, info) => {
  await page.goto('/regalo');
  await expect(page.getByRole('heading', { name: 'Tu regalo de DOAPP' })).toBeVisible();
  await page.getByLabel('Código del regalo').fill('hola');
  await page.getByRole('button', { name: 'Revisar mi código' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'no tiene el formato correcto' })).toBeVisible();

  await page.getByLabel('Código del regalo').fill('enc-aaaa-bbbb');
  await page.getByRole('button', { name: 'Revisar mi código' }).click();
  await expect(page.getByRole('heading', { name: 'No encontramos ese código' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Canjear mi regalo/ })).toHaveCount(0);
  await expect(page).toHaveURL(/\/regalo\/ENC-AAAA-BBBB$/);
  expect(await sinDesborde(page)).toBe(true);
  await page.screenshot({ path: info.outputPath('codigo-inexistente.png'), fullPage: true });
});

test('la encuesta en modo oscuro y en celular no se desborda y se lee entera @celular', async ({ page }, info) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/encuesta');
  await expect(page.getByRole('heading', { name: 'Contanos cómo trabajás y contratás servicios' })).toBeVisible();
  expect(await sinDesborde(page)).toBe(true);
  await page.waitForTimeout(500);
  await page.screenshot({ path: info.outputPath('oscuro-1-intro.png'), fullPage: true });
  await page.getByLabel('Participo de forma voluntaria y soy mayor de 18 años.').check();
  await page.getByRole('button', { name: /Empezar la encuesta/ }).click();
  await sobreVos(page);
  await siguiente(page);
  await ofrecer(page);
  expect(await sinDesborde(page)).toBe(true); // la lista larga de oficios también cabe
  await page.waitForTimeout(500);
  await page.screenshot({ path: info.outputPath('oscuro-2-oficios.png'), fullPage: true });
  await page.emulateMedia({ colorScheme: 'light' });
  await page.waitForTimeout(300);
  await page.screenshot({ path: info.outputPath('claro-2-oficios.png'), fullPage: true });
});
