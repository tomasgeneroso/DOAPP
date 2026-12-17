import type { Page } from '@playwright/test';
import { test, expect } from '../ayudas/base';
import { consulta } from '../ayudas/base-de-datos';
import { administradorEn } from '../ayudas/flujos';
import { Persona } from '../ayudas/personas';
import { contratarAMano, trabajoAbierto } from '../ayudas/trabajos-de-prueba';

/**
 * Pedidos del dueño del 2026-12-02, en un navegador real y con las dos partes: la pestaña «Etiquetado» del perfil (pública), el cartel de «Esperando confirmación del trabajador» sin «Ver contrato»,
 * el pedido de datos bancarios desde «Detalles del pago», la lista de tareas que queda fija al contratar, el trabajo y sus fotos dentro de la publicación, el horario disponible en el perfil y
 * las estadísticas de las promociones de perfil (clics, rebote, tiempo, mensajes) para quien pagó y para el equipo.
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
  /** Las fotos del pedido (lo que había que arreglar) y su pie. */
  imagenes?: string[];
  pies?: Record<string, string>;
  /** Las dos partes autorizaron publicar las fotos al contratar (cláusula 6.7). */
  conConsentimiento?: boolean;
}) {
  const [{ id: jobId }] = await consulta<{ id: string }>(
    `INSERT INTO jobs (id, title, summary, description, price, category, location, start_date, end_date, client_id, status, doer_id, selected_workers, max_workers, publication_paid, images, image_captions, created_at, updated_at)
     VALUES (gen_random_uuid(), $1, 'Resumen de prueba', 'Descripción de un trabajo de prueba.', 20000, 'Reparaciones', 'Corrientes', now() - interval '40 days', now() - interval '30 days', $2, $3, $4, ARRAY[$4::uuid], 1, true, $5::text[], $6::jsonb, now() - interval '41 days', now()) RETURNING id`,
    [a.titulo, a.clienteId, a.estadoDelTrabajo, a.trabajadorId, a.imagenes ?? [], JSON.stringify(a.pies ?? {})],
  );
  const [{ id: contratoId }] = await consulta<{ id: string }>(
    `INSERT INTO contracts (id, job_id, client_id, doer_id, type, price, total_price, start_date, end_date, status, payment_status, escrow_status, terms_accepted, terms_accepted_by_client, terms_accepted_by_doer, client_confirmed, doer_confirmed, client_confirmed_at, photo_consent_at, created_at, updated_at)
     VALUES (gen_random_uuid(), $1, $2, $3, 'trabajo', 20000, 20000, now() - interval '40 days', now() - interval '30 days', $4, $5, $6, true, true, true, $7, $8, now() - interval '30 days', $10::timestamptz, now() - interval '41 days', $9::timestamptz) RETURNING id`,
    [jobId, a.clienteId, a.trabajadorId, a.estadoDelContrato, a.pagoPendienteDeTransferir ? 'pending_payout' : 'held', a.pagoPendienteDeTransferir ? 'released' : 'held_escrow', a.clienteConfirmo, a.trabajadorConfirmo, a.antiguo ? '2020-01-01' : new Date().toISOString(), a.conConsentimiento ? new Date().toISOString() : null],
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

test('Etiquetado es público: quien visita el perfil ve la pestaña con la publicación y el trabajo; quien apagó las etiquetas no aparece', async ({ page, otraPersona }, info) => {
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
  await expect(suPagina.getByText('Publicaciones en las que te etiquetaron')).toBeVisible();
  await capturar(suPagina, info.outputPath('1-etiquetado-en-mi-perfil.png'));
  await tarjeta.click();
  await expect(suPagina).toHaveURL(/\/posts\/[^/]+$/);

  // ── Quien visita su perfil SÍ ve la pestaña: es pública ──
  await page.goto(`/profile/${etiquetadaId}`);
  const pestanaDeLaVisita = page.getByRole('tab', { name: 'Etiquetado' });
  await expect(pestanaDeLaVisita).toBeVisible({ timeout: 20_000 });
  await pestanaDeLaVisita.click();
  await expect(page.getByTestId('publicacion-etiquetada')).toHaveCount(1);
  await expect(page.getByTestId('publicacion-etiquetada')).toContainText(`Así quedó ${sello}`);
  await expect(page.getByText(/Publicaciones donde aparece/)).toBeVisible();
  // El trabajo de esa publicación se puede abrir.
  await page.getByTestId('trabajos-etiquetado').getByRole('link').first().click();
  await expect(page).toHaveURL(new RegExp(`/jobs/${jobId}`));
  await capturar(page, info.outputPath('1b-etiquetado-visto-por-una-visita.png'));

  // ── Quien apagó «que me etiqueten» no aparece, y se dice sin nombrarle un género ──
  await consulta("UPDATE users SET notification_preferences = COALESCE(notification_preferences, '{}'::jsonb) || '{\"canBeTagged\": false}'::jsonb WHERE id = $1", [etiquetadaId]);
  await page.goto(`/profile/${etiquetadaId}`);
  await page.getByRole('tab', { name: 'Etiquetado' }).click();
  await expect(page.getByTestId('etiquetado-vacio')).toContainText('Todavía no hay publicaciones donde aparezca');
  await expect(page.getByTestId('publicacion-etiquetada')).toHaveCount(0);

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

test('la lista de tareas queda fija al contratar: antes se agrega, después se dice por qué no', async ({ page, otraPersona }, info) => {
  test.setTimeout(240_000);
  const duena = Persona.nueva(page, 'listafija');
  await duena.darseDeAlta();
  const trabajadora = Persona.nueva(await otraPersona(), 'listaobrera');
  await trabajadora.darseDeAlta();
  const [duenaId, trabajadoraId] = [await idDe(duena.correo), await idDe(trabajadora.correo)];
  const jobId = await trabajoAbierto({ titulo: `[PRUEBA] Lista fija ${Date.now().toString(36)}`, clienteId: duenaId });

  // ── Antes del contrato: se puede agregar ──
  await page.goto(`/jobs/${jobId}`);
  const agregar = page.getByRole('button', { name: /Agregar tarea/ });
  await expect(agregar).toBeVisible({ timeout: 20_000 });
  await agregar.click();
  await page.getByPlaceholder('Título de la tarea').fill('Pintar el living');
  await page.getByRole('button', { name: /^Agregar$/ }).click();
  await expect(page.getByText('Pintar el living')).toBeVisible({ timeout: 20_000 });
  await capturar(page, info.outputPath('8-lista-de-tareas-antes-del-contrato.png'));

  // ── Se contrata ──
  await contratarAMano({ jobId, clienteId: duenaId, trabajadorId: trabajadoraId });
  await page.reload();
  await expect(page.getByText('Pintar el living')).toBeVisible({ timeout: 20_000 });
  const cerrada = page.getByTestId('lista-de-tareas-cerrada');
  await expect(cerrada).toBeVisible({ timeout: 20_000 });
  await expect(cerrada).toContainText('ya no admite tareas nuevas');
  await expect(cerrada).toContainText('lo que no estaba antes del contrato no se puede agregar después');
  await expect(page.getByRole('button', { name: /Agregar tarea/ })).toHaveCount(0);
  await capturar(page, info.outputPath('9-lista-de-tareas-fija.png'));

  // Que la pantalla no lo ofrezca no es un control: el servidor tampoco lo deja.
  const r = await page.request.post(`/api/jobs/${jobId}/tasks`, { data: { title: 'Pintar también el techo' } });
  expect(r.status()).toBe(409);
  expect((await r.json()).code).toBe('LISTA_DE_TAREAS_CERRADA');
  const [{ n }] = await consulta<{ n: string }>('SELECT count(*)::text AS n FROM job_tasks WHERE job_id = $1', [jobId]);
  expect(n).toBe('1');
});

test('el trabajo compartido se abre desde la publicación, y las fotos del pedido se ven aparte de las del trabajo terminado', async ({ page, otraPersona }, info) => {
  test.setTimeout(300_000);
  const trabaja = Persona.nueva(page, 'muestra');
  await trabaja.darseDeAlta();
  const cliente = Persona.nueva(await otraPersona(), 'pidio');
  await cliente.darseDeAlta();
  const visita = Persona.nueva(await otraPersona(), 'mira');
  await visita.darseDeAlta();
  const [trabajadorId, clienteId] = [await idDe(trabaja.correo), await idDe(cliente.correo)];
  const sello = Date.now().toString(36);
  const FOTO_1 = '/uploads/job-images/pedido-uno.png';
  const FOTO_2 = '/uploads/job-images/pedido-dos.png';

  const compartir = async (titulo: string, conConsentimiento: boolean) => {
    const { jobId } = await trabajoConContrato({
      titulo, clienteId, trabajadorId, estadoDelTrabajo: 'completed', estadoDelContrato: 'completed', clienteConfirmo: true, trabajadorConfirmo: true, antiguo: true,
      imagenes: [FOTO_1, FOTO_2], pies: { [FOTO_1]: 'Así estaba la canilla' }, conConsentimiento,
    });
    const r = await page.request.post('/api/posts', { data: { title: `Así quedó ${titulo}`, description: 'Quedó andando.', type: 'post', linkedJob: jobId, tags: [] } });
    expect(r.status(), await r.text()).toBeLessThan(300);
    const [{ id }] = await consulta<{ id: string }>('SELECT id FROM posts WHERE title = $1', [`Así quedó ${titulo}`]);
    // Las fotos que subió quien compartió, las del trabajo terminado.
    await consulta(`UPDATE posts SET gallery = '[{"url":"/uploads/post-media/terminado-uno.png","type":"image"},{"url":"/uploads/post-media/terminado-dos.png","type":"image"}]'::jsonb WHERE id = $1`, [id]);
    return { jobId, postId: id };
  };

  // ── Con el consentimiento de las dos partes ──
  const conFotos = await compartir(`[PRUEBA] Canilla ${sello}`, true);
  await visita.page.goto(`/posts/${conFotos.postId}`);
  await expect(visita.page.getByTestId('titulo-fotos-del-trabajo-terminado')).toBeVisible({ timeout: 20_000 });
  const pedido = visita.page.getByTestId('fotos-del-pedido');
  await expect(pedido).toBeVisible();
  await expect(pedido).toContainText('Fotos del pedido');
  await expect(pedido).toContainText('lo que había que arreglar');
  await expect(pedido.getByRole('img')).toHaveCount(2);
  await expect(pedido).toContainText('Así estaba la canilla');
  const enlace = visita.page.getByTestId('ver-el-trabajo-realizado');
  await expect(enlace).toContainText(`[PRUEBA] Canilla ${sello}`);
  await expect(enlace).toContainText('Trabajo realizado');
  await capturar(visita.page, info.outputPath('10-publicacion-con-el-trabajo-y-sus-fotos.png'));
  await enlace.click();
  await expect(visita.page).toHaveURL(new RegExp(`/jobs/${conFotos.jobId}`));
  await expect(visita.page.getByRole('heading', { name: new RegExp(`\\[PRUEBA\\] Canilla ${sello}`) }).first()).toBeVisible({ timeout: 20_000 });
  await capturar(visita.page, info.outputPath('11-el-trabajo-realizado-visto-desde-la-publicacion.png'));

  // En el perfil de quien trabajó, el trabajo compartido va en Trabajos → Trabajados y NO en «Publicaciones» (pedido del dueño, 2026-12-08: «en
  // publicaciones muestra el trabajo realizado cuando esto debe estar en etiquetados y en trabajos > trabajado»).
  const publicacionesDelPerfil = visita.page.waitForResponse((r) => r.url().includes('/api/posts?') && r.url().includes('sinTrabajos=1'));
  await visita.page.goto(`/profile/${trabajadorId}`);
  const cuerpo = await (await publicacionesDelPerfil).json();
  expect((cuerpo.posts as Array<{ id: string }>).map((p) => p.id)).not.toContain(conFotos.postId);
  const enTrabajados = visita.page.getByTestId('trabajo-realizado').filter({ hasText: `[PRUEBA] Canilla ${sello}` });
  await expect(enTrabajados).toBeVisible({ timeout: 20_000 });
  await capturar(visita.page, info.outputPath('12-el-trabajo-compartido-en-trabajados.png'));
  await visita.page.getByRole('tab', { name: 'Publicaciones' }).click();
  await expect(visita.page.getByTestId('publicacion-del-perfil').filter({ hasText: `[PRUEBA] Canilla ${sello}` })).toHaveCount(0);
  await visita.page.getByRole('tab', { name: 'Trabajos' }).click();
  await enTrabajados.click();
  await expect(visita.page).toHaveURL(new RegExp(`/posts/${conFotos.postId}`));

  // ── Contrato anterior a la cláusula 6.7 (sin la marca de consentimiento): las fotos del pedido salen igual, porque aceptar el contrato es aceptar que se publiquen ──
  const anterior = await compartir(`[PRUEBA] Grifo ${sello}`, false);
  await visita.page.goto(`/posts/${anterior.postId}`);
  await expect(visita.page.getByTestId('ver-el-trabajo-realizado')).toBeVisible({ timeout: 20_000 });
  await expect(visita.page.getByTestId('fotos-del-pedido').getByRole('img')).toHaveCount(2);
  await expect(visita.page.getByTestId('titulo-fotos-del-trabajo-terminado')).toBeVisible();

  // ── Quien CONTRATÓ y compartió el trabajo lo sigue viendo en SUS «Publicaciones» (pedido del dueño, 2026-12-10): no es un trabajo suyo en «Trabajados» ──
  const delCliente = await trabajoConContrato({
    titulo: `[PRUEBA] Pared ${sello}`, clienteId, trabajadorId, estadoDelTrabajo: 'completed', estadoDelContrato: 'completed', clienteConfirmo: true, trabajadorConfirmo: true, antiguo: true,
    imagenes: [FOTO_1], pies: {}, conConsentimiento: true,
  });
  const compartida = await cliente.page.request.post('/api/posts', { data: { title: `Así quedó [PRUEBA] Pared ${sello}`, description: 'Quedó bien.', type: 'post', linkedJob: delCliente.jobId, tags: [] } });
  expect(compartida.status(), await compartida.text()).toBeLessThan(300);
  const publicacionesDelCliente = visita.page.waitForResponse((r) => r.url().includes('/api/posts?') && r.url().includes('sinTrabajos=1') && r.url().includes(clienteId));
  await visita.page.goto(`/profile/${clienteId}`);
  const cuerpoDelCliente = await (await publicacionesDelCliente).json();
  expect((cuerpoDelCliente.posts as Array<{ title: string }>).map((p) => p.title)).toContain(`Así quedó [PRUEBA] Pared ${sello}`);
  await visita.page.getByRole('tab', { name: 'Publicaciones' }).click();
  const suPublicacion = visita.page.getByTestId('publicacion-del-perfil').filter({ hasText: `[PRUEBA] Pared ${sello}` });
  await expect(suPublicacion).toBeVisible({ timeout: 20_000 });
  await capturar(visita.page, info.outputPath('13-lo-que-contrate-en-mis-publicaciones.png'));
});

test('el horario disponible se ve en el perfil solo si es público', async ({ page, otraPersona }, info) => {
  test.setTimeout(240_000);
  const persona = Persona.nueva(page, 'horario');
  await persona.darseDeAlta();
  const visita = Persona.nueva(await otraPersona(), 'curiosa');
  await visita.darseDeAlta();
  const id = await idDe(persona.correo);
  const horario = { timezone: 'America/Argentina/Buenos_Aires', slots: [{ day: 1, start: '09:00', end: '13:00' }, { day: 1, start: '15:00', end: '18:00' }, { day: 6, start: '09:00', end: '11:00' }], exceptions: [{ date: '2026-12-24', available: false, reason: 'Motivo privado de la excepción' }] };

  // Privado: no se ve.
  await consulta('UPDATE users SET availability_schedule = $2::jsonb, is_availability_public = false WHERE id = $1', [id, JSON.stringify(horario)]);
  await visita.page.goto(`/profile/${id}`);
  await expect(visita.page.getByRole('tab', { name: 'Publicaciones' })).toBeVisible({ timeout: 20_000 });
  await expect(visita.page.getByTestId('horario-disponible')).toHaveCount(0);

  // Público: se ve, de lunes a domingo, con la zona horaria dicha y sin los motivos privados.
  await consulta('UPDATE users SET is_availability_public = true WHERE id = $1', [id]);
  await visita.page.reload();
  const bloque = visita.page.getByTestId('horario-disponible');
  await expect(bloque).toBeVisible({ timeout: 20_000 });
  await expect(bloque).toContainText('hora de Argentina');
  // Desplegable (pedido del dueño, 2026-12-08): nace cerrado con cuántos días tiene.
  const abrir = bloque.getByTestId('abrir-horario');
  await expect(abrir).toHaveAttribute('aria-expanded', 'false');
  await expect(abrir).toContainText('2 días');
  await expect(bloque.getByTestId('horario-lunes')).toHaveCount(0);
  await abrir.click();
  await expect(abrir).toHaveAttribute('aria-expanded', 'true');
  await expect(bloque.getByTestId('horario-lunes')).toContainText('09:00 a 13:00 · 15:00 a 18:00');
  // «¿Necesitás otro horario?» aparece al pasar el mouse por el horario.
  const aviso = bloque.getByTestId('aviso-otro-horario');
  await visita.page.mouse.move(0, 0);
  await expect.poll(() => aviso.evaluate((el) => getComputedStyle(el).opacity)).toBe('0');
  // Pasar el mouse y mirar van juntos y se reintentan juntos: si el perfil termina de cargar algo y corre el bloque, el mouse queda afuera
  // (le pasa igual a una persona) y hay que volver a pasarlo. Mirar una sola vez después de un único hover dependía de que nada se moviera.
  const tramos = bloque.getByTestId('tramos-del-horario');
  await expect(async () => {
    await tramos.hover();
    expect(await aviso.evaluate((el) => getComputedStyle(el).opacity)).toBe('1');
  }).toPass({ timeout: 15_000 });
  await expect(aviso).toContainText('¿Necesitás otro horario?');
  // Con el teclado también aparece: al enfocar el horario.
  await visita.page.mouse.move(0, 0);
  await tramos.focus();
  await expect.poll(() => aviso.evaluate((el) => getComputedStyle(el).opacity)).toBe('1');
  await expect(bloque.getByTestId('horario-sábado')).toContainText('09:00 a 11:00');
  await expect(bloque.getByTestId('horario-martes')).toHaveCount(0);
  await expect(bloque).not.toContainText('Motivo privado');
  await capturar(visita.page, info.outputPath('13-horario-disponible-en-el-perfil.png'));
  await visita.page.setViewportSize({ width: 390, height: 844 });
  await visita.page.evaluate(() => document.documentElement.classList.add('dark'));
  await capturar(visita.page, info.outputPath('14-horario-celular-oscuro.png'));
});

test('promoción de perfil: se mide qué pasa después del clic, y lo ven quien pagó y el equipo', async ({ page, otraPersona }, info) => {
  test.setTimeout(420_000);
  const promocionada = Persona.nueva(page, 'mide');
  await promocionada.darseDeAlta();
  const id = await idDe(promocionada.correo);
  await consulta("UPDATE users SET profession = 'Plomero matriculado', work_categories = ARRAY['plomeria'], work_any_category = false WHERE id = $1", [id]);
  // Un día de promoción pagado y al aire (el pago por Mercado Pago ya lo cubren otros recorridos).
  await consulta(
    `INSERT INTO advertisements (id, advertiser_id, ad_type, title, description, status, payment_status, is_approved, price_per_day, total_price, start_date, end_date, impressions, clicks, created_at, updated_at)
     VALUES (gen_random_uuid(), $1, 'profile', 'Promoción de perfil', 'Promoción de perfil', 'active', 'paid', true, 1000, 1000, now() - interval '1 hour', now() + interval '12 hours', 0, 0, now(), now())`,
    [id],
  );
  const visitante = Persona.nueva(await otraPersona(), 'clic');
  await visitante.darseDeAlta();
  const v = visitante.page;

  const tocarLaTarjeta = async () => {
    await v.goto('/');
    const tarjeta = v.getByTestId('perfiles-destacados').getByRole('link').filter({ hasText: promocionada.datos.nombre }).first();
    await expect(tarjeta).toBeVisible({ timeout: 30_000 });
    await tarjeta.click();
    await expect(v).toHaveURL(/\/profile\//);
    await expect(v.getByRole('tab', { name: 'Publicaciones' })).toBeVisible({ timeout: 20_000 });
  };
  const alInformarLaVisita = () => v.waitForResponse((r) => r.url().includes('/api/profile-promotion/visita') && r.request().method() === 'POST', { timeout: 20_000 });
  const contadores = async () => (await consulta<Record<string, string>>('SELECT clicks::text, visits::text, bounces::text, visit_seconds::text, contacts::text FROM advertisements WHERE advertiser_id = $1', [id]))[0];

  // ── 1. Entra y se va enseguida: rebote ──
  await tocarLaTarjeta();
  let informada = alInformarLaVisita();
  await v.goBack();
  expect((await informada).status()).toBe(200);
  // ── 2. Entra y escribe: mensaje (no es rebote aunque se vaya rápido) ──
  await tocarLaTarjeta();
  informada = alInformarLaVisita();
  await v.getByRole('button', { name: 'Chat' }).click();
  expect((await informada).status()).toBe(200);
  await expect(v).toHaveURL(/\/messages\//);
  // ── 3. Entra y se queda más de 10 segundos ──
  await tocarLaTarjeta();
  await v.waitForTimeout(11_500);
  informada = alInformarLaVisita();
  await v.goBack();
  expect((await informada).status()).toBe(200);

  await expect.poll(async () => (await contadores()).visits, { timeout: 15_000 }).toBe('3');
  const c = await contadores();
  expect([c.clicks, c.visits, c.bounces, c.contacts]).toEqual(['3', '3', '1', '1']);
  expect(Number(c.visit_seconds)).toBeGreaterThanOrEqual(11);

  // ── Mirar o tocar la propia tarjeta no suma (ni clics, ni visitas, ni vistas; decisión del dueño, 2026-12-03) ──
  await page.goto('/');
  const mia = page.getByTestId('mi-promocion-en-el-muro');
  await expect(mia).toBeVisible({ timeout: 30_000 });
  await mia.getByTestId('mi-tarjeta-lleva-al-perfil').click();
  await expect(page).toHaveURL(/\/profile\//);
  await page.waitForTimeout(1500);
  await page.goBack();
  expect((await contadores()).clicks).toBe('3');
  expect((await contadores()).visits).toBe('3');

  // ── Quien pagó ve cómo le va ──
  await page.goto('/settings?tab=promotion');
  const resumen = page.getByTestId('rendimiento-de-mis-promociones');
  await expect(resumen).toBeVisible({ timeout: 30_000 });
  await expect(resumen.getByTestId('dato-visitas')).toContainText('3');
  await expect(resumen.getByTestId('dato-contactos')).toContainText('1');
  await expect(resumen.getByTestId('dato-rebote')).toContainText('33,3%');
  await expect(resumen.getByTestId('lectura-de-mis-promociones')).toContainText('pocas vistas todavía');
  await expect(page.getByTestId('detalle-del-dia').first()).toContainText('3 visitas');
  await capturar(page, info.outputPath('15-como-te-va-la-promocion.png'));

  // ── El equipo ve el total, por día y por persona, y qué dicen los números ──
  const delEquipo = await otraPersona();
  await administradorEn(delEquipo, 'owner');
  await delEquipo.goto('/admin/publicidad');
  await delEquipo.getByRole('tab', { name: /Promociones de perfil/ }).click();
  const panel = delEquipo.getByTestId('rendimiento-de-promociones');
  await expect(panel).toBeVisible({ timeout: 30_000 });
  await expect(panel.getByTestId('total-visitas')).toBeVisible();
  const fila = panel.getByTestId('rendimiento-por-persona').getByTestId('fila-de-rendimiento').filter({ hasText: promocionada.datos.nombre });
  await expect(fila).toHaveCount(1, { timeout: 20_000 });
  await expect(panel.getByTestId('rendimiento-por-dia').getByTestId('fila-de-rendimiento').first()).toBeVisible();
  await capturar(delEquipo, info.outputPath('16-rendimiento-para-el-equipo.png'));
});
