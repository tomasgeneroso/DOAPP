import type { Page } from '@playwright/test';
import { test, expect } from '../ayudas/base';
import { consulta } from '../ayudas/base-de-datos';
import { administradorEn } from '../ayudas/flujos';
import { Persona } from '../ayudas/personas';

/**
 * Las pantallas de los botones que faltaban (2026-11-29), usadas con los ojos y las manos en un navegador real: mensajes de contacto, topes diarios, lista negra,
 * publicidad y promotores, reseñas, cerrar todas las sesiones y «Crear disputa» desde el panel (que nunca había andado) hasta cerrarla «sin medidas».
 */
const idDe = async (correo: string) => (await consulta<{ id: string }>('SELECT id FROM users WHERE lower(email) = lower($1)', [correo]))[0].id;
const confirmar = (page: Page, boton: string | RegExp) => page.getByRole('dialog').getByRole('button', { name: boton }).click();
const capturar = async (page: Page, ruta: string) => {
  await page.waitForTimeout(700); // que terminen las transiciones
  await page.screenshot({ path: ruta, fullPage: true });
};

/** Un trabajo publicado y pagado, con su trabajador elegido (por las rutas de verdad). Devuelve el contrato. */
async function contratoEnMarcha(cliente: Page, trabajador: Page, clienteId: string, titulo: string): Promise<{ jobId: string; contratoId: string }> {
  const [{ id: jobId }] = await consulta<{ id: string }>(
    `INSERT INTO jobs (id, title, summary, description, price, category, location, start_date, end_date, client_id, status, selected_workers, publication_paid, created_at, updated_at)
     VALUES (gen_random_uuid(), $1, 'Pintar una habitación', 'Pintar las paredes de una habitación mediana.', 40000, 'Pintura', 'Corrientes', now() + interval '3 days', now() + interval '4 days', $2, 'open', ARRAY[]::uuid[], true, now(), now())
     RETURNING id`,
    [titulo, clienteId],
  );
  const [{ id: pagoId }] = await consulta<{ id: string }>(
    `INSERT INTO payments (id, payer_id, job_id, amount, currency, status, payment_type, payment_method, approved_at, created_at, updated_at)
     VALUES (gen_random_uuid(), $1, $2, 44000, 'ARS', 'completed', 'job_publication', 'bank_transfer', now(), now(), now()) RETURNING id`,
    [clienteId, jobId],
  );
  await consulta('UPDATE jobs SET publication_payment_id = $1 WHERE id = $2', [pagoId, jobId]);
  const postulacion = await trabajador.request.post('/api/proposals', { data: { job: jobId, coverLetter: 'Me interesa pintar', proposedPrice: 40000, estimatedDuration: 1 } });
  expect(postulacion.status(), await postulacion.text()).toBe(201);
  const [{ id: propuesta }] = await consulta<{ id: string }>('SELECT id FROM proposals WHERE job_id = $1', [jobId]);
  const aceptada = await cliente.request.put(`/api/proposals/${propuesta}/approve`, { data: {} });
  expect(aceptada.ok(), await aceptada.text()).toBeTruthy();
  const [{ id: contratoId }] = await consulta<{ id: string }>('SELECT id FROM contracts WHERE job_id = $1', [jobId]);
  return { jobId, contratoId };
}

test('el panel: mensajes de contacto, topes diarios, lista negra, publicidad y promotores', async ({ page, otraPersona }, info) => {
  await administradorEn(page, 'owner');
  const otra = await otraPersona();
  const visita = Persona.nueva(otra, 'visita');
  await visita.darseDeAlta();
  const sello = Date.now();

  // ── Mensajes de contacto ──
  const texto = `Consulta de prueba ${sello}: quiero saber cómo publicar un trabajo.`;
  expect((await otra.request.post('/api/contact', { data: { name: 'Visita Prueba', email: visita.correo, subject: 'support', message: texto } })).status()).toBe(201);
  await page.goto('/admin/mensajes-de-contacto');
  const mensaje = page.getByTestId('mensaje-de-contacto').filter({ hasText: String(sello) });
  await mensaje.getByRole('button').first().click();
  await mensaje.getByRole('textbox').fill('Hola. Desde «Publicar» completás los datos y pagás.');
  await mensaje.getByRole('button', { name: 'Enviar respuesta' }).click();
  await expect(page.getByTestId('mensaje-de-contacto').filter({ hasText: String(sello) })).toHaveCount(0);
  await page.getByRole('tab', { name: 'Respondidos' }).click();
  await expect(page.getByTestId('mensaje-de-contacto').filter({ hasText: String(sello) })).toBeVisible();
  await capturar(page, info.outputPath('1-mensajes-de-contacto.png'));

  // ── Topes diarios ──
  await page.goto('/admin/platform');
  const topes = page.getByTestId('topes-diarios');
  // Un monto distinto en cada corrida: la base del navegador guarda el de la corrida anterior, y con el mismo monto no hay cambios y
  // «Guardar topes» queda apagado (la prueba fallaba al correrla dos veces seguidas).
  const tope = 2_000_000 + (Date.now() % 1000) * 1000;
  await topes.getByLabel('Tope diario de Administración').fill(String(tope));
  await topes.getByRole('button', { name: 'Guardar topes' }).click();
  await expect(page.getByRole('dialog')).toContainText('Administración: de $');
  await confirmar(page, 'Guardar');
  await expect.poll(async () => (await consulta<{ value: { admin: number } }>(`SELECT value FROM app_settings WHERE key = 'payment.daily_caps'`))[0]?.value?.admin).toBe(tope);
  await topes.scrollIntoViewIfNeeded();
  await capturar(page, info.outputPath('2-topes-diarios.png'));

  // ── Lista negra ──
  await page.goto('/admin/lista-negra');
  await page.getByLabel('Buscar la cuenta (nombre o correo)').fill(visita.correo);
  await page.getByRole('button', { name: new RegExp(visita.correo) }).click();
  await page.getByLabel('Motivo (10 caracteres o más)').fill('Pidió que le pagaran por fuera de la plataforma');
  await page.getByRole('button', { name: 'Agregar a la lista y suspender' }).click();
  await confirmar(page, 'Sí, suspender');
  const entrada = page.getByTestId('entrada-de-la-lista').filter({ hasText: 'Pidió que le pagaran por fuera' }).first();
  await expect(entrada).toBeVisible();
  const visitaId = await idDe(visita.correo);
  const suspendida = async () => (await consulta<{ is_banned: boolean }>('SELECT is_banned FROM users WHERE id = $1', [visitaId]))[0].is_banned;
  expect(await suspendida()).toBe(true);
  await capturar(page, info.outputPath('3-lista-negra.png'));
  await entrada.getByRole('button', { name: 'Quitar de la lista' }).click();
  await confirmar(page, 'Quitar y habilitar');
  await expect.poll(suspendida).toBe(false);

  // ── Publicidad y promotores ──
  const tituloDelAviso = `Ferretería ${sello}`;
  const aviso = await otra.request.post('/api/advertisements', { data: { title: tituloDelAviso, description: 'Todo para tu obra, envíos en el día', imageUrl: 'https://example.com/a.png', targetUrl: 'https://example.com', adType: 'model3', startDate: new Date(sello + 86_400_000).toISOString(), endDate: new Date(sello + 8 * 86_400_000).toISOString() } });
  expect(aviso.status(), await aviso.text()).toBeLessThan(300);
  await page.goto('/admin/publicidad');
  const tarjeta = page.getByTestId('aviso-publicitario').filter({ hasText: tituloDelAviso });
  await expect(tarjeta).toContainText('Sin pagar');
  await expect(tarjeta.getByTestId('estado-del-aviso')).toHaveText('En revisión');
  await expect(tarjeta.getByRole('button', { name: 'Aprobar' })).toBeEnabled();
  await tarjeta.getByRole('button', { name: 'Rechazar' }).click();
  await tarjeta.getByLabel('Motivo del rechazo').fill('La imagen no se ve');
  await tarjeta.getByRole('button', { name: 'Confirmar rechazo' }).click();
  await expect(tarjeta).toContainText('Motivo del rechazo: La imagen no se ve');
  await capturar(page, info.outputPath('4-publicidad.png'));

  await page.getByRole('tab', { name: 'Promotores' }).click();
  await page.getByRole('button', { name: 'Dar de alta un promotor' }).click();
  await page.getByLabel('Aviso', { exact: true }).selectOption({ label: tituloDelAviso });
  await page.getByLabel('Empresa', { exact: true }).fill(`Empresa ${sello}`);
  await page.getByLabel('Nombre del contacto').fill('Ana Prueba');
  await page.getByLabel('Correo del contacto').fill('ana@example.com');
  await page.getByLabel('Desde').fill('2027-01-01');
  await page.getByLabel('Hasta').fill('2027-02-01');
  await page.getByLabel('Precio del plan').fill('1000');
  await page.getByRole('button', { name: 'Guardar' }).click();
  const promotor = page.getByTestId('promotor').filter({ hasText: `Empresa ${sello}` });
  await expect(promotor).toContainText('pagó $0');
  await promotor.getByLabel(`Monto pagado por Empresa ${sello}`).fill('500');
  await promotor.getByRole('button', { name: 'Registrar pago' }).click();
  await confirmar(page, 'Registrar');
  await expect(promotor).toContainText('pagó $500');
  await capturar(page, info.outputPath('5-promotores.png'));
});

test('reseñas: la persona reseñada responde y denuncia desde el celular, y el equipo la oculta y la restaura', async ({ page, otraPersona }, info) => {
  const cliente = await administradorEn(page, 'admin');
  const otra = await otraPersona();
  const trabaja = Persona.nueva(otra, 'pintora');
  await trabaja.darseDeAlta();
  const { contratoId } = await contratoEnMarcha(page, otra, await idDe(cliente.correo), `[PRUEBA] Reseña ${Date.now()}`);
  const trabajaId = await idDe(trabaja.correo);
  const comentario = `Quedó muy prolijo ${Date.now()}`;
  await consulta(
    `INSERT INTO reviews (id, contract_id, reviewer_id, reviewed_id, rating, comment, reviewed_role, is_visible, is_flagged, created_at, updated_at)
     VALUES (gen_random_uuid(), $1, $2, $3, 4, $4, 'doer', true, false, now(), now())`,
    [contratoId, await idDe(cliente.correo), trabajaId, comentario],
  );
  await consulta('UPDATE users SET reviews_count = 1, rating = 4 WHERE id = $1', [trabajaId]);
  const abrirResenas = () => otra.getByRole('button', { name: /^Ver (\d+ )?reseñas$/ }).first().click();

  await otra.setViewportSize({ width: 390, height: 844 });
  await otra.goto(`/profile/${trabajaId}`);
  await abrirResenas();
  await expect(otra.getByText(comentario)).toBeVisible();
  await otra.getByTestId('responder-resena').click();
  await otra.getByRole('textbox').last().fill('Gracias, fue un gusto.');
  await otra.getByTestId('enviar-sobre-la-resena').click();
  await expect(otra.getByText('Tu respuesta quedó publicada.')).toBeVisible();
  await expect(otra.locator('p').filter({ hasText: /^Gracias, fue un gusto\.$/ })).toBeVisible();
  await otra.getByTestId('denunciar-resena').click();
  await otra.getByRole('textbox').last().fill('El comentario habla de otra persona');
  await otra.getByTestId('enviar-sobre-la-resena').click();
  await expect(otra.getByText('El equipo la va a revisar.')).toBeVisible();
  await capturar(otra, info.outputPath('6-perfil-en-el-celular.png'));

  // El equipo (otra cuenta, con la clave de panel).
  const tercera = await otraPersona();
  await administradorEn(tercera, 'support');
  await tercera.goto('/admin/resenas');
  const tarjeta = tercera.getByTestId('resena-por-revisar').filter({ hasText: comentario });
  await expect(tarjeta).toContainText('El comentario habla de otra persona');
  await capturar(tercera, info.outputPath('7-resenas-denunciadas.png'));
  await tarjeta.getByRole('button', { name: 'Ocultar', exact: true }).click();
  await tarjeta.getByRole('textbox').fill('No corresponde a este trabajo');
  await tarjeta.getByRole('button', { name: 'Confirmar y ocultar' }).click();
  await expect(tercera.getByTestId('resena-por-revisar').filter({ hasText: comentario })).toHaveCount(0);
  await otra.reload();
  await expect(otra.getByText(comentario)).toHaveCount(0);
  await expect(otra.getByRole('button', { name: /^Ver reseñas$/ })).toHaveCount(0);
  await tercera.getByRole('tab', { name: /Ocultas/ }).click();
  await tercera.getByTestId('resena-por-revisar').filter({ hasText: comentario }).getByRole('button', { name: 'Volver a publicarla' }).click();
  await otra.reload();
  await abrirResenas();
  await expect(otra.getByText(comentario)).toBeVisible();
});

test('«cerrar sesión en todos los dispositivos» saca también al otro navegador', async ({ page, otraPersona }, info) => {
  const persona = Persona.nueva(page, 'dos');
  await persona.darseDeAlta();
  const otroEquipo = await otraPersona();
  await new Persona(otroEquipo, persona.datos).entrar();
  expect((await otroEquipo.request.get('/api/auth/me')).status()).toBe(200);
  await new Promise((r) => setTimeout(r, 1500)); // los tokens se comparan por segundo

  await page.goto('/settings?tab=security');
  await capturar(page, info.outputPath('8-seguridad.png'));
  await page.getByTestId('cerrar-todas-las-sesiones').click();
  await confirmar(page, 'Cerrar todas');
  await page.waitForURL(/\/login/);
  expect((await otroEquipo.request.get('/api/auth/me')).status()).toBe(401);
});

test('«Crear disputa» desde el panel, y cerrarla «sin medidas» devuelve el contrato a como estaba', async ({ page, otraPersona }, info) => {
  const dueno = await administradorEn(page, 'owner');
  const paginaCliente = await otraPersona();
  const cliente = Persona.nueva(paginaCliente, 'clienta');
  await cliente.darseDeAlta();
  const paginaTrabaja = await otraPersona();
  const trabaja = Persona.nueva(paginaTrabaja, 'albanil');
  await trabaja.darseDeAlta();
  const titulo = `[PRUEBA] Disputa ${Date.now()}`;
  const { contratoId } = await contratoEnMarcha(paginaCliente, paginaTrabaja, await idDe(cliente.correo), titulo);
  const estado = async () => (await consulta<{ status: string }>('SELECT status FROM contracts WHERE id = $1', [contratoId]))[0].status;
  const antes = await estado();
  expect(dueno.correo).toBeTruthy();

  page.on('dialog', (d) => void d.accept());
  await page.goto('/admin/disputes/create');
  await page.locator('form input[type=text]').first().fill(cliente.correo);
  await page.getByRole('button', { name: new RegExp(cliente.correo) }).click();
  await page.locator('form button').filter({ hasText: titulo }).click();
  await page.locator('form input[type=text]').first().fill('El trabajo quedó a medias');
  await page.locator('form select').selectOption('incomplete_work');
  await page.locator('form textarea').fill('Lo contó la persona cliente por teléfono.');
  await capturar(page, info.outputPath('9-crear-disputa.png'));
  await page.locator('form button[type=submit]').click();
  await page.waitForURL(/\/admin\/disputes$/);
  expect(await estado()).toBe('disputed');

  const [{ id: disputaId }] = await consulta<{ id: string }>('SELECT id FROM disputes WHERE contract_id = $1', [contratoId]);
  await page.goto(`/admin/disputes/${disputaId}`);
  await page.getByRole('button', { name: /Resolver/ }).first().click();
  const resolucion = page.locator('form').filter({ has: page.locator('option[value=no_action]') });
  await resolucion.locator('select').selectOption('no_action');
  await resolucion.locator('textarea').fill('Se revisó con las dos partes y no corresponde tomar medidas.');
  await resolucion.locator('button[type=submit]').click();
  await expect.poll(estado, { timeout: 20_000 }).toBe(antes);
  await capturar(page, info.outputPath('10-disputa-sin-medidas.png'));
});
