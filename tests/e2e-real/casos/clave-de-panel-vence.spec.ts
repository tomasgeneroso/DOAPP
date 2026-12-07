import { test, expect } from '../ayudas/base';
import { Persona } from '../ayudas/personas';
import { consulta } from '../ayudas/base-de-datos';
import { correo } from '../ayudas/gemelos-cliente';

/**
 * La clave de panel vence cada mes (pedido del dueño, 2026-12-05: «¿puede ser que venza? Poner vencimiento cada mes»). Como lo vive alguien del equipo en la
 * web: la crea, una semana antes la puerta le avisa cuántos días le quedan, y el día que vence pone la MISMA clave y la puerta le da una nueva al instante, con
 * la que entra al panel. Nadie queda afuera por el vencimiento.
 */
const generadaEnLaPantalla = async (page: import('@playwright/test').Page) => {
  const clave = (await page.getByTestId('clave-generada').locator('code').innerText()).trim();
  expect(clave).toHaveLength(32);
  await expect(page.getByTestId('clave-generada')).toContainText('Vale 30 días');
  await page.getByLabel('Ya la guardé en un lugar seguro').check();
  await page.getByRole('button', { name: 'Continuar' }).click();
  return clave;
};

test('la clave de panel vence a los 30 días: se avisa antes, se renueva con la misma y se entra con la nueva', async ({ page }) => {
  const persona = Persona.nueva(page, 'llavero');
  await persona.darseDeAlta();
  persona.darRol('support');
  await persona.reingresar();
  const cuandoSeGenero = (dias: number) =>
    consulta(`UPDATE admin_panel_keys SET key_set_at = now() - ($2 || ' days')::interval WHERE user_id = (SELECT id FROM users WHERE lower(email) = lower($1))`, [persona.correo, String(dias)]);

  // ── La primera vez: la crea con la contraseña de su cuenta ──
  await page.goto('/admin');
  const puerta = page.getByTestId('puerta-del-panel');
  await expect(puerta.getByRole('heading', { name: 'Creá tu clave de panel' })).toBeVisible();
  await puerta.getByLabel('Contraseña de tu cuenta').fill(persona.datos.clave);
  await puerta.getByRole('button', { name: 'Generar mi clave' }).click();
  const primera = await generadaEnLaPantalla(page);
  await expect(puerta.getByRole('heading', { name: 'Ingresá tu clave de panel' })).toBeVisible();
  await expect(page.getByTestId('clave-por-vencer')).toHaveCount(0); // recién creada no hay nada que avisar

  // ── A los 25 días: la puerta avisa que le quedan 5 ──
  await cuandoSeGenero(25);
  await page.reload();
  await expect(page.getByTestId('clave-por-vencer')).toContainText('en 5 días');

  // ── Pasaron 31 días: pone la clave de siempre y la puerta pasa sola a renovarla, con la clave ya escrita ──
  await cuandoSeGenero(31);
  await page.reload();
  await expect(puerta.getByRole('heading', { name: 'Renová tu clave de panel' })).toBeVisible(); // la puerta ya sabe que venció
  const campo = page.getByTestId('renovar-clave-de-panel').getByLabel('Tu clave de panel (la que venció)');
  await campo.fill(primera);
  await puerta.getByRole('button', { name: 'Generar mi clave nueva' }).click();
  const nueva = await generadaEnLaPantalla(page);
  expect(nueva).not.toBe(primera);

  // ── Entra con la nueva ──
  await expect(puerta.getByRole('heading', { name: 'Ingresá tu clave de panel' })).toBeVisible();
  await expect(page.getByTestId('clave-por-vencer')).toHaveCount(0);
  await puerta.getByLabel('Tu clave de panel').fill(nueva);
  await puerta.getByRole('button', { name: 'Entrar al panel' }).click();
  await expect(page.getByTestId('puerta-del-panel')).toHaveCount(0, { timeout: 20_000 });
  await expect(page).toHaveURL(/\/admin/);
});

test('«Perdí mi clave»: el código llega al correo de la cuenta, la pantalla dice a qué casilla fue, y con el código y la contraseña se entra con una clave nueva', async ({ page }) => {
  // 2026-12-07: el dueño pidió el código y dijo que no le llegaba. Acá se recorre entero, con el servidor de correo (gemelo) de verdad.
  const persona = Persona.nueva(page, 'olvidadiza');
  await persona.darseDeAlta();
  persona.darRol('support');
  await persona.reingresar();
  await page.goto('/admin');
  const puerta = page.getByTestId('puerta-del-panel');
  await puerta.getByLabel('Contraseña de tu cuenta').fill(persona.datos.clave);
  await puerta.getByRole('button', { name: 'Generar mi clave' }).click();
  const perdida = await generadaEnLaPantalla(page);

  await puerta.getByRole('button', { name: 'Perdí mi clave' }).click();
  await expect(puerta.getByRole('heading', { name: 'Generar una clave nueva' })).toBeVisible();
  await puerta.getByRole('button', { name: 'Mandarme un código' }).click();
  // La pantalla dice a qué casilla fue, enmascarada: la primera letra y el dominio.
  await expect(puerta.getByRole('status')).toContainText(`${persona.correo[0]}***@e2e.doapp.test`);
  const mail = await correo.esperar(persona.correo, /Código para tu clave de panel/);
  // En la versión de texto el código va en su propia línea (antes quedaba pegado: «es:7A5C237C6FVence»).
  const codigo = mail.texto.match(/^([0-9A-F]{10})$/m)?.[1];
  expect(codigo, `el código va solo en su línea: ${mail.texto}`).toBeTruthy();

  await puerta.getByLabel('Código que llegó a tu correo').fill(codigo!);
  await puerta.getByLabel('Contraseña de tu cuenta').fill(persona.datos.clave);
  await puerta.getByRole('button', { name: 'Generar una clave nueva' }).click();
  const nueva = await generadaEnLaPantalla(page);
  expect(nueva).not.toBe(perdida);
  await puerta.getByLabel('Tu clave de panel').fill(nueva);
  await puerta.getByRole('button', { name: 'Entrar al panel' }).click();
  await expect(page.getByTestId('puerta-del-panel')).toHaveCount(0, { timeout: 20_000 });
});

test('si la puerta no sabía que venció (estaba abierta de antes), al poner la clave pasa a renovarla sin perder lo escrito', async ({ page }) => {
  const persona = Persona.nueva(page, 'llavera');
  await persona.darseDeAlta();
  persona.darRol('support');
  await persona.reingresar();
  await page.goto('/admin');
  const puerta = page.getByTestId('puerta-del-panel');
  await puerta.getByLabel('Contraseña de tu cuenta').fill(persona.datos.clave);
  await puerta.getByRole('button', { name: 'Generar mi clave' }).click();
  const clave = await generadaEnLaPantalla(page);

  // La pantalla quedó abierta en «Ingresá tu clave» y, mientras tanto, pasaron los 30 días.
  await consulta(`UPDATE admin_panel_keys SET key_set_at = now() - interval '31 days' WHERE user_id = (SELECT id FROM users WHERE lower(email) = lower($1))`, [persona.correo]);
  await puerta.getByLabel('Tu clave de panel').fill(clave);
  await puerta.getByRole('button', { name: 'Entrar al panel' }).click();
  await expect(puerta.getByRole('heading', { name: 'Renová tu clave de panel' })).toBeVisible();
  await expect(page.getByTestId('renovar-clave-de-panel').getByLabel('Tu clave de panel (la que venció)')).toHaveValue(clave);
  await puerta.getByRole('button', { name: 'Generar mi clave nueva' }).click();
  await expect(page.getByTestId('clave-generada')).toBeVisible();
});
