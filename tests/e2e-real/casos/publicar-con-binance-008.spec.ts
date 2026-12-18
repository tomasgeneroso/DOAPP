import { test, expect } from '../ayudas/base';
import { administradorEn, clienteQueLlegaAlPago, estadoDelTrabajo, filaDelTrabajo, pagosDelTrabajo, publicarYLlegarAlPago } from '../ayudas/flujos';
import { comprobante } from '../ayudas/transferencia';
import { consulta } from '../ayudas/base-de-datos';

/**
 * Spec 008, T18f (pedido del dueño, 2026-12-18): «pago por Binance debe visualizar los datos de pago, luego subir comprobante, ahí el admin
 * aprueba». Antes, una publicación pagada con Binance caía en el camino de Mercado Pago y el pago quedaba registrado como Mercado Pago.
 */
test('T18f · publicar pagando con Binance: se ven los datos, se sube el comprobante y el administrador aprueba desde Publicaciones', async ({ page, otraPersona }) => {
  await clienteQueLlegaAlPago(page);
  const trabajo = await publicarYLlegarAlPago(page);

  // Elige Binance: ve a dónde pagar (ID de Binance de DOAPP, el que está cargado en el servidor) y el monto en USDT.
  await page.getByRole('button', { name: /Binance Pay/ }).click();
  await expect(page.getByText('555000111').first()).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText('@doapp_pruebas')).toBeVisible();
  await expect(page.getByText(/USDT/).first()).toBeVisible();
  await expect(page.getByTestId('binance-no-disponible')).toHaveCount(0);

  // Pagó en Binance: carga sus datos y el comprobante.
  const operacion = `BNB${Date.now()}`;
  await page.getByLabel(/Tu Binance ID/).fill('987654321');
  await page.getByLabel(/Transaction ID/).fill(operacion);
  await page.locator('input[type=file][accept=".png,.jpg,.jpeg"]').setInputFiles(comprobante('captura-binance.png'));
  await page.getByRole('button', { name: 'Completar pago' }).click();
  await expect(page).toHaveURL(/\/my-jobs/, { timeout: 30_000 });

  // Un pago de Binance (no de Mercado Pago) esperando la aprobación, y la publicación sin publicar.
  await expect.poll(async () => (await pagosDelTrabajo(trabajo.datos.titulo)).length).toBe(1);
  const [pago] = await consulta<{ id: string; payment_method: string; status: string; mercadopago_preference_id: string | null }>(
    'SELECT p.id, p.payment_method, p.status, p.mercadopago_preference_id FROM payments p JOIN jobs j ON j.publication_payment_id = p.id WHERE j.id = $1',
    [trabajo.jobId],
  );
  expect(pago.payment_method).toBe('binance');
  expect(pago.status).toBe('pending_verification');
  expect(pago.mercadopago_preference_id).toBeNull();
  expect(await estadoDelTrabajo(trabajo.jobId)).toBe('pending_approval');
  expect(await consulta("SELECT id FROM payment_proofs WHERE payment_id = $1 AND is_active = true AND status = 'pending' AND binance_transaction_hash IS NOT NULL", [pago.id])).toHaveLength(1);

  // El administrador lo aprueba desde Publicaciones con el comprobante del cliente.
  const paginaAdmin = await otraPersona();
  await administradorEn(paginaAdmin);
  const avisos: string[] = [];
  paginaAdmin.on('dialog', (d) => {
    avisos.push(d.message());
    void d.accept();
  });
  await paginaAdmin.goto('/admin/jobs?vista=moderacion');
  const fila = filaDelTrabajo(paginaAdmin, trabajo.datos.titulo);
  await fila.getByTestId('aprobar-publicacion').click();
  const ventana = paginaAdmin.getByTestId('aprobar-con-comprobante');
  await expect(ventana).toContainText('se pagó por Binance');
  await expect(ventana).toContainText('El cliente subió un comprobante');
  await ventana.getByRole('button', { name: 'Aprobar y publicar' }).click();

  await expect.poll(() => estadoDelTrabajo(trabajo.jobId), { timeout: 20_000 }).toBe('open');
  await expect.poll(() => avisos.length).toBeGreaterThan(0);
  expect(avisos[0]).toContain('la publicación quedó publicada');
  expect((await pagosDelTrabajo(trabajo.datos.titulo)).map((p) => p.status)).toEqual(['completed']);
});
