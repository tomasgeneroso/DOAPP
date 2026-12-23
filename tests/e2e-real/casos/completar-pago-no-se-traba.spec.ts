import { test, expect } from '../ayudas/base';
import { clienteQueLlegaAlPago, publicarYLlegarAlPago } from '../ayudas/flujos';
import { comprobante, completarYaPague, elegirTransferencia } from '../ayudas/transferencia';

/**
 * Hallazgo del dueño en staging (2026-12-23): «si quiero pagar subiendo comprobante por transferencia o Binance, clickeo en pagar y no hace
 * nada». El botón tiene un candado contra el doble clic, y cada salida temprana (abrir «Ya pagué», un dato que falta) lo dejaba puesto:
 * desde ahí ningún clic hacía nada. Las pruebas de antes tocaban «Ya pagué» primero y nunca pasaban por eso.
 */
test('transferencia: tocar «Completar pago» antes de «Ya pagué» y con un dato faltante no traba el botón', async ({ page }) => {
  await clienteQueLlegaAlPago(page);
  await publicarYLlegarAlPago(page);
  await elegirTransferencia(page);
  const pagar = page.getByRole('button', { name: 'Completar pago' });

  // 1) Sin tocar «Ya pagué»: el botón abre el formulario.
  await pagar.click();
  await expect(page.getByRole('button', { name: /Ya pagué/ })).toHaveAttribute('aria-expanded', 'true');

  // 2) Sin el comprobante: avisa qué falta.
  await completarYaPague(page, undefined, null);
  await pagar.click();
  await expect(page.getByText('Faltan datos de la transferencia')).toBeVisible();

  // 3) Con todo: tiene que pagar.
  await page.locator('#tf-archivo').setInputFiles(comprobante());
  await pagar.click();
  await expect(page).toHaveURL(/\/my-jobs/, { timeout: 30_000 });
});

test('Binance: un dato faltante no traba el botón', async ({ page }) => {
  await clienteQueLlegaAlPago(page);
  await publicarYLlegarAlPago(page);
  await page.getByRole('button', { name: /Binance Pay/ }).click();
  await expect(page.getByLabel(/Tu Binance ID/)).toBeVisible({ timeout: 15_000 });
  const pagar = page.getByRole('button', { name: 'Completar pago' });

  await page.getByLabel(/Tu Binance ID/).fill('987654321');
  await page.getByLabel(/Transaction ID/).fill(`BNB${Date.now()}`);
  await pagar.click(); // falta el comprobante
  await expect(page.getByText('Comprobante requerido').first()).toBeVisible();

  await page.locator('input[type=file][accept=".png,.jpg,.jpeg"]').setInputFiles(comprobante('captura-binance.png'));
  await pagar.click();
  await expect(page).toHaveURL(/\/my-jobs/, { timeout: 30_000 });
});
