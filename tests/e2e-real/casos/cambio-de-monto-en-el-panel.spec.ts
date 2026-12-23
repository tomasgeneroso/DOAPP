import { test, expect } from '../ayudas/base';
import { administradorEn } from '../ayudas/flujos';
import { consulta } from '../ayudas/base-de-datos';
import { Persona } from '../ayudas/personas';
import { idDeLaCuenta, trabajoAbierto } from '../ayudas/trabajos-de-prueba';

/**
 * «En el panel debe detallarme si el pago es relacionado a una modificación del monto. El admin debe aprobar de la misma manera» (dueño, 2026-12-23).
 * Un aumento del presupuesto pagado por transferencia: la fila dice de cuánto a cuánto y por qué, la aprobación en un paso la cubre
 * la integración (`aumentoDePrecioAprobacion.test.ts`).
 */
test('el panel muestra el cambio de monto y lo aprueba en un paso', async ({ page, otraPersona }) => {
  test.setTimeout(240_000);
  const cliente = Persona.nueva(page, 'aumentoenelpanel');
  await cliente.darseDeAlta();
  const clienteId = await idDeLaCuenta(cliente.correo);
  const titulo = `[PRUEBA] Aumento en el panel ${Date.now().toString(36)}`;
  const jobId = await trabajoAbierto({ titulo, clienteId });
  await consulta(
    `UPDATE jobs SET price = 20000, pending_new_price = 26000, pending_payment_amount = 6600, previous_status = 'open', status = 'paused', price_change_reason = 'Se suma el baño' WHERE id = $1`,
    [jobId],
  );
  const [{ id: pagoId }] = await consulta<{ id: string }>(
    `INSERT INTO payments (id, payer_id, amount, currency, status, payment_type, payment_method, is_escrow, platform_fee, platform_fee_percentage, description, metadata, created_at, updated_at)
     VALUES (gen_random_uuid(), $1, 6600, 'ARS', 'pending_verification', 'budget_increase', 'bank_transfer', false, 600, 10, $2,
             jsonb_build_object('cambioDeMonto', jsonb_build_object('origen', 'trabajo', 'precioAnterior', 20000, 'precioNuevo', 26000, 'motivo', 'Se suma el baño')), now(), now())
     RETURNING id`,
    [clienteId, `Aumento de presupuesto: ${titulo}`],
  );
  await consulta('UPDATE jobs SET publication_payment_id = $2 WHERE id = $1', [jobId, pagoId]);

  const admin = await otraPersona();
  await administradorEn(admin);
  await admin.goto(`/admin/pending-payments?search=${encodeURIComponent(titulo)}`);
  const fila = admin.getByRole('row').filter({ hasText: cliente.correo });
  await expect(fila).toBeVisible({ timeout: 30_000 });
  await expect(fila.getByTestId('tipo-del-pago')).toHaveText('Aumento de presupuesto');
  await expect(fila.getByTestId('cambio-de-monto')).toContainText('Aumento del presupuesto del trabajo');
  await expect(fila.getByTestId('cambio-de-monto-montos')).toHaveText('$20.000,00 → $26.000,00 (+$6.000,00)');
  await expect(fila.getByTestId('cambio-de-monto')).toContainText('Se suma el baño');
  // El total cobrado es el monto del pago (antes se sumaba como texto: «$6600600»).
  await expect(fila).toContainText('$6.600,00');

  await admin.screenshot({ path: test.info().outputPath('panel-cambio-de-monto.png'), fullPage: false });
});
