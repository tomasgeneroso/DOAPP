import { test, expect } from '../ayudas/base';
import { administradorEn, clienteQueLlegaAlPago, filaDelTrabajo, publicarYPagar } from '../ayudas/flujos';
import { consulta } from '../ayudas/base-de-datos';

const PDF = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n');

/**
 * Spec 008, T12 (D9 y D14): lo que sale publicado al pagar por Mercado Pago queda «sin revisar» en el panel. El administrador lo ve en su lista, con el
 * registro de la operación de Mercado Pago como comprobante, y lo marca revisada (sin desmarcar). Quien pagó puede sumar su comprobante: es opcional y
 * no cambia nada del pago.
 */
test('T12 · pagada por Mercado Pago: «sin revisar» con el registro de la operación, comprobante opcional y «Marcar revisada»', async ({ page, otraPersona }) => {
  const paginaAdmin = await otraPersona();
  await administradorEn(paginaAdmin);
  await clienteQueLlegaAlPago(page);
  const trabajo = await publicarYPagar(page);

  // Quien pagó ve, en «Detalles del pago», el registro de Mercado Pago y puede sumar su comprobante.
  await page.goto(`/jobs/${trabajo.jobId}`);
  const detalles = page.getByTestId('detalles-del-pago');
  await detalles.getByRole('button', { name: /Detalles del pago/ }).click();
  await expect(detalles.getByTestId('registro-mp')).toBeVisible();
  await expect(detalles.getByTestId('registro-mp')).toContainText('En un pago (sin cuotas)');
  await detalles.getByTestId('input-comprobante-opcional').setInputFiles({ name: 'mi-comprobante.pdf', mimeType: 'application/pdf', buffer: PDF });
  await expect(detalles.getByText(/Comprobante agregado/)).toBeVisible();
  const [pago] = await consulta<{ status: string; id: string }>('SELECT p.status, p.id FROM payments p JOIN jobs j ON j.publication_payment_id = p.id WHERE j.id = $1', [trabajo.jobId]);
  expect(pago.status).toBe('completed');
  expect((await consulta<{ status: string }>('SELECT status FROM jobs WHERE id = $1', [trabajo.jobId]))[0].status).toBe('open');
  expect(await consulta('SELECT id FROM payment_proofs WHERE payment_id = $1 AND is_active = false', [pago.id])).toHaveLength(1);

  // El administrador la encuentra en «Sin revisar», con el registro de Mercado Pago en la columna del comprobante.
  await paginaAdmin.goto('/admin/jobs?vista=moderacion');
  await paginaAdmin.getByTestId('tarjeta-sin-revisar').click();
  const fila = filaDelTrabajo(paginaAdmin, trabajo.datos.titulo);
  await expect(fila.getByTestId('registro-mp-en-la-fila')).toContainText('Mercado Pago');

  // «Marcar revisada»: sale de la lista y queda quién y cuándo, con su asiento en la auditoría.
  await fila.getByTestId('marcar-revisada').click();
  await expect(fila).toHaveCount(0);
  await expect
    .poll(async () => (await consulta<{ reviewed_at: string | null }>('SELECT reviewed_at FROM jobs WHERE id = $1', [trabajo.jobId]))[0].reviewed_at, { timeout: 10_000 })
    .not.toBeNull();
  expect(await consulta("SELECT id FROM audit_logs WHERE action = 'job.reviewed' AND \"targetId\" = $1", [trabajo.jobId])).toHaveLength(1);
});
