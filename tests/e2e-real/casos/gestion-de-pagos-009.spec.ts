import { test, expect } from '../ayudas/base';
import { Persona } from '../ayudas/personas';
import { administradorEn } from '../ayudas/flujos';
import { consulta } from '../ayudas/base-de-datos';
import { idDeLaCuenta } from '../ayudas/trabajos-de-prueba';

/**
 * Spec 009, T10: «Gestión de pagos» queda solo con la plata que entra. No hay «Confirmar para Pago» ni «Volver a garantía», y el historial
 * de lo que se les pagó a mano a los trabajadores antes de 009 está en Retiros, de solo lectura. La línea de tiempo de un pago de contrato termina en «Acreditado en el
 * saldo», con el día en que se liquida.
 */
test('Gestión de pagos: sin pagarle a mano al trabajador, y la línea de tiempo termina en el saldo con la fecha de liquidación', async ({ page, otraPersona }) => {
  const paginaDelCliente = await otraPersona();
  const cliente = Persona.nueva(paginaDelCliente, 'cliente');
  await cliente.darseDeAlta();
  const paginaDelTrabajador = await otraPersona();
  const trabajador = Persona.nueva(paginaDelTrabajador, 'cobra');
  await trabajador.darseDeAlta();
  const clienteId = await idDeLaCuenta(cliente.correo);
  const trabajadorId = await idDeLaCuenta(trabajador.correo);
  const titulo = `Pintura de una reja ${Date.now()}`;

  // Dos contratos terminados del mismo cliente: uno con el pago ya cerrado (el cobro en el saldo) y otro con el pago todavía en garantía,
  // que antes ofrecía «Confirmar para Pago».
  const armar = async (sufijo: string, estadoDelPago: string, estadoDelContratoPago: string, pagadoAMano = false) => {
    const [{ id: jobId }] = await consulta<{ id: string }>(
      `INSERT INTO jobs (id, title, summary, description, price, category, location, start_date, end_date, client_id, doer_id, status, selected_workers, max_workers, publication_paid, created_at, updated_at)
       VALUES (gen_random_uuid(), $1, 'Resumen de prueba', 'Descripción de un trabajo de prueba.', 18000, 'Reparaciones', 'Corrientes', now() - interval '6 hours', now() - interval '1 hour', $2, $3, 'completed', ARRAY[$3::uuid], 1, true, now(), now()) RETURNING id`,
      [`${titulo} ${sufijo}`, clienteId, trabajadorId],
    );
    const [{ id: contratoId }] = await consulta<{ id: string }>(
      `INSERT INTO contracts (id, job_id, client_id, doer_id, type, price, total_price, start_date, end_date, status, payment_status, escrow_status, terms_accepted, terms_accepted_by_client, terms_accepted_by_doer, client_confirmed, doer_confirmed, created_at, updated_at)
       VALUES (gen_random_uuid(), $1, $2, $3, 'trabajo', 18000, 18000, now() - interval '6 hours', now() - interval '1 hour', 'completed', $4, 'released', true, true, true, true, true, now(), now()) RETURNING id`,
      [jobId, clienteId, trabajadorId, estadoDelContratoPago],
    );
    // Un pago hecho a mano antes de 009 («Marcar como pagado») dejaba la fecha en que se procesó: con eso entra al historial.
    if (pagadoAMano) await consulta('UPDATE contracts SET payment_processed_at = now() - interval \'2 days\' WHERE id = $1', [contratoId]);
    await consulta(
      `INSERT INTO payments (id, contract_id, payer_id, recipient_id, amount, currency, status, payment_type, payment_method, is_escrow, platform_fee, description, approved_at, created_at, updated_at)
       VALUES (gen_random_uuid(), $1, $2, $3, 18000, 'ARS', $4, 'contract_payment', 'bank_transfer', true, 0, $5, now() - interval '1 day', now(), now())`,
      [contratoId, clienteId, trabajadorId, estadoDelPago, `Pago del contrato: ${titulo} ${sufijo}`],
    );
  };
  await armar('cerrado', 'completed', 'completed');
  await armar('en garantía', 'held_escrow', 'escrow');
  await armar('pagado a mano', 'completed', 'completed', true);

  const admin = page;
  await administradorEn(admin);
  await admin.goto(`/admin/pending-payments?search=${encodeURIComponent(titulo)}`);
  await expect(admin.getByRole('row').filter({ hasText: `${titulo} cerrado` })).toBeVisible({ timeout: 20_000 });
  await expect(admin.getByRole('row').filter({ hasText: `${titulo} en garantía` })).toBeVisible();

  // Nada para pagarle a mano al trabajador.
  await expect(admin.getByRole('button', { name: /Confirmar para Pago/i })).toHaveCount(0);
  await expect(admin.getByTestId('volver-a-garantia')).toHaveCount(0);
  // Gestión de pagos es solo la plata que entra: ni la lista para pagarle al trabajador ni su historial (que está en Retiros).
  await expect(admin.getByRole('tab', { name: /Trabajadores/i })).toHaveCount(0);
  await expect(admin.getByRole('tab', { name: 'Pagos a la App' })).toBeVisible();
  await expect(admin.getByRole('tab', { name: 'Devoluciones' })).toBeVisible();

  // La línea de tiempo del pago cerrado termina en el saldo, con el día en que se liquida; la del que está en garantía no ofrece confirmarlo.
  await admin.getByRole('row').filter({ hasText: `${titulo} cerrado` }).getByTitle('Ver proceso / timeline').click();
  await expect(admin.getByText('Proceso del pago')).toBeVisible();
  await expect(admin.getByText('Acreditado en el saldo', { exact: true })).toBeVisible();
  await expect(admin.getByTestId('plazos-proximo')).toContainText(/Acreditado en el saldo del trabajador — se liquida el \d+\/\d+\/\d{4}/);
  await expect(admin.getByText('Pagado al trabajador')).toHaveCount(0);
  await expect(admin.getByText('Confirmado para pago')).toHaveCount(0);
  await admin.screenshot({ path: 'tests/e2e-real/.registros/T10-linea-de-tiempo.png', fullPage: true });
  // Se cierra tocando el fondo, fuera del cuadro (a la izquierda está el menú del panel, por encima del fondo).
  await admin.mouse.click(1260, 400);
  await expect(admin.getByText('Proceso del pago')).toHaveCount(0);

  await admin.getByRole('row').filter({ hasText: `${titulo} en garantía` }).getByTitle('Ver proceso / timeline').click();
  await expect(admin.getByText('Proceso del pago')).toBeVisible();
  await expect(admin.getByRole('button', { name: /Confirmar para pago/i })).toHaveCount(0);

  // El historial de lo pagado a mano antes de 009 está en Retiros, de solo lectura: el pagado a mano aparece; el que cobró por su saldo, no.
  await admin.mouse.click(1260, 400);
  await admin.goto('/admin/withdrawals');
  const seccion = admin.getByTestId('seccion-historial-pagos-a-trabajadores');
  await seccion.locator('summary').click();
  const historial = seccion.getByTestId('historial-pagos-a-trabajadores');
  await historial.getByPlaceholder('Buscar por trabajo, trabajador, CBU...').fill(titulo);
  await expect(historial.getByRole('row').filter({ hasText: `${titulo} pagado a mano` })).toBeVisible({ timeout: 20_000 });
  await expect(historial.getByRole('row').filter({ hasText: `${titulo} cerrado` })).toHaveCount(0);
  await expect(historial.getByRole('button')).toHaveCount(0);
  await expect(admin.getByText(/Exportar Excel/)).toHaveCount(0);
  await admin.screenshot({ path: 'tests/e2e-real/.registros/T10-historial-en-retiros.png', fullPage: true });
});
