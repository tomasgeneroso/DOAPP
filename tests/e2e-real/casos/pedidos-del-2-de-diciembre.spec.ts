import type { Page } from '@playwright/test';
import { test, expect } from '../ayudas/base';
import { consulta } from '../ayudas/base-de-datos';
import { administradorEn } from '../ayudas/flujos';
import { Persona } from '../ayudas/personas';

/**
 * Pedidos del dueño del 2026-12-02, en un navegador real y con las dos partes: la pestaña «Etiquetado» del perfil (solo la ve quien fue etiquetado), el cartel de «Esperando confirmación
 * del trabajador» sin «Ver contrato», y el pedido de datos bancarios desde «Detalles del pago».
 */
const capturar = async (page: Page, ruta: string) => {
  await page.waitForTimeout(700); // que terminen las transiciones
  await page.screenshot({ path: ruta, fullPage: true });
};
const idDe = async (correo: string) => (await consulta<{ id: string }>('SELECT id FROM users WHERE lower(email) = lower($1)', [correo]))[0].id;

/** Un trabajo de un lugar con su contrato: el estado y las confirmaciones que se pidan. */
async function trabajoConContrato(a: {
  titulo: string; clienteId: string; trabajadorId: string; estadoDelTrabajo: string; estadoDelContrato: string;
  clienteConfirmo: boolean; trabajadorConfirmo: boolean; pagoPendienteDeTransferir?: boolean;
  /** Terminado hace mucho: DOAPP no pide puntuarlo con la ventana obligatoria (solo la pide para los terminados desde que rige la regla). */
  antiguo?: boolean;
}) {
  const [{ id: jobId }] = await consulta<{ id: string }>(
    `INSERT INTO jobs (id, title, summary, description, price, category, location, start_date, end_date, client_id, status, doer_id, selected_workers, max_workers, publication_paid, created_at, updated_at)
     VALUES (gen_random_uuid(), $1, 'Resumen de prueba', 'Descripción de un trabajo de prueba.', 20000, 'Reparaciones', 'Corrientes', now() - interval '40 days', now() - interval '30 days', $2, $3, $4, ARRAY[$4::uuid], 1, true, now() - interval '41 days', now()) RETURNING id`,
    [a.titulo, a.clienteId, a.estadoDelTrabajo, a.trabajadorId],
  );
  const [{ id: contratoId }] = await consulta<{ id: string }>(
    `INSERT INTO contracts (id, job_id, client_id, doer_id, type, price, total_price, start_date, end_date, status, payment_status, escrow_status, terms_accepted, terms_accepted_by_client, terms_accepted_by_doer, client_confirmed, doer_confirmed, client_confirmed_at, created_at, updated_at)
     VALUES (gen_random_uuid(), $1, $2, $3, 'trabajo', 20000, 20000, now() - interval '40 days', now() - interval '30 days', $4, $5, $6, true, true, true, $7, $8, now() - interval '30 days', now() - interval '41 days', $9::timestamptz) RETURNING id`,
    [jobId, a.clienteId, a.trabajadorId, a.estadoDelContrato, a.pagoPendienteDeTransferir ? 'pending_payout' : 'held', a.pagoPendienteDeTransferir ? 'released' : 'held_escrow', a.clienteConfirmo, a.trabajadorConfirmo, a.antiguo ? '2020-01-01' : new Date().toISOString()],
  );
  if (a.pagoPendienteDeTransferir) {
    // La plata ya está en DOAPP por el pago de la publicación.
    const [{ id: pagoId }] = await consulta<{ id: string }>(
      `INSERT INTO payments (id, payer_id, amount, currency, platform_fee, platform_fee_percentage, status, payment_type, payment_method, is_escrow, payer_confirmed, recipient_confirmed, refunded_amount, pending_verification, job_id, approved_at, created_at, updated_at)
       VALUES (gen_random_uuid(), $1, 20000, 'ARS', 0, 0, 'completed', 'job_publication', 'bank_transfer', false, false, false, 0, false, $2, now() - interval '40 days', now() - interval '41 days', now()) RETURNING id`,
      [a.clienteId, jobId],
    );
    await consulta('UPDATE jobs SET publication_payment_id = $2 WHERE id = $1', [jobId, pagoId]);
  }
  return { jobId, contratoId };
}

test('Etiquetado: la pestaña la ve solo quien fue etiquetado, con la publicación y el trabajo; quien visita el perfil no la ve', async ({ page, otraPersona }, info) => {
  test.setTimeout(240_000);
  const autora = Persona.nueva(page, 'autora');
  await autora.darseDeAlta();
  const etiquetada = Persona.nueva(await otraPersona(), 'etiquetada');
  await etiquetada.darseDeAlta();
  const [autoraId, etiquetadaId] = [await idDe(autora.correo), await idDe(etiquetada.correo)];
  const sello = Date.now().toString(36);

  const { jobId } = await trabajoConContrato({
    titulo: `[PRUEBA] Cambio de cañería ${sello}`, clienteId: autoraId, trabajadorId: etiquetadaId, estadoDelTrabajo: 'completed', estadoDelContrato: 'completed', clienteConfirmo: true, trabajadorConfirmo: true, antiguo: true,
  });
  const publicada = await page.request.post('/api/posts', { data: { title: `Así quedó ${sello}`, description: 'El trabajo terminado.', type: 'post', linkedJob: jobId, taggedUsers: [etiquetadaId], tags: [] } });
  expect(publicada.status(), await publicada.text()).toBeLessThan(300);

  // ── La persona etiquetada, en SU perfil ──
  const suPagina = etiquetada.page;
  await suPagina.goto(`/profile/${etiquetadaId}`);
  const pestana = suPagina.getByRole('tab', { name: 'Etiquetado' });
  await expect(pestana).toBeVisible({ timeout: 20_000 });
  await pestana.click();
  const tarjeta = suPagina.getByTestId('publicacion-etiquetada');
  await expect(tarjeta).toHaveCount(1);
  await expect(tarjeta).toContainText(`Así quedó ${sello}`);
  await expect(tarjeta).toContainText(autora.datos.nombre);
  await expect(suPagina.getByTestId('trabajos-etiquetado')).toContainText(`[PRUEBA] Cambio de cañería ${sello}`);
  await capturar(suPagina, info.outputPath('1-etiquetado-en-mi-perfil.png'));
  await tarjeta.click();
  await expect(suPagina).toHaveURL(/\/posts\/[^/]+$/);

  // ── Quien visita su perfil NO ve la pestaña ──
  await page.goto(`/profile/${etiquetadaId}`);
  await expect(page.getByRole('tab', { name: 'Publicaciones' })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('tab', { name: 'Etiquetado' })).toHaveCount(0);

  // ── Quien no fue etiquetado ve la pestaña vacía y dicho con palabras ──
  await page.goto(`/profile/${autoraId}`);
  await page.getByRole('tab', { name: 'Etiquetado' }).click();
  await expect(page.getByTestId('etiquetado-vacio')).toContainText('Todavía no te etiquetaron en nada');
  await capturar(page, info.outputPath('2-etiquetado-vacio.png'));
});

test('«Esperando confirmación del trabajador» ya no ofrece «Ver contrato»', async ({ page, otraPersona }, info) => {
  const cliente = Persona.nueva(page, 'espera');
  await cliente.darseDeAlta();
  const trabaja = Persona.nueva(await otraPersona(), 'demora');
  await trabaja.darseDeAlta();
  const [clienteId, trabajadorId] = [await idDe(cliente.correo), await idDe(trabaja.correo)];
  const sello = Date.now().toString(36);
  const { jobId } = await trabajoConContrato({
    titulo: `[PRUEBA] Espera ${sello}`, clienteId, trabajadorId, estadoDelTrabajo: 'in_progress', estadoDelContrato: 'awaiting_confirmation', clienteConfirmo: true, trabajadorConfirmo: false,
  });

  await page.goto(`/jobs/${jobId}`);
  const aviso = page.getByText('Esperando confirmación del trabajador');
  await expect(aviso).toBeVisible({ timeout: 20_000 });
  const cartel = aviso.locator('xpath=ancestor::div[contains(@class,"rounded-2xl")][1]');
  await expect(cartel).toContainText('Estamos esperando que el trabajador también confirme');
  await expect(cartel.getByText(/Ver contrato/)).toHaveCount(0);
  await expect(cartel.getByRole('link')).toHaveCount(0);
  await capturar(page, info.outputPath('3-esperando-confirmacion.png'));
});

test('Detalles del pago: sin datos bancarios se le pide a quien trabajó que los cargue; le llega el aviso y no se le insiste', async ({ page, otraPersona }, info) => {
  test.setTimeout(240_000);
  const cliente = Persona.nueva(page, 'paga');
  await cliente.darseDeAlta();
  const trabaja = Persona.nueva(await otraPersona(), 'cobra');
  await trabaja.darseDeAlta();
  const [clienteId, trabajadorId] = [await idDe(cliente.correo), await idDe(trabaja.correo)];
  const sello = Date.now().toString(36);
  const titulo = `[PRUEBA] Cobro sin datos ${sello}`;
  await trabajoConContrato({ titulo, clienteId, trabajadorId, estadoDelTrabajo: 'completed', estadoDelContrato: 'completed', clienteConfirmo: true, trabajadorConfirmo: true, pagoPendienteDeTransferir: true, antiguo: true });

  const delEquipo = await otraPersona();
  await administradorEn(delEquipo);
  await delEquipo.goto('/admin/pending-payments?tab=workers');
  const fila = delEquipo.getByRole('row').filter({ hasText: titulo });
  await expect(fila).toBeVisible({ timeout: 30_000 });
  await fila.getByTitle('Ver detalles').first().click();

  const cartel = delEquipo.getByTestId('sin-datos-bancarios');
  await expect(cartel).toBeVisible({ timeout: 20_000 });
  await expect(cartel).toContainText('No se puede procesar el pago sin datos bancarios');
  await expect(delEquipo.getByTestId('cuando-se-pidieron')).toHaveText('Todavía no se le pidió que los cargue.');
  await capturar(delEquipo, info.outputPath('4-sin-datos-bancarios.png'));

  await delEquipo.getByLabel('Mensaje opcional para quien trabajó').fill('Pasame tu CBU o tu alias de Mercado Pago, por favor');
  await delEquipo.getByTestId('pedir-datos-bancarios').click();
  await expect(delEquipo.getByTestId('resultado-del-pedido-de-datos')).toContainText('Le avisamos');
  await expect(delEquipo.getByTestId('cuando-se-pidieron')).toContainText('Se le pidió el');
  // Hoy no se le vuelve a pedir: el botón queda apagado y lo dice.
  await expect(delEquipo.getByTestId('pedir-datos-bancarios')).toBeDisabled();
  await expect(cartel).toContainText('Ya se le pidió hoy');
  await capturar(delEquipo, info.outputPath('5-pedido-enviado.png'));

  // A quien trabajó le llegó el aviso dentro de DOAPP, con el enlace para cargarlos y el mensaje del equipo.
  const suPagina = trabaja.page;
  await suPagina.goto('/notifications');
  await expect(suPagina.getByText('Necesitamos tus datos para pagarte').first()).toBeVisible({ timeout: 20_000 });
  await expect(suPagina.getByText(/Pasame tu CBU o tu alias de Mercado Pago/).first()).toBeVisible();
  await capturar(suPagina, info.outputPath('6-aviso-a-quien-trabajo.png'));
  const filas = await consulta<{ n: string }>("SELECT count(*)::text AS n FROM notifications WHERE recipient_id = $1 AND title = 'Necesitamos tus datos para pagarte'", [trabajadorId]);
  expect(filas[0].n).toBe('1');
});

test('publicar un trabajo compartido: Enter en un campo no publica; el botón sí', async ({ page, otraPersona }, info) => {
  test.setTimeout(240_000);
  const trabaja = Persona.nueva(page, 'comparte');
  await trabaja.darseDeAlta();
  const cliente = Persona.nueva(await otraPersona(), 'contrato');
  await cliente.darseDeAlta();
  const [trabajadorId, clienteId] = [await idDe(trabaja.correo), await idDe(cliente.correo)];
  const sello = Date.now().toString(36);
  const { jobId } = await trabajoConContrato({
    titulo: `[PRUEBA] Compartible ${sello}`, clienteId, trabajadorId, estadoDelTrabajo: 'completed', estadoDelContrato: 'completed', clienteConfirmo: true, trabajadorConfirmo: true, antiguo: true,
  });

  const intentosDePublicar: string[] = [];
  page.on('request', (r) => {
    if (r.method() === 'POST' && /\/api\/(posts|portfolio)\/?$/.test(new URL(r.url()).pathname)) intentosDePublicar.push(r.url());
  });

  await page.goto(`/portfolio/create?fromJob=${jobId}`);
  const titulo = page.locator('form input[type="text"][required]').first();
  await expect(titulo).toBeVisible({ timeout: 20_000 });
  await titulo.fill(`Así quedó ${sello}`);
  await page.locator('textarea').first().fill('El trabajo quedó terminado y funcionando.');

  // El formulario está completo: sin la guarda, Enter lo enviaría.
  await titulo.press('Enter');
  await page.waitForTimeout(1500);
  expect(intentosDePublicar).toEqual([]);
  await expect(page).toHaveURL(/\/portfolio\/create/);
  await capturar(page, info.outputPath('7-enter-no-publica.png'));

  // Con el botón, sí.
  await page.locator('form button[type="submit"]').click();
  await expect.poll(() => intentosDePublicar.length, { timeout: 20_000 }).toBeGreaterThan(0);
});
