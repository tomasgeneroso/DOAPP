import { test, expect } from '../ayudas/base';
import { Persona } from '../ayudas/personas';
import { consulta } from '../ayudas/base-de-datos';

/**
 * Spec 009, T26: una cuenta que ya existía, y que no vio el cambio 4 de las políticas, ve una vez el cartel de los Términos nuevos (todo al saldo, retiro con
 * su costo, una sola fecha y conducta limpia), lo lee y lo cierra; no vuelve a aparecer.
 */
test('T26 · una cuenta que ya existía ve una vez el cartel de los Términos nuevos @celular', async ({ page }, info) => {
  const persona = Persona.nueva(page, 'cartel');
  await persona.darseDeAlta();
  // Las cuentas nuevas nacen con el cambio vigente marcado como visto: se le saca, como si se hubiera registrado antes de este cambio.
  const borradas = await consulta<{ moment_key: string }>(
    `DELETE FROM user_moments WHERE moment_key = 'politicas:4' AND user_id = (SELECT id FROM users WHERE lower(email) = lower($1)) RETURNING moment_key`,
    [persona.correo],
  );
  expect(borradas).toHaveLength(1);

  await page.goto('/');
  const cartel = page.getByTestId('aviso-de-politicas');
  await expect(cartel).toContainText('Actualizamos los Términos: todo va a tu saldo y lo retirás cuando quieras');
  await expect(cartel).toContainText('Retirar a una cuenta de Mercado Pago no cuesta nada');
  await expect(cartel).toContainText('frena tu saldo hasta que se resuelva');
  await page.waitForTimeout(800); // que termine la transición antes de la captura
  await page.screenshot({ path: info.outputPath('cartel-de-los-terminos.png') });

  await cartel.getByRole('button', { name: 'Entendido' }).click();
  await expect(cartel).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('main').first()).toBeVisible();
  await expect(page.getByTestId('aviso-de-politicas')).toHaveCount(0);
});
