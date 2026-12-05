import type { Page } from '@playwright/test';
import { test, expect } from '../ayudas/base';
import { consulta } from '../ayudas/base-de-datos';
import { administradorEn } from '../ayudas/flujos';
import { Persona } from '../ayudas/personas';
import { comprobante } from '../ayudas/transferencia';
import { trabajoAbierto } from '../ayudas/trabajos-de-prueba';

/**
 * Tercera tanda de pedidos del dueño del 2026-12-05, en un navegador real y con las dos partes:
 *  - «Mis trabajos»: las tarjetas cuentan lo que listan (el borrador que quedó guardado en el navegador y el borrador sin pagar);
 *  - el aviso de que el cobro no llega al instante, ANTES de postularse;
 *  - el pedido de comprobante por el chat, con su cuadro para adjuntar y la etiqueta «Admin DOAPP»;
 *  - «Pagos a trabajadores»: el CBU en claro, «Adelantar igual» con un motivo y «¿Por qué no aparece un contrato?».
 */
const idDe = async (correo: string) => (await consulta<{ id: string }>('SELECT id FROM users WHERE lower(email) = lower($1)', [correo]))[0].id;
const capturar = async (page: Page, ruta: string) => {
  await page.waitForTimeout(700); // que terminen las transiciones
  await page.screenshot({ path: ruta, fullPage: true });
};

test('Mis trabajos: el borrador guardado en el navegador y el borrador sin pagar se cuentan donde se ven', async ({ page }, info) => {
  const yo = await administradorEn(page, 'admin');
  const yoId = await idDe(yo.correo);
  const tarjeta = (nombre: RegExp) => page.getByRole('button').filter({ has: page.getByText(nombre) });
  const numero = async (nombre: RegExp) => Number((await tarjeta(nombre).locator('p').nth(1).innerText()).trim());
  const abrirMisTrabajos = async () => {
    const lista = page.waitForResponse((r) => r.url().includes('/api/jobs/my-jobs') && !r.url().includes('papelera') && r.request().method() === 'GET');
    await page.goto('/my-jobs');
    await lista;
    await expect(tarjeta(/^Borradores$/)).toBeVisible();
    await page.waitForTimeout(500);
  };

  await abrirMisTrabajos();
  const [borradores0, pendientes0, total0] = [await numero(/^Borradores$/), await numero(/^Pago pendiente$/i), await numero(/^Total$/)];

  // Un trabajo en borrador que nunca se pagó (lo que deja «Pagar y publicar después») y otro a medio escribir que vive en el navegador.
  const titulo = `[PRUEBA] Borrador sin pagar ${Date.now()}`;
  await consulta(
    `INSERT INTO jobs (id, title, summary, description, price, category, location, start_date, end_date, client_id, status, selected_workers, max_workers, publication_paid, created_at, updated_at)
     VALUES (gen_random_uuid(), $1, 'Resumen de prueba', 'Descripción de un trabajo de prueba.', 20000, 'Reparaciones', 'Corrientes', now() + interval '7 days', now() + interval '14 days', $2, 'draft', ARRAY[]::uuid[], 1, false, now(), now())`,
    [titulo, yoId],
  );
  await page.evaluate(
    ([clave, valor]) => window.localStorage.setItem(clave, valor),
    [`doapp:borrador-de-trabajo:${yoId}`, JSON.stringify({ version: 1, guardadoEl: new Date().toISOString(), title: '[PRUEBA] A medio escribir', tags: [], requirements: [], tareas: [] })],
  );
  await abrirMisTrabajos();

  // El borrador sin pagar es «Pago pendiente» (no «Borrador»: ya se guardó y falta pagarlo) y el que está en el navegador suma a «Borradores».
  expect(await numero(/^Pago pendiente$/i)).toBe(pendientes0 + 1);
  expect(await numero(/^Borradores$/)).toBe(borradores0 + 1);
  expect(await numero(/^Total$/)).toBe(total0 + 2);
  await capturar(page, info.outputPath('1-tarjetas-con-los-dos-borradores.png'));

  // Cada tarjeta lleva a lo que cuenta.
  await tarjeta(/^Borradores$/).click();
  await expect(page.getByTestId('borrador-a-medio-completar')).toContainText('[PRUEBA] A medio escribir');
  await tarjeta(/^Pago pendiente$/i).click();
  await expect(page.getByText(titulo).first()).toBeVisible();

  // Descartar el borrador del navegador baja la tarjeta en el mismo momento.
  await tarjeta(/^Borradores$/).click();
  await page.getByTestId('borrador-a-medio-completar').getByRole('button', { name: 'Descartar' }).click();
  await expect(page.getByTestId('borrador-a-medio-completar')).toHaveCount(0);
  expect(await numero(/^Borradores$/)).toBe(borradores0);
  expect(await numero(/^Total$/)).toBe(total0 + 1);
});

test('antes de postularse se avisa que el cobro no llega al instante, y por qué', async ({ page, otraPersona }, info) => {
  const publica = await administradorEn(page, 'admin');
  const trabaja = await otraPersona();
  await administradorEn(trabaja, 'support');
  const jobId = await trabajoAbierto({ titulo: `[PRUEBA] Aviso del cobro ${Date.now()}`, clienteId: await idDe(publica.correo) });

  await trabaja.goto(`/jobs/${jobId}/apply`);
  const aviso = trabaja.getByTestId('aviso-del-cobro');
  await expect(aviso).toBeVisible({ timeout: 20_000 });
  await expect(aviso).toContainText('Tu pago no llega en el momento de terminar el trabajo');
  await capturar(trabaja, info.outputPath('2-aviso-del-cobro.png'));
});

test('el equipo pide un comprobante por el chat: el mensaje trae el cuadro para subirlo, lleva la etiqueta del equipo y no se pide a quien no pagó', async ({ page, otraPersona }, info) => {
  const publica = await administradorEn(page, 'admin');
  const otra = await otraPersona();
  const trabaja = await administradorEn(otra, 'support');
  const [clienteId, trabajadorId] = [await idDe(publica.correo), await idDe(trabaja.correo)];
  const jobId = await trabajoAbierto({ titulo: `[PRUEBA] Comprobante por el chat ${Date.now()}`, clienteId });
  const postulacion = await otra.request.post('/api/proposals', { data: { job: jobId, coverLetter: 'Me interesa el trabajo', proposedPrice: 20000, estimatedDuration: 1 } });
  expect(postulacion.status(), await postulacion.text()).toBe(201);
  const [{ conversation_id: chat }] = await consulta<{ conversation_id: string }>("SELECT conversation_id FROM chat_messages WHERE metadata->>'action' IS NOT NULL AND metadata->>'jobId' = $1 LIMIT 1", [jobId]);

  // Una transferencia de quien trabaja que sigue sin comprobante, y otra pagada por quien publica (de otra persona).
  const pagoDe = async (quien: string) =>
    (
      await consulta<{ id: string }>(
        `INSERT INTO payments (id, payer_id, amount, currency, platform_fee, platform_fee_percentage, status, payment_type, payment_method, is_escrow, payer_confirmed, recipient_confirmed, refunded_amount, pending_verification, job_id, created_at, updated_at)
         VALUES (gen_random_uuid(), $1, 20000, 'ARS', 0, 0, 'pending', 'job_publication', 'bank_transfer', false, false, false, 0, false, $2, now(), now()) RETURNING id`,
        [quien, jobId],
      )
    )[0].id;
  const pagoDeQuienTrabaja = await pagoDe(trabajadorId);
  const pagoDeQuienPublica = await pagoDe(clienteId);
  const [{ id: tercero }] = await consulta<{ id: string }>('SELECT id FROM users WHERE id NOT IN ($1, $2) ORDER BY created_at LIMIT 1', [clienteId, trabajadorId]);
  const pagoDeUnTercero = await pagoDe(tercero);

  // Pedir el comprobante de un pago que NO hizo la otra persona del chat (el propio, o el de alguien que no está): el servidor lo frena y no manda nada.
  const contarMensajes = async () => Number((await consulta<{ n: string }>('SELECT count(*)::text AS n FROM chat_messages WHERE conversation_id = $1', [chat]))[0].n);
  const mensajesAntes = await contarMensajes();
  for (const paymentId of [pagoDeQuienPublica, pagoDeUnTercero]) {
    const ajeno = await page.request.post(`/api/chat/conversations/${chat}/messages`, { data: { content: 'Subí el comprobante, por favor', pedidoDeComprobante: { paymentId } } });
    expect(ajeno.status(), await ajeno.text()).toBe(409);
    expect((await ajeno.json()).code).toBe('NO_ES_QUIEN_PAGO');
  }
  expect(await contarMensajes()).toBe(mensajesAntes);

  // Pedírselo a quien sí lo hizo.
  const pedido = await page.request.post(`/api/chat/conversations/${chat}/messages`, { data: { content: 'Subí el comprobante de tu transferencia, por favor', pedidoDeComprobante: { paymentId: pagoDeQuienTrabaja } } });
  expect(pedido.status(), await pedido.text()).toBeLessThan(300);

  await otra.goto(`/messages/${chat}`);
  const cuadro = otra.getByTestId('pedido-de-comprobante');
  await expect(cuadro).toBeVisible({ timeout: 20_000 });
  // El mensaje del equipo se distingue de los demás.
  await expect(otra.getByTestId('mensaje-del-equipo').first()).toContainText('Admin DOAPP');
  await capturar(otra, info.outputPath('3-pedido-de-comprobante.png'));

  // Sin datos de la transferencia cargados, el cuadro lo dice y lleva a la pantalla de ESE pago (autodirigido), que los pide junto con el archivo.
  await expect(cuadro.getByTestId('pedido-comprobante-lleva-a-la-pantalla')).toBeVisible();
  await cuadro.getByRole('link', { name: 'Subir el comprobante' }).click();
  await expect(otra).toHaveURL(new RegExp(`/payments/${pagoDeQuienTrabaja}/comprobante`));
  await expect(otra.getByText(/comprobante/i).first()).toBeVisible();
  expect(comprobante().mimeType).toBe('image/png');
});

test('Pagos a trabajadores: el CBU se ve completo, se puede adelantar con un motivo y se explica por qué un contrato no aparece', async ({ page, otraPersona }, info) => {
  test.setTimeout(300_000);
  const cliente = Persona.nueva(page, 'paga');
  await cliente.darseDeAlta();
  const trabaja = Persona.nueva(await otraPersona(), 'cobra');
  await trabaja.darseDeAlta();
  const [clienteId, trabajadorId] = [await idDe(cliente.correo), await idDe(trabaja.correo)];
  const cbu = '0170099220000067797370';
  await consulta('UPDATE users SET banking_info = $2::jsonb WHERE id = $1', [trabajadorId, JSON.stringify({ cbu, bankName: 'Banco Prueba', accountHolder: 'Cobra Prueba', accountType: 'savings' })]);

  // Un trabajo recién terminado (el cliente todavía puede reclamar) cuya plata ya está en DOAPP por el pago de la publicación.
  const titulo = `[PRUEBA] Pago adelantado ${Date.now().toString(36)}`;
  const [{ id: jobId }] = await consulta<{ id: string }>(
    `INSERT INTO jobs (id, title, summary, description, price, category, location, start_date, end_date, client_id, status, doer_id, selected_workers, max_workers, publication_paid, created_at, updated_at)
     VALUES (gen_random_uuid(), $1, 'Resumen de prueba', 'Descripción de un trabajo de prueba.', 20000, 'Reparaciones', 'Corrientes', now() - interval '2 days', now() - interval '1 day', $2, 'completed', $3, ARRAY[$3::uuid], 1, true, now() - interval '3 days', now()) RETURNING id`,
    [titulo, clienteId, trabajadorId],
  );
  const [{ id: contratoId }] = await consulta<{ id: string }>(
    `INSERT INTO contracts (id, job_id, client_id, doer_id, type, price, total_price, start_date, end_date, status, payment_status, escrow_status, terms_accepted, terms_accepted_by_client, terms_accepted_by_doer, client_confirmed, doer_confirmed, client_confirmed_at, created_at, updated_at)
     VALUES (gen_random_uuid(), $1, $2, $3, 'trabajo', 20000, 20000, now() - interval '2 days', now() - interval '1 day', 'completed', 'pending_payout', 'released', true, true, true, true, true, now(), now() - interval '3 days', now()) RETURNING id`,
    [jobId, clienteId, trabajadorId],
  );
  const [{ id: pagoId }] = await consulta<{ id: string }>(
    `INSERT INTO payments (id, payer_id, amount, currency, platform_fee, platform_fee_percentage, status, payment_type, payment_method, is_escrow, payer_confirmed, recipient_confirmed, refunded_amount, pending_verification, job_id, approved_at, created_at, updated_at)
     VALUES (gen_random_uuid(), $1, 20000, 'ARS', 0, 0, 'completed', 'job_publication', 'bank_transfer', false, false, false, 0, false, $2, now() - interval '40 days', now() - interval '41 days', now()) RETURNING id`,
    [clienteId, jobId],
  );
  await consulta('UPDATE jobs SET publication_payment_id = $2 WHERE id = $1', [jobId, pagoId]);

  const delEquipo = await otraPersona();
  await administradorEn(delEquipo);
  const avisos: string[] = [];
  delEquipo.on('dialog', (d) => {
    avisos.push(d.message());
    void d.accept();
  });
  await delEquipo.goto('/admin/pending-payments?tab=workers');
  const fila = delEquipo.getByRole('row').filter({ hasText: titulo });
  await expect(fila).toBeVisible({ timeout: 30_000 });
  await fila.getByTitle('Ver detalles').first().click();

  // El CBU sale completo (con el cifrado del servidor no se podía transferir): se ve entero y se puede copiar.
  await expect(delEquipo.getByText(cbu).first()).toBeVisible({ timeout: 20_000 });

  // Con el reclamo todavía abierto, confirmar pide el motivo; antes de escribirlo el botón está apagado.
  await delEquipo.locator('input[type="file"]').first().setInputFiles(comprobante());
  await delEquipo.getByRole('button', { name: /Confirmar Liquidación/ }).click();
  const adelantar = delEquipo.getByTestId('adelantar-pago');
  await expect(adelantar).toBeVisible({ timeout: 20_000 });
  await expect(adelantar).toContainText('Todavía no se cumplió el plazo para reclamar');
  const confirmar = adelantar.getByRole('button', { name: 'Adelantar igual y confirmar el pago' });
  await expect(confirmar).toBeDisabled();
  await adelantar.getByLabel('Motivo para adelantar el pago').fill('corto');
  await expect(confirmar).toBeDisabled();
  await expect(adelantar).toContainText('Faltan 10 letras');
  await capturar(delEquipo, info.outputPath('4-adelantar-con-motivo.png'));
  await adelantar.getByLabel('Motivo para adelantar el pago').fill('La persona necesita cobrar hoy y el cliente ya confirmó el trabajo');
  await expect(confirmar).toBeEnabled();
  await confirmar.click();
  await expect.poll(() => avisos.some((a) => a.includes('Pago marcado como completado')), { timeout: 20_000 }).toBe(true);
  const [{ payment_status: estado }] = await consulta<{ payment_status: string }>('SELECT payment_status FROM contracts WHERE id = $1', [contratoId]);
  expect(estado).not.toBe('pending_payout');
  // Adelantar queda en la auditoría con severidad alta y el motivo escrito.
  const rastro = await consulta<{ n: string }>("SELECT count(*)::text AS n FROM audit_logs WHERE action = 'PAYOUT_HOLD_OVERRIDDEN' AND \"targetId\" = $1", [contratoId]);
  expect(Number(rastro[0].n)).toBe(1);

  // «¿Por qué no aparece?»: un contrato que ya se pagó deja de estar en la lista y la consulta dice por qué, con el id completo o con un pedazo.
  await delEquipo.goto('/admin/pending-payments?tab=workers');
  await delEquipo.getByTestId('por-que-no-esta').locator('summary').click();
  await delEquipo.getByLabel('Id del contrato').fill(contratoId.slice(0, 8));
  await delEquipo.getByRole('button', { name: 'Revisar' }).click();
  const respuesta = delEquipo.getByTestId('por-que-no-esta-respuesta');
  await expect(respuesta).toBeVisible({ timeout: 20_000 });
  await expect(respuesta).toContainText(/NO está en la lista|SÍ está en la lista/);
  await capturar(delEquipo, info.outputPath('5-por-que-no-aparece.png'));
  await delEquipo.getByLabel('Id del contrato').fill('00000000');
  await delEquipo.getByRole('button', { name: 'Revisar' }).click();
  await expect(delEquipo.getByText(/No encontramos|no existe|No hay ningún contrato/i).first()).toBeVisible({ timeout: 20_000 });
});
