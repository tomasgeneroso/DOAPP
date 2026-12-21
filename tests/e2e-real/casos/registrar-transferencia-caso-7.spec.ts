import { test, expect } from '../ayudas/base';
import { administradorEn, clienteQueLlegaAlPago, estadoDelTrabajo, filaDelTrabajo, publicarYLlegarAlPago } from '../ayudas/flujos';
import { comprobante } from '../ayudas/transferencia';
import { consulta } from '../ayudas/base-de-datos';

/**
 * QA de staging, caso 7 (pedido del dueño, 2026-12-21: «agregalo al panel»). El cliente toca «Pagar y publicar después» y transfiere sin
 * avisar: la publicación no tiene ningún pago. El administrador la encuentra en Publicaciones, toca «Registrar transferencia», ve el total que
 * calcula el servidor, sube el comprobante y la publica. La historia dice que un administrador registró la transferencia.
 */
test('caso 7 · sin ningún pago, el administrador registra la transferencia con comprobante y queda publicada', async ({ page, otraPersona }) => {
  await clienteQueLlegaAlPago(page);
  const trabajo = await publicarYLlegarAlPago(page);
  await page.getByRole('button', { name: 'Pagar y publicar después' }).click();
  await expect(page).toHaveURL(/\/my-jobs/);
  expect(await consulta('SELECT id FROM payments WHERE job_id = $1', [trabajo.jobId])).toHaveLength(0);

  const paginaAdmin = await otraPersona();
  const admin = await administradorEn(paginaAdmin);
  const avisos: string[] = [];
  paginaAdmin.on('dialog', (d) => {
    avisos.push(d.message());
    void d.accept();
  });
  await paginaAdmin.goto(`/admin/jobs?vista=moderacion&search=${encodeURIComponent(trabajo.datos.titulo)}`);
  const fila = filaDelTrabajo(paginaAdmin, trabajo.datos.titulo);
  await expect(fila).toBeVisible({ timeout: 20_000 });
  await expect(fila.getByTestId('aprobar-publicacion')).toHaveCount(0); // no hay pago que aprobar

  await fila.getByTestId('registrar-transferencia').click();
  const ventana = paginaAdmin.getByTestId('aprobar-con-comprobante');
  await expect(ventana.getByRole('heading', { name: 'Registrar transferencia' })).toBeVisible();
  const total = ventana.getByTestId('total-a-registrar');
  await expect(total).toBeVisible();
  // El total es el mismo que le muestra la pantalla de pago al cliente.
  const pesos = (t: string) => Number(t.replace(/[^\d,]/g, '').replace(',', '.'));
  expect(pesos(await total.innerText())).toBeCloseTo(trabajo.totalEnDoapp, 2);

  const registrar = ventana.getByRole('button', { name: 'Registrar y publicar' });
  await expect(registrar).toBeDisabled(); // el comprobante es obligatorio
  await ventana.getByTestId('archivo-del-comprobante').setInputFiles(comprobante('transferencia-sin-avisar.png'));
  await registrar.click();

  await expect.poll(() => estadoDelTrabajo(trabajo.jobId), { timeout: 20_000 }).toBe('open');
  await expect.poll(() => avisos.length).toBeGreaterThan(0);
  expect(avisos[0]).toContain('la publicación quedó publicada');

  const [pago] = await consulta<{ payment_method: string; status: string; amount: string; registrado_por: string }>(
    "SELECT payment_method, status, amount, metadata->>'registradoPor' AS registrado_por FROM payments WHERE job_id = $1",
    [trabajo.jobId],
  );
  const [delAdmin] = await consulta<{ id: string }>('SELECT id FROM users WHERE lower(email) = lower($1)', [admin.correo]);
  expect(pago).toMatchObject({ payment_method: 'bank_transfer', status: 'completed', registrado_por: delAdmin.id });

  await paginaAdmin.goto(`/admin/jobs/${trabajo.jobId}/expediente`);
  await paginaAdmin.getByRole('tab', { name: /Cronología/ }).click();
  await expect(paginaAdmin.getByText('Transferencia registrada por un administrador').first()).toBeVisible({ timeout: 15_000 });
});
