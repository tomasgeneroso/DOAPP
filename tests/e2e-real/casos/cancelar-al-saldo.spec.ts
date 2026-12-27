import { test, expect } from '../ayudas/base';
import { consulta } from '../ayudas/base-de-datos';
import { clienteQueLlegaAlPago, publicarYPagar } from '../ayudas/flujos';

/**
 * Spec 009, T18: al cancelar una publicación pagada, la ventana ya no ofrece «devolvérmelo al medio con que pagué»: dice que lo que corresponde vuelve
 * al saldo y desde cuándo se usa o se retira. El resultado dice el día y el libro tiene la devolución pendiente, sin ningún reembolso en Mercado Pago.
 */
test('cancelar una publicación pagada: la ventana dice que vuelve al saldo y el resultado da la fecha @celular', async ({ page }) => {
  await clienteQueLlegaAlPago(page);
  const { jobId, datos } = await publicarYPagar(page);

  await page.goto(`/jobs/${jobId}`);
  await page.getByRole('button', { name: 'Acciones' }).click();
  await page.getByRole('button', { name: 'Cancelar trabajo' }).click();
  const ventana = page.getByRole('dialog');
  await expect(ventana.getByTestId('cancelacion-al-saldo')).toContainText('vuelve a tu saldo');
  await expect(ventana).not.toContainText(/medio con que pag|Devolvérmelo|tarjeta/i);
  await expect(ventana.getByRole('radio')).toHaveCount(0);

  await page.waitForTimeout(600);
  await page.screenshot({ path: 'tests/e2e-real/.resultados/cancelar-al-saldo-ventana.png' });
  await ventana.getByRole('button', { name: 'Sí, cancelar' }).click();

  // El resultado: el estado «pendiente» con la fecha, nunca «Devolución en camino».
  const resultado = page.getByRole('dialog').filter({ hasText: 'Saldo a favor pendiente' });
  await expect(resultado).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(800);
  await page.screenshot({ path: 'tests/e2e-real/.resultados/cancelar-al-saldo-resultado.png' });
  await expect(resultado).toContainText(/Lo podés usar o retirar desde el \d{1,2}\/\d{1,2}\/\d{4}/);
  await expect(resultado).not.toContainText(/medio de pago|Devolución en camino|tarjeta/i);

  const filas = await consulta<{ status: string; desde: string | null; pago: string | null }>(
    `SELECT bt.status, bt.metadata->>'disponibleDesde' AS desde, COALESCE(bt.metadata->>'pagoId', bt.metadata->>'pagoOrigenId') AS pago
       FROM balance_transactions bt JOIN jobs j ON j.client_id = bt.user_id
      WHERE j.id = $1 AND bt.type = 'refund'`,
    [jobId],
  );
  expect(filas).toHaveLength(1);
  expect(filas[0].status).toBe('pending');
  expect(filas[0].desde).toBeTruthy();
  const [pago] = await consulta<{ status: string; refunded: string | null }>(
    `SELECT p.status, p.refunded_amount AS refunded FROM payments p JOIN jobs j ON j.publication_payment_id = p.id WHERE j.id = $1`,
    [jobId],
  );
  expect([pago.status === 'refunded', Number(pago.refunded) || 0]).toEqual([false, 0]);
  expect(datos.titulo).toBeTruthy();
});
