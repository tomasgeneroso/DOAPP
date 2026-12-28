import { test, expect } from '../ayudas/base';
import { clienteQueLlegaAlPago, publicarYPagar } from '../ayudas/flujos';
import { consulta } from '../ayudas/base-de-datos';
import { Persona } from '../ayudas/personas';
import { contratarAMano, idDeLaCuenta, trabajoAbierto } from '../ayudas/trabajos-de-prueba';

/**
 * «Mis pagos» → tocar un pago abre su detalle (pedido del dueño, 2026-12-23). Las piezas son las mismas que los «Detalles del pago» de la ficha
 * del trabajo: el mismo pago se ve igual en las dos pantallas.
 */
test('tocar un pago en «Mis pagos» abre su detalle, con lo mismo que la ficha del trabajo', async ({ page }) => {
  await clienteQueLlegaAlPago(page);
  const trabajo = await publicarYPagar(page);

  await page.goto('/payments');
  await page.getByTestId('fila-de-pago').first().click();
  await expect(page).toHaveURL(/\/payments\/[0-9a-f-]{36}$/);

  const detalle = page.getByTestId('detalle-del-pago');
  await expect(detalle.getByTestId('detalle-tipo')).toHaveText('Publicación de un trabajo');
  await expect(detalle.getByTestId('detalle-estado')).toHaveText('Pagado');
  await expect(detalle.getByTestId('detalle-metodo')).toContainText('Mercado Pago');
  await expect(detalle.getByTestId('detalle-contraparte')).toContainText('DOAPP');
  // La operación de Mercado Pago y la historia: las mismas piezas de la ficha del trabajo, abiertas.
  await expect(detalle.getByTestId('registro-mp-operacion')).toBeVisible();
  await expect(detalle.getByTestId('historia-del-pago')).toBeVisible();

  // Y desde el detalle se llega al trabajo.
  await detalle.getByTestId('detalle-relacion').click();
  await expect(page).toHaveURL(new RegExp(`/jobs/${trabajo.jobId}`));
});

test('desde el contrato se abre el detalle del pago, con fecha, hora y medio', async ({ page, otraPersona }) => {
  test.setTimeout(240_000);
  const duena = Persona.nueva(page, 'pagodelcontrato');
  await duena.darseDeAlta();
  const trabajadora = Persona.nueva(await otraPersona(), 'cobradelcontrato');
  await trabajadora.darseDeAlta();
  const [duenaId, trabajadoraId] = [await idDeLaCuenta(duena.correo), await idDeLaCuenta(trabajadora.correo)];
  const jobId = await trabajoAbierto({ titulo: `[PRUEBA] Pago del contrato ${Date.now().toString(36)}`, clienteId: duenaId });
  await contratarAMano({ jobId, clienteId: duenaId, trabajadorId: trabajadoraId });
  const [{ id: contratoId }] = await consulta<{ id: string }>('SELECT id FROM contracts WHERE job_id = $1', [jobId]);
  const operacion = String(Date.now()).slice(-9);
  await consulta(
    `INSERT INTO payments (id, contract_id, payer_id, recipient_id, amount, currency, status, payment_type, payment_method, is_escrow, platform_fee, mercadopago_payment_id, approved_at, created_at, updated_at)
     VALUES (gen_random_uuid(), $1, $2, $3, 20000, 'ARS', 'held_escrow', 'contract_payment', 'mercadopago', true, 0, $4, now(), now(), now())`,
    // El número de operación es único en la base: uno propio por corrida, para que el caso se pueda repetir en el mismo entorno.
    [contratoId, duenaId, trabajadoraId, operacion],
  );

  await page.goto(`/contracts/${contratoId}`);
  await page.getByTestId('ver-detalle-del-pago').first().click();
  await expect(page).toHaveURL(/\/payments\/[0-9a-f-]{36}$/);
  const detalle = page.getByTestId('detalle-del-pago');
  await expect(detalle.getByTestId('detalle-tipo')).toHaveText('Pago de un contrato');
  await expect(detalle.getByTestId('detalle-metodo')).toContainText('Mercado Pago');
  await expect(detalle.getByText(/\d{2}\/\d{2}\/\d{4}, \d{2}:\d{2}/).first()).toBeVisible();
  await expect(detalle.getByTestId('registro-mp-operacion')).toContainText(operacion);
  await detalle.getByTestId('detalle-relacion').click();
  await expect(page).toHaveURL(new RegExp(`/contracts/${contratoId}`));
});

test('009 T25: con el trabajo terminado, el detalle del pago dice desde cuándo se puede retirar el cobro, y a quien trabaja «tu saldo»', async ({ page, otraPersona }) => {
  test.setTimeout(240_000);
  const duena = Persona.nueva(page, 'pagoterminado');
  await duena.darseDeAlta();
  const otra = await otraPersona();
  const trabajadora = Persona.nueva(otra, 'cobroterminado');
  await trabajadora.darseDeAlta();
  const [duenaId, trabajadoraId] = [await idDeLaCuenta(duena.correo), await idDeLaCuenta(trabajadora.correo)];
  const jobId = await trabajoAbierto({ titulo: `[PRUEBA] Cobro terminado ${Date.now().toString(36)}`, clienteId: duenaId });
  await contratarAMano({ jobId, clienteId: duenaId, trabajadorId: trabajadoraId });
  const [{ id: contratoId }] = await consulta<{ id: string }>('SELECT id FROM contracts WHERE job_id = $1', [jobId]);
  // Terminó hace dos días: el cobro está en el saldo y se liquida pasados los días de reclamo.
  await consulta(
    `UPDATE contracts SET status = 'completed', start_date = now() - interval '2 days 4 hours', end_date = now() - interval '2 days', client_confirmed_at = now() - interval '2 days' WHERE id = $1`,
    [contratoId],
  );
  const [{ id: pagoId }] = await consulta<{ id: string }>(
    `INSERT INTO payments (id, contract_id, payer_id, recipient_id, amount, currency, status, payment_type, payment_method, is_escrow, platform_fee, approved_at, created_at, updated_at)
     VALUES (gen_random_uuid(), $1, $2, $3, 20000, 'ARS', 'completed', 'contract_payment', 'bank_transfer', true, 0, now(), now(), now()) RETURNING id`,
    [contratoId, duenaId, trabajadoraId],
  );

  await otra.goto(`/payments/${pagoId}`);
  const plazos = otra.getByTestId('plazos-de-la-garantia');
  await expect(plazos).toHaveAttribute('data-etapa', 'terminado', { timeout: 20_000 });
  await expect(plazos.getByTestId('plazos-proximo')).toContainText(/Acreditado en tu saldo — se liquida el \d+\/\d+\/\d{4}\. Desde ese día lo podés retirar/);
  await expect(plazos.getByTestId('plazos-se-puede-retirar')).toContainText(/Se puede retirar desde\s*\d+\/\d+\/\d{4}/);
  await expect(otra.getByText(/Se le paga al trabajador/)).toHaveCount(0);

  await page.goto(`/payments/${pagoId}`);
  await expect(page.getByTestId('plazos-proximo')).toContainText(/Acreditado en el saldo del trabajador — se liquida el/, { timeout: 20_000 });
});
