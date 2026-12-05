import { test, expect } from '../ayudas/base';
import { clienteQueLlegaAlPago, publicarYLlegarAlPago } from '../ayudas/flujos';
import { completarYaPague, elegirTransferencia } from '../ayudas/transferencia';
import { consulta } from '../ayudas/base-de-datos';

/**
 * Subir el comprobante de una transferencia (pedido del dueño, 2026-12-05): el cartel «Comprobante recibido» se ve SÓLIDO también en modo oscuro (con un 20 % de opacidad
 * se mezclaba con la página) y quien pagó recibe en su campana el aviso de esperar la confirmación de un administrador (antes solo se avisaba al equipo).
 */
test('el cartel de «Comprobante recibido» es sólido en modo oscuro y llega el aviso de esperar la confirmación de un administrador', async ({ page }, info) => {
  const cliente = await clienteQueLlegaAlPago(page);
  const trabajo = await publicarYLlegarAlPago(page);
  await elegirTransferencia(page);
  await completarYaPague(page);
  await page.getByRole('button', { name: 'Completar pago' }).click();
  await expect(page).toHaveURL(/\/my-jobs/, { timeout: 30_000 });

  // El cartel: dice que espere a un administrador y el plazo, y su fondo no deja ver lo que hay debajo (ni de día ni de noche).
  const cartel = page.getByRole('status').filter({ hasText: 'Comprobante recibido' });
  await expect(cartel).toBeVisible();
  await expect(cartel).toContainText('Un administrador va a verificar tu pago (24-48 hs hábiles)');
  await expect(cartel).toContainText('Esperá su confirmación');
  const tarjeta = cartel.locator('div.rounded-lg').first();
  const opaco = (color: string) => !/^rgba\(.*,\s*(0|0?\.\d+)\)$/.test(color);
  expect(opaco(await tarjeta.evaluate((el) => getComputedStyle(el).backgroundColor)), 'claro').toBe(true);
  await page.evaluate(() => document.documentElement.classList.add('dark'));
  await expect.poll(() => tarjeta.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgb(5, 46, 22)');
  await page.waitForTimeout(400);
  await page.screenshot({ path: info.outputPath('1-cartel-oscuro.png') });

  // La campana: «Recibimos tu comprobante», con el plazo y que el trabajo no se publica hasta que se apruebe.
  await expect
    .poll(async () => (await consulta<{ title: string; message: string }>('SELECT n.title, n.message FROM notifications n JOIN users u ON u.id = n.recipient_id WHERE lower(u.email) = lower($1) AND n.title = $2', [cliente.correo, 'Recibimos tu comprobante'])).length, { timeout: 15_000 })
    .toBe(1);
  await page.goto('/notifications');
  await expect(page.getByText('Recibimos tu comprobante').first()).toBeVisible();
  await expect(page.getByText(`«${trabajo.datos.titulo}» no se publica`).first()).toBeVisible();
  await page.screenshot({ path: info.outputPath('2-campana.png') });
});
