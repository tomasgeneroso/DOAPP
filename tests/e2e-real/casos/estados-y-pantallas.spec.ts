import type { Page } from '@playwright/test';
import { test, expect } from '../ayudas/base';
import { consulta } from '../ayudas/base-de-datos';
import { administradorEn } from '../ayudas/flujos';
import { Persona } from '../ayudas/personas';
import { TARJETA_REAL, pagarConTarjeta } from '../ayudas/mercado-pago';

/**
 * Pedidos del dueño del 2026-11-30, en un navegador real y con las dos partes: postularse deja la postulación pendiente y al elegir queda el contrato; un trabajo
 * sin contrato se dice tal cual; el panel no cuenta intentos que nunca se pagaron; los estados de pago van siempre en etiquetas; la ficha dice cuándo y cómo se
 * eligió; el dueño reinicia la clave de panel de otra persona; y quien promociona su perfil ve la tarjeta antes de pagar, la pantalla correcta al volver y su
 * tarjeta en el muro.
 */
const capturar = async (page: Page, ruta: string) => {
  await page.waitForTimeout(700); // que terminen las transiciones
  await page.screenshot({ path: ruta, fullPage: true });
};
const idDe = async (correo: string) => (await consulta<{ id: string }>('SELECT id FROM users WHERE lower(email) = lower($1)', [correo]))[0].id;

/** Un trabajo publicado y pagado que empieza dentro de `horas` (negativas: ya empezó) y dura 15 minutos. */
async function trabajoPublicado(clienteId: string, titulo: string, horas: number, extra: { estado?: string; doerId?: string | null } = {}): Promise<string> {
  const [{ id }] = await consulta<{ id: string }>(
    `INSERT INTO jobs (id, title, summary, description, price, category, location, start_date, end_date, client_id, status, doer_id, selected_workers, publication_paid, created_at, updated_at)
     VALUES (gen_random_uuid(), $1, 'Mudanza chica', 'Llevar muebles de un departamento a otro.', 40000, 'Mudanzas', 'Corrientes',
       now() + make_interval(mins => $3::int), now() + make_interval(mins => $3::int + 15), $2, $4, $5::uuid, ARRAY[]::uuid[], true, now(), now())
     RETURNING id`,
    [titulo, clienteId, Math.round(horas * 60), extra.estado ?? 'open', extra.doerId ?? null],
  );
  return id;
}

test('postularse en un trabajo de un lugar deja la postulación pendiente; al elegir queda el contrato', async ({ page, otraPersona }, info) => {
  const cliente = Persona.nueva(page, 'publica');
  await cliente.darseDeAlta();
  const otra = await otraPersona();
  const trabaja = Persona.nueva(otra, 'trabaja');
  await trabaja.darseDeAlta();
  const titulo = `[PRUEBA] Mudanza de un lugar ${Date.now()}`;
  const jobId = await trabajoPublicado(await idDe(cliente.correo), titulo, 48);

  // ── El botón de siempre: Postularme al trabajo → Postularme ──
  await otra.goto(`/jobs/${jobId}`);
  await otra.getByRole('button', { name: 'Postularme al trabajo' }).click();
  await expect(otra).toHaveURL(/\/jobs\/[^/]+\/apply/);
  await capturar(otra, info.outputPath('1-resumen-de-la-postulacion.png'));
  await otra.getByRole('button', { name: /Postularme/ }).first().click();
  await expect(otra).toHaveURL(/\/my-jobs\?tab=applied/, { timeout: 20_000 });

  const estado = async () =>
    (await consulta<{ propuesta: string; elegido: string | null; contratos: string }>(
      `SELECT p.status AS propuesta, j.doer_id AS elegido, (SELECT count(*) FROM contracts c WHERE c.job_id = j.id)::text AS contratos
         FROM jobs j JOIN proposals p ON p.job_id = j.id WHERE j.id = $1`,
      [jobId],
    ))[0];
  expect(await estado()).toEqual({ propuesta: 'pending', elegido: null, contratos: '0' });

  // ── Quien publicó elige: postulación, trabajo y contrato quedan juntos ──
  const [{ id: postulacion }] = await consulta<{ id: string }>('SELECT id FROM proposals WHERE job_id = $1', [jobId]);
  const aceptada = await page.request.put(`/api/proposals/${postulacion}/approve`, { data: {} });
  expect(aceptada.status(), await aceptada.text()).toBe(200);
  const despues = await estado();
  expect([despues.propuesta, despues.contratos, despues.elegido !== null]).toEqual(['approved', '1', true]);

  await otra.goto(`/jobs/${jobId}`);
  await expect(otra.getByTestId('seguimiento-del-contrato')).toBeVisible({ timeout: 20_000 });
  await expect(otra.getByTestId('falta-el-contrato')).toHaveCount(0);
  // El mismo estado se llama igual en toda la pantalla.
  await expect(otra.getByText('Por empezar', { exact: true }).first()).toBeVisible();
  await expect(otra.getByText(/^(Abierto|Pendiente|Aceptado)$/)).toHaveCount(0);
  await capturar(otra, info.outputPath('2-con-contrato.png'));

  // La página del contrato dice lo mismo, con una sola etiqueta de estado.
  const [{ id: contratoId }] = await consulta<{ id: string }>('SELECT id FROM contracts WHERE job_id = $1', [jobId]);
  await otra.goto(`/contracts/${contratoId}`);
  await expect(otra.getByText('Por empezar').first()).toBeVisible({ timeout: 20_000 });
  await expect(otra.getByText(/^(Abierto|Pendiente|Aceptado)$/)).toHaveCount(0);
  await capturar(otra, info.outputPath('2b-pagina-del-contrato.png'));
});

test('un trabajo sin contrato se dice a las dos partes, y el panel lo marca; sin intentos en «por verificar»', async ({ page, otraPersona }, info) => {
  const cliente = Persona.nueva(page, 'publica');
  await cliente.darseDeAlta();
  const otra = await otraPersona();
  const trabaja = Persona.nueva(otra, 'trabaja');
  await trabaja.darseDeAlta();
  const clienteId = await idDe(cliente.correo);
  const trabajaId = await idDe(trabaja.correo);
  const titulo = `[PRUEBA] Flete sin contrato ${Date.now()}`;
  // Como el del 27/11: en curso, la fecha de fin ya pasó, una persona anotada y su postulación aceptada, sin contrato.
  const jobId = await trabajoPublicado(clienteId, titulo, -3, { estado: 'in_progress', doerId: trabajaId });
  await consulta(
    `INSERT INTO proposals (id, job_id, freelancer_id, client_id, cover_letter, proposed_price, estimated_duration, status, created_at, updated_at)
     VALUES (gen_random_uuid(), $1, $2, $3, 'Aplicación directa de prueba', 40000, 1, 'approved', now() - interval '4 hours', now() - interval '4 hours')`,
    [jobId, trabajaId, clienteId],
  );
  // Un intento que nunca se pagó: se tocó «Pagar» y no se completó.
  await consulta(
    `INSERT INTO payments (id, payer_id, amount, amount_ars, currency, status, payment_type, payment_method, description, platform_fee, platform_fee_percentage, is_escrow, created_at, updated_at)
     VALUES (gen_random_uuid(), $1, 15000, 15000, 'ARS', 'pending', 'job_publication', 'mercadopago', $2, 0, 0, false, now() - interval '1 hour', now() - interval '1 hour')`,
    [clienteId, `Publicación: intento sin pagar ${jobId}`],
  );

  for (const [quien, pagina] of [['publica', page], ['trabaja', otra]] as const) {
    await pagina.goto(`/jobs/${jobId}`);
    await expect(pagina.getByTestId('falta-el-contrato')).toBeVisible({ timeout: 20_000 });
    await expect(pagina.getByText('Falta el contrato').first()).toBeVisible();
    // Nada que lo contradiga en la misma pantalla.
    await expect(pagina.getByText(/Trabajo finalizado|¡Trabajo finalizado!|Trabajo en progreso|Trabajo en marcha|El contrato va a aparecer|Detalles del contrato/)).toHaveCount(0);
    await expect(pagina.getByText('En progreso', { exact: true })).toHaveCount(0);
    await capturar(pagina, info.outputPath(`3-sin-contrato-visto-por-quien-${quien}.png`));
  }

  // ── El panel ──
  const delDueno = await otraPersona();
  await administradorEn(delDueno, 'owner');
  await delDueno.goto('/admin');
  await expect(delDueno.getByText('Trabajos con estados que no coinciden', { exact: false }).first()).toBeVisible({ timeout: 20_000 });
  await capturar(delDueno, info.outputPath('4-panel-lo-que-tenes-que-hacer.png'));

  await delDueno.goto('/admin/pending-payments');
  const apartados = delDueno.getByTestId('intentos-sin-pagar');
  await expect(apartados.getByRole('button', { name: /Intentos que no se pagaron/ })).toBeVisible({ timeout: 20_000 });
  await expect(delDueno.getByTestId('pago-sin-pagar')).toHaveCount(0); // plegados
  await apartados.getByRole('button', { name: /Intentos que no se pagaron/ }).click();
  const intento = delDueno.getByTestId('pago-sin-pagar').filter({ hasText: jobId });
  await expect(intento).toContainText('Publicación de un trabajo');
  await capturar(delDueno, info.outputPath('5-intentos-sin-pagar-desplegados.png'));
  await apartados.getByRole('button', { name: /Intentos que no se pagaron/ }).click();
  await expect(delDueno.getByTestId('pago-sin-pagar')).toHaveCount(0);

  // ── La ficha dice cuándo y cómo se eligió ──
  await delDueno.goto(`/admin/jobs/${jobId}/expediente`);
  await expect(delDueno.getByText('Figura en curso y no tiene ningún contrato')).toBeVisible({ timeout: 20_000 });
  await delDueno.getByRole('tab', { name: /Cronología/ }).click();
  await expect(delDueno.getByText('Postulación aceptada al enviarse (no la eligió nadie)')).toBeVisible();
  await capturar(delDueno, info.outputPath('6-ficha-con-la-eleccion.png'));
  await delDueno.getByRole('tab', { name: /Postulaciones/ }).click();
  await expect(delDueno.getByRole('cell', { name: /Aceptada al postularse/ })).toBeVisible();

  await delDueno.goto(`/admin/jobs?q=${jobId}`);
  const fila = delDueno.getByRole('row').filter({ hasText: titulo });
  await expect(fila.getByTestId('etiqueta-de-pago')).toHaveText(['Pago verificado'], { timeout: 20_000 });
  await capturar(delDueno, info.outputPath('7-publicaciones-con-etiquetas.png'));

  // ── El dueño reinicia la clave de panel de otra persona del equipo ──
  const deSoporte = await otraPersona();
  const soporte = await administradorEn(deSoporte, 'support');
  const soporteId = await idDe(soporte.correo);
  const tieneClave = async () => (await consulta('SELECT 1 FROM admin_panel_keys WHERE user_id = $1', [soporteId])).length;
  expect(await tieneClave()).toBe(1);
  await delDueno.goto('/admin/roles');
  const filaDeSoporte = delDueno.getByRole('row').filter({ hasText: soporte.correo });
  const reiniciar = filaDeSoporte.getByRole('button', { name: 'Reiniciar clave de panel' });
  await expect(reiniciar).toBeVisible({ timeout: 20_000 });
  // Entra en la pantalla sin deslizar la tabla hacia el costado (quedaba cortado y no se veía).
  await expect(reiniciar).toBeInViewport({ ratio: 1 });
  await capturar(delDueno, info.outputPath('8-roles-reiniciar-clave.png'));
  delDueno.on('dialog', (d) => void d.accept());
  await reiniciar.click();
  await expect.poll(tieneClave, { timeout: 15_000 }).toBe(0);
});

test('promocionar el perfil: la tarjeta antes de pagar, los botones al volver y la tarjeta en el muro', async ({ page }, info) => {
  const persona = Persona.nueva(page, 'promociona');
  await persona.darseDeAlta();
  // Sus rubros de especialización: la tarjeta los muestra.
  await consulta("UPDATE users SET profession = 'Plomero matriculado', work_categories = ARRAY['plomeria','electricidad'], work_any_category = false WHERE lower(email) = lower($1)", [persona.correo]);

  await page.goto('/settings?tab=promotion');
  await expect(page.getByTestId('vista-previa-de-la-tarjeta')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('vista-previa-de-la-tarjeta')).toContainText('Plomería');
  // El día de HOY en Argentina, que es el primero que se puede elegir.
  const [, mes, dia] = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()).split('-').map(Number);
  const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  await page.getByRole('button', { name: new RegExp(`^${dia} de ${MESES[mes - 1]}`, 'i') }).click();
  const resumen = page.getByTestId('resumen-de-la-promocion');
  await expect(resumen.getByTestId('vista-previa-de-la-tarjeta')).toContainText('Antes de pagar: así se va a ver en el inicio');
  await expect(page.getByTestId('vista-previa-de-la-tarjeta')).toHaveCount(1);
  await expect(resumen).toContainText('Total a pagar');
  await capturar(page, info.outputPath('9-promocion-antes-de-pagar.png'));

  await resumen.getByRole('button', { name: 'Reservar y pagar con Mercado Pago' }).click();
  await pagarConTarjeta(page, TARJETA_REAL);
  await expect(page.getByTestId('que-pagaste')).toHaveText('Promoción de perfil · 1 día', { timeout: 30_000 });
  await expect(page.getByTestId('boton-principal')).toHaveText(/Ver mi promoción en el muro/);
  await expect(page.getByTestId('boton-secundario')).toHaveText('Volver a promocionar mi perfil');
  await expect(page.getByRole('button', { name: /Ver (mis )?[Tt]rabajos/ })).toHaveCount(0);
  await capturar(page, info.outputPath('10-pago-de-promocion.png'));

  await page.getByTestId('boton-principal').click();
  const mia = page.getByTestId('mi-promocion-en-el-muro');
  await expect(mia).toBeVisible({ timeout: 20_000 });
  await expect(mia).toContainText('así la ven hoy los demás');
  await expect(mia).toContainText('Promocionado');
  await expect(mia).toContainText('Plomero matriculado');
  await expect(mia).toContainText('Plomería');
  await expect(mia).toContainText('Electricidad');
  await capturar(page, info.outputPath('11-mi-tarjeta-en-el-muro.png'));
  // La tarjeta lleva a mi perfil, y tocarla no suma clics.
  await mia.getByTestId('mi-tarjeta-lleva-al-perfil').click();
  await expect(page).toHaveURL(/\/profile\/[^/]+$/);
  await page.goBack();
  await expect(mia).toBeVisible({ timeout: 20_000 });
  // Mirarla no suma vistas.
  const [{ vistas }] = await consulta<{ vistas: string }>(`SELECT COALESCE(sum(a.impressions), 0)::text AS vistas FROM advertisements a JOIN users u ON u.id = a.advertiser_id WHERE lower(u.email) = lower($1)`, [persona.correo]);
  expect(vistas).toBe('0');

  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => document.documentElement.classList.add('dark'));
  await capturar(page, info.outputPath('12-mi-tarjeta-celular-oscuro.png'));
});
