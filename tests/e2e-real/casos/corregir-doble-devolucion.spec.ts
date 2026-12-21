import { test, expect } from '../ayudas/base';
import { administradorEn, clienteQueLlegaAlPago, publicarYLlegarAlPago } from '../ayudas/flujos';
import { consulta } from '../ayudas/base-de-datos';

/**
 * Corregir una devolución duplicada desde el panel (pedido del dueño, 2026-12-21: «permitir corregir la doble devolución desde el admin, rol
 * owner y admin»). Una publicación cancelada devolvió su precio al saldo dos veces por el mismo pago (lo que pasaba antes de la corrección de
 * la reprogramación). El administrador la ve en Auditoría de saldos, toca «Corregir», confirma, y el saldo del cliente baja el excedente.
 */
const MONTO = 7_300;
const pesos = (n: number) => `$${n.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

test('el admin corrige una devolución duplicada desde Auditoría de saldos, con confirmación, y queda una sola', async ({ page, otraPersona }) => {
  const cliente = await clienteQueLlegaAlPago(page);
  const trabajo = await publicarYLlegarAlPago(page);
  await consulta(`UPDATE jobs SET status = 'cancelled' WHERE id = $1`, [trabajo.jobId]);

  // Dos devoluciones por cancelación del mismo pago, con su saldo (el libro y el saldo cierran: solo sobra la segunda).
  const pagoId = crypto.randomUUID();
  for (const [antes, despues, hace] of [[0, MONTO, '2 days'], [MONTO, 2 * MONTO, '1 day']] as const) {
    await consulta(
      `INSERT INTO balance_transactions (id, user_id, type, amount, balance_before, balance_after, description, status, metadata, created_at, updated_at)
       SELECT gen_random_uuid(), id, 'refund', $2, $3, $4, 'Saldo a favor por cancelación', 'completed',
              jsonb_build_object('origen', 'cancelacion', 'reason', 'job_cancelled_sin_trabajador', 'jobId', $5::text, 'pagoId', $6::text),
              now() - $7::interval, now() - $7::interval
         FROM users WHERE lower(email) = lower($1)`,
      [cliente.correo, MONTO, antes, despues, trabajo.jobId, pagoId, hace],
    );
  }
  await consulta('UPDATE users SET balance_ars = $2 WHERE lower(email) = lower($1)', [cliente.correo, 2 * MONTO]);

  const admin = await otraPersona();
  await administradorEn(admin, 'admin');
  await admin.goto('/admin/auditoria-saldos');
  const fila = admin.getByTestId(`duplicada-${trabajo.jobId}`);
  await expect(fila).toBeVisible({ timeout: 20_000 });
  await expect(fila).toContainText(`de más: ${pesos(MONTO)}`);

  await fila.getByRole('button', { name: 'Corregir' }).click();
  await expect(fila).toContainText(`¿Descontar ${pesos(MONTO)} del saldo de`);
  await fila.getByRole('button', { name: 'Sí, descontar' }).click();
  await expect(admin.getByRole('status').filter({ hasText: 'Corregida' })).toBeVisible();
  await expect(fila).toHaveCount(0);

  const [{ balance_ars }] = await consulta<{ balance_ars: string }>('SELECT balance_ars FROM users WHERE lower(email) = lower($1)', [cliente.correo]);
  expect(Number(balance_ars)).toBe(MONTO);
  const rastro = await consulta(`SELECT 1 FROM audit_logs WHERE action = 'balance.correccion_doble_devolucion' AND "targetId" = $1`, [trabajo.jobId]);
  expect(rastro).toHaveLength(1);
});

test('soporte no ve la sección para corregir', async ({ page }) => {
  await administradorEn(page, 'support');
  await page.goto('/admin/auditoria-saldos');
  await expect(page.getByRole('heading', { name: 'Auditoría de saldos' })).toBeVisible();
  await expect(page.getByTestId('devoluciones-duplicadas')).toHaveCount(0);
});
