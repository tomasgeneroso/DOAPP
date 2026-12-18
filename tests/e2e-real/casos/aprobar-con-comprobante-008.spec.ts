import { test, expect } from '../ayudas/base';
import { administradorEn, clienteQueLlegaAlPago, estadoDelTrabajo, filaDelTrabajo, publicarYLlegarAlPago } from '../ayudas/flujos';
import { comprobante } from '../ayudas/transferencia';
import { consulta } from '../ayudas/base-de-datos';

/**
 * Spec 008, T18e (pedido del dueño, 2026-12-18): una publicación por transferencia se aprueba desde Publicaciones con un comprobante, en un
 * solo paso. Si el cliente no lo subió (se lo mandó al equipo por otro lado), lo sube el administrador. Queda en la historia de la publicación.
 */
test('T18e · el cliente no subió el comprobante: el administrador lo sube desde Publicaciones, se publica y queda en la historia', async ({ page, otraPersona }) => {
  await clienteQueLlegaAlPago(page);
  const trabajo = await publicarYLlegarAlPago(page);

  // El cliente elige transferencia y no sube el comprobante: el pago queda esperando y la publicación sin publicar.
  const orden = await page.request.post('/api/payments/create-order', {
    data: { jobId: trabajo.jobId, paymentType: 'job_publication', paymentMethod: 'bank_transfer' },
  });
  expect(orden.ok()).toBe(true);
  expect(await estadoDelTrabajo(trabajo.jobId)).toBe('pending_payment');

  const paginaAdmin = await otraPersona();
  const admin = await administradorEn(paginaAdmin);
  const avisos: string[] = [];
  paginaAdmin.on('dialog', (d) => {
    avisos.push(d.message());
    void d.accept();
  });
  await paginaAdmin.goto('/admin/jobs?vista=moderacion');
  const fila = filaDelTrabajo(paginaAdmin, trabajo.datos.titulo);
  await expect(fila).toContainText('Sin comprobante');

  // «Aprobar» abre la ventana del comprobante: sin archivo no deja aprobar.
  await fila.getByTestId('aprobar-publicacion').click();
  const ventana = paginaAdmin.getByTestId('aprobar-con-comprobante');
  await expect(ventana).toContainText('El cliente todavía no subió un comprobante');
  const aprobar = ventana.getByRole('button', { name: 'Aprobar y publicar' });
  await expect(aprobar).toBeDisabled();

  await ventana.getByTestId('archivo-del-comprobante').setInputFiles(comprobante('enviado-por-whatsapp.png'));
  await ventana.getByLabel('Número de operación (opcional)').fill(`OP-T18E-${Date.now()}`);
  await aprobar.click();

  await expect.poll(() => estadoDelTrabajo(trabajo.jobId), { timeout: 20_000 }).toBe('open');
  await expect.poll(() => avisos.length).toBeGreaterThan(0);
  expect(avisos[0]).toContain('la publicación quedó publicada');

  // Quedó el comprobante del administrador, la publicación revisada por él y el pago aprobado por él.
  const [fila_] = await consulta<{ reviewed_by: string; pago: string; aprobado_por: string; estado_pago: string }>(
    'SELECT j.reviewed_by, p.id AS pago, p.approved_by AS aprobado_por, p.status AS estado_pago FROM jobs j JOIN payments p ON p.id = j.publication_payment_id JOIN users u ON u.id = j.reviewed_by WHERE j.id = $1',
    [trabajo.jobId],
  );
  const [delAdmin] = await consulta<{ id: string }>('SELECT id FROM users WHERE lower(email) = lower($1)', [admin.correo]);
  expect(fila_.reviewed_by).toBe(delAdmin.id);
  expect(fila_.aprobado_por).toBe(delAdmin.id);
  expect(fila_.estado_pago).toBe('completed');
  expect(await consulta("SELECT id FROM payment_proofs WHERE payment_id = $1 AND kind = 'admin_verification' AND user_id = $2", [fila_.pago, delAdmin.id])).toHaveLength(1);

  // En el expediente (la historia de la publicación) se ve quién subió el comprobante.
  await paginaAdmin.goto(`/admin/jobs/${trabajo.jobId}/expediente`);
  await paginaAdmin.getByRole('tab', { name: /Cronología/ }).click();
  const evento = paginaAdmin.getByText('Comprobante subido por un administrador').first();
  await expect(evento).toBeVisible({ timeout: 15_000 });
});
