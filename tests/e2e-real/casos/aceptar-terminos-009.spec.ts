import { test, expect } from '../ayudas/base';
import { Persona } from '../ayudas/personas';
import { consulta } from '../ayudas/base-de-datos';

/**
 * Spec 009, T27 (R5): una cuenta que ya existía (sin versión de los Términos guardada) entra y la web la manda a aceptar los Términos nuevos. Puede leer
 * el texto completo sin que la pantalla la devuelva, acepta y vuelve a donde iba; no se le vuelve a pedir ni le aparece después el cartel del mismo cambio.
 */
test('T27 · una cuenta que ya existía acepta los Términos nuevos al entrar y sigue @celular', async ({ page }, info) => {
  const persona = Persona.nueva(page, 'acepta');
  await persona.darseDeAlta();
  // Las cuentas nuevas nacen con la versión vigente: no ven la pantalla.
  await page.goto('/balance');
  await expect(page).toHaveURL(/\/balance/);

  // Como si se hubiera registrado antes de esta versión.
  const filas = await consulta<{ email: string }>(
    'UPDATE users SET terms_version = NULL WHERE lower(email) = lower($1) RETURNING email',
    [persona.correo],
  );
  expect(filas).toHaveLength(1);

  await page.goto('/balance');
  await expect(page).toHaveURL(/\/aceptar-terminos\?volver=%2Fbalance/);
  const pantalla = page.getByTestId('aceptar-terminos');
  await expect(pantalla.getByRole('heading', { name: 'Actualizamos los Términos y Condiciones' })).toBeVisible();
  await expect(pantalla).toContainText('Retirar a una cuenta de Mercado Pago no cuesta nada');
  const aceptar = pantalla.getByRole('button', { name: 'Aceptar y seguir' });
  await expect(aceptar).toBeDisabled();
  await page.waitForTimeout(500); // que termine de dibujarse antes de la captura
  await page.screenshot({ path: info.outputPath('aceptar-terminos.png'), fullPage: true });

  // Leer el texto completo no la devuelve a la pantalla (los pedidos de esa página reciben 428, y los textos legales son libres).
  await pantalla.getByRole('link', { name: 'Leer los Términos y Condiciones completos' }).click();
  await expect(page).toHaveURL(/\/legal\/terminos-y-condiciones/);
  await expect(page.getByText(/Retirar no es obligatorio/).first()).toBeVisible();
  await page.waitForTimeout(1500);
  await expect(page).toHaveURL(/\/legal\/terminos-y-condiciones/);
  await page.goBack();

  await expect(page).toHaveURL(/\/aceptar-terminos/);
  await page.getByLabel(/Leí y acepto los Términos y Condiciones/).check();
  await aceptar.click();
  await expect(page).toHaveURL(/\/balance/);

  const [guardada] = await consulta<{ terms_version: string }>('SELECT terms_version FROM users WHERE lower(email) = lower($1)', [persona.correo]);
  expect(guardada.terms_version).toBe('2026-12-28');

  await page.goto('/');
  await expect(page.getByRole('main').first()).toBeVisible();
  await expect(page).not.toHaveURL(/aceptar-terminos/);
  await expect(page.getByTestId('aviso-de-politicas')).toHaveCount(0);
});
