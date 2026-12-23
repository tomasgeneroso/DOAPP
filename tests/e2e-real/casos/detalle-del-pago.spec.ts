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
  await consulta(
    `INSERT INTO payments (id, contract_id, payer_id, recipient_id, amount, currency, status, payment_type, payment_method, is_escrow, platform_fee, mercadopago_payment_id, approved_at, created_at, updated_at)
     VALUES (gen_random_uuid(), $1, $2, $3, 20000, 'ARS', 'held_escrow', 'contract_payment', 'mercadopago', true, 0, '55443322', now(), now(), now())`,
    [contratoId, duenaId, trabajadoraId],
  );

  await page.goto(`/contracts/${contratoId}`);
  await page.getByTestId('ver-detalle-del-pago').first().click();
  await expect(page).toHaveURL(/\/payments\/[0-9a-f-]{36}$/);
  const detalle = page.getByTestId('detalle-del-pago');
  await expect(detalle.getByTestId('detalle-tipo')).toHaveText('Pago de un contrato');
  await expect(detalle.getByTestId('detalle-metodo')).toContainText('Mercado Pago');
  await expect(detalle.getByText(/\d{2}\/\d{2}\/\d{4}, \d{2}:\d{2}/).first()).toBeVisible();
  await expect(detalle.getByTestId('registro-mp-operacion')).toContainText('55443322');
  await detalle.getByTestId('detalle-relacion').click();
  await expect(page).toHaveURL(new RegExp(`/contracts/${contratoId}`));
});
