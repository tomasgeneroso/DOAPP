import { test, expect } from '../ayudas/base';
import { Persona } from '../ayudas/personas';
import { consulta } from '../ayudas/base-de-datos';
import { administradorEn } from '../ayudas/flujos';
import type { Page } from '@playwright/test';

/**
 * Spec 009, T23: la pantalla de retiro muestra, antes de confirmar, el monto, la comisión de la transferencia y lo que llega. A una cuenta de
 * Mercado Pago, $0; a otra cuenta, el 1,2 %; a Binance, la comisión de la red (gemelo de Binance: 1 USDT = $1.200, TRC20 cobra 1 USDT). El panel
 * muestra quién aprobó, y a soporte no le ofrece transferir.
 */

const CVU_MERCADO_PAGO = '0000003100012345678901';
const CBU_GALICIA = '0070099220000067797370';
const TRON = 'TJCnKsPa7y5okkXvQAidZBzqx3QyQ6sxMW';

async function personaConSaldo(page: Page, monto: number): Promise<Persona> {
  const persona = Persona.nueva(page, 'retira');
  await persona.darseDeAlta();
  await consulta('UPDATE users SET balance_ars = $2 WHERE lower(email) = lower($1)', [persona.correo, monto]);
  await consulta(
    `INSERT INTO balance_transactions (id, user_id, type, amount, balance_before, balance_after, description, status, metadata, created_at, updated_at)
     SELECT gen_random_uuid(), id, 'adjustment', $2, 0, $2, 'Saldo inicial de la prueba', 'completed', '{}'::jsonb, now(), now() FROM users WHERE lower(email) = lower($1)`,
    [persona.correo, monto],
  );
  return persona;
}

async function cuentaNueva(page: Page, banco: string, cbu: string) {
  await page.goto('/withdrawals');
  await expect(page.getByRole('heading', { name: 'Nueva Solicitud' })).toBeVisible();
  await page.getByRole('radio', { name: /Cargar una cuenta|Otra cuenta/ }).check();
  await page.locator('form input[type=text]').first().fill('Retira Prueba');
  await page.locator('form select').first().selectOption(banco);
  await page.locator('input.font-mono').fill(cbu);
}

const resumen = (page: Page) => page.getByTestId('resumen-del-retiro');
const pedir = (page: Page) => page.getByRole('button', { name: /Solicitar retiro|Enviar solicitud|Solicitar/i }).click();
const retiroDe = async (persona: Persona) =>
  (await consulta<{ id: string; amount: string; metadata: any; banking_info: any }>(
    `SELECT w.id, w.amount, w.metadata, w.banking_info FROM withdrawal_requests w JOIN users u ON u.id = w.user_id WHERE lower(u.email) = lower($1)`,
    [persona.correo],
  ))[0];

test('retiro a una cuenta de Mercado Pago: comisión $0, llega todo y no pide confirmar @celular', async ({ page }) => {
  const persona = await personaConSaldo(page, 5000);
  await cuentaNueva(page, 'Mercado Pago', CVU_MERCADO_PAGO);
  await expect(page.getByTestId('resumen-monto')).toHaveText('$5.000,00');
  await expect(page.getByTestId('resumen-comision')).toHaveText('−$0,00');
  await expect(page.getByTestId('resumen-neto')).toHaveText('$5.000,00');
  await expect(resumen(page)).toContainText('A una cuenta de Mercado Pago no tiene costo');
  await pedir(page);
  await expect(page.getByRole('status').filter({ hasText: 'Solicitud de retiro enviada' })).toBeVisible();
  const w = await retiroDe(persona);
  expect([Number(w.amount), Number(w.metadata.comisionTransferencia), w.metadata.medioDelRetiro]).toEqual([5000, 0, 'mercado_pago']);
});

test('retiro a otra cuenta: muestra el 1,2 %, la confirmación trae los números del servidor y se transfiere el neto', async ({ page }) => {
  const persona = await personaConSaldo(page, 5000);
  await cuentaNueva(page, 'Banco Galicia', CBU_GALICIA);
  await expect(page.getByTestId('resumen-comision')).toHaveText('−$60,00');
  await expect(page.getByTestId('resumen-neto')).toHaveText('$4.940,00');
  await expect(resumen(page)).toContainText('Comisión de transferencia del 1,2 %');
  await page.screenshot({ path: 'tests/e2e-real/.resultados/retiro-banco-resumen.png' });
  await pedir(page);
  const ventana = page.getByRole('dialog').filter({ hasText: 'Tu retiro tiene un costo' });
  await expect(ventana).toContainText('comisión de transferencia de $60');
  await expect(ventana).toContainText('Recibirías $4.940');
  await ventana.getByRole('button', { name: 'Retirar $4.940' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Solicitud de retiro enviada' })).toBeVisible();
  const w = await retiroDe(persona);
  expect([Number(w.amount), Number(w.metadata.comisionTransferencia)]).toEqual([4940, 60]);
  // El retiro en curso dice cuánto se descuenta y cuánto llega.
  await expect(page.getByText(/se descuentan \$60,00 de comisión de transferencia: recibís \$4\.940,00/)).toBeVisible();
});

test('retiro a Binance: la red con su comisión en USDT y en pesos, y llega el neto en USDT', async ({ page }) => {
  const persona = await personaConSaldo(page, 5000);
  await page.goto('/withdrawals');
  await page.getByTestId('destino-binance').check();
  const red = page.locator('#red-binance');
  await expect(red.locator('option[value="TRX"]')).toHaveText(/Tron \(TRC20\) · comisión 1 USDT \(\$1\.200\)/);
  await expect(red.locator('option[value="ETH"]')).toHaveText(/suspendida por Binance/);
  await expect(red.locator('option[value="ETH"]')).toBeDisabled();
  await red.selectOption('TRX');
  await page.locator('#direccion-binance').fill(TRON);
  await expect(page.getByTestId('resumen-comision')).toHaveText('−$1.200,00');
  await expect(page.getByTestId('resumen-neto')).toHaveText('$3.800,00 (3,16 USDT)');
  await expect(resumen(page)).toContainText('Binance cobra 1 USDT por la red Tron (TRC20), a $1.200 por USDT');
  await page.screenshot({ path: 'tests/e2e-real/.resultados/retiro-binance-resumen.png' });
  await pedir(page);
  const ventana = page.getByRole('dialog').filter({ hasText: 'Tu retiro tiene un costo' });
  await expect(ventana).toContainText('Binance cobra 1 USDT por mandar por la red Tron (TRC20)');
  await ventana.getByRole('button', { name: 'Retirar 3,16 USDT' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Solicitud de retiro enviada' })).toBeVisible();
  const w = await retiroDe(persona);
  expect([Number(w.amount), w.metadata.binance.netoUsdt, w.banking_info.binance.direccion]).toEqual([3800, 3.16, TRON]);
});

test('el panel muestra el desglose y la marca de quién aprobó; a soporte no le ofrece transferir', async ({ page, otraPersona }) => {
  const persona = await personaConSaldo(page, 5000);
  await cuentaNueva(page, 'Banco Galicia', CBU_GALICIA);
  await pedir(page);
  await page.getByRole('dialog').getByRole('button', { name: 'Retirar $4.940' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Solicitud de retiro enviada' })).toBeVisible();
  const w = await retiroDe(persona);
  // Una cuenta nueva espera 24 horas: para la prueba se da por cumplido el enfriamiento.
  await consulta(`UPDATE withdrawal_requests SET metadata = metadata - 'noSeProcesaAntesDe' WHERE id = $1`, [w.id]);

  const paginaSoporte = await otraPersona();
  await administradorEn(paginaSoporte, 'support');
  await paginaSoporte.goto(`/admin/withdrawals?search=${encodeURIComponent(persona.correo)}`);
  const fila = paginaSoporte.getByRole('row').filter({ hasText: persona.correo });
  await expect(fila).toContainText('$4.940,00');
  await expect(fila).toContainText('comisión $60,00');
  paginaSoporte.once('dialog', (d) => d.accept());
  await fila.getByTitle(/Aprobar|Approve/).click();
  await expect(fila).toContainText(/Aprobad|Approved/);
  // Soporte no transfiere: no tiene «Procesar».
  await expect(fila.getByTitle(/Procesar|Process/)).toHaveCount(0);
  await fila.getByTitle(/Ver detalles|View Details/).click();
  await expect(paginaSoporte.getByTestId('desglose-del-retiro')).toContainText('Comisión de transferencia');
  await expect(paginaSoporte.getByTestId('marcas-del-retiro')).toContainText(/Aprobó: soporte/);
  await expect(paginaSoporte.getByRole('button', { name: /Marcar como completado|Mark as Completed/ })).toHaveCount(0);
  await paginaSoporte.screenshot({ path: 'tests/e2e-real/.resultados/retiro-panel-marca.png' });
});
