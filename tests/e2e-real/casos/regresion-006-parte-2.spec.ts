import type { Page } from '@playwright/test';
import { test, expect } from '../ayudas/base';
import { consulta } from '../ayudas/base-de-datos';
import { Persona } from '../ayudas/personas';

/**
 * Regresión de la especificación 006, segunda parte (2026-12-15): los hallazgos que la suite no recorría en un navegador.
 *   15 · equipo con el trabajo todavía «open»: la ficha muestra contratos, lugares y total.
 *   18 · «Mis contratos» dice el rol de cada parte.
 *   19 · la cotización abierta no se cierra sola al contratar; pagarla con un contrato vivo avisa (409) y deja pagar si se confirma.
 *   25 · plazas sin cubrir: equipo flexible 1 de 2 (regla del 2026-12-10: quien empieza cobra el 100 %) y equipo completo contratado por menos.
 */
const idDe = async (correo: string) => (await consulta<{ id: string }>('SELECT id FROM users WHERE lower(email) = lower($1)', [correo]))[0].id;

async function trabajoDeEquipo(a: { clienteId: string; titulo: string; lugares: number; precio: number; admiteMenos?: boolean }): Promise<string> {
  const [{ id }] = await consulta<{ id: string }>(
    `INSERT INTO jobs (id, title, summary, description, price, category, location, start_date, end_date, client_id, status, selected_workers, max_workers,
       partial_start_allowed, publication_paid, created_at, updated_at)
     VALUES (gen_random_uuid(), $1, 'Resumen de prueba', 'Descripción de un trabajo de prueba.', $4, 'Reparaciones', 'Corrientes',
       now() + interval '7 days', now() + interval '8 days', $2, 'open', ARRAY[]::uuid[], $3, $5, true, now(), now()) RETURNING id`,
    [a.titulo, a.clienteId, a.lugares, a.precio, a.admiteMenos ?? true],
  );
  return id;
}

/** Quien trabaja se postula por la API (como el botón «Postularme») y devuelve el id de la postulación. */
async function postularse(pagina: Page, jobId: string, precio: number): Promise<string> {
  const r = await pagina.request.post('/api/proposals', { data: { job: jobId, coverLetter: 'Tengo experiencia en esto.', proposedPrice: precio, estimatedDuration: 1 } });
  expect(r.status(), await r.text()).toBeLessThan(300);
  const [{ id }] = await consulta<{ id: string }>('SELECT id FROM proposals WHERE job_id = $1 ORDER BY created_at DESC LIMIT 1', [jobId]);
  return id;
}

/** Quien publicó elige la postulación (la única puerta de contratar) y el contrato queda aceptado. */
async function elegirYAceptar(cliente: Page, trabajador: Page, propuestaId: string): Promise<string> {
  const r = await cliente.request.put(`/api/proposals/${propuestaId}/approve`, { data: {} });
  expect(r.status(), await r.text()).toBe(200);
  const [{ id: contratoId }] = await consulta<{ id: string }>('SELECT c.id FROM contracts c JOIN proposals p ON p.job_id = c.job_id AND p.freelancer_id = c.doer_id WHERE p.id = $1', [propuestaId]);
  // Quien se postuló ya aceptó al postularse; falta la parte que no aceptó todavía (como el botón «Aceptar contrato» de cada una).
  const [c] = await consulta<{ cliente: boolean; trabajador: boolean }>(
    'SELECT terms_accepted_by_client AS cliente, terms_accepted_by_doer AS trabajador FROM contracts WHERE id = $1', [contratoId]);
  for (const [falta, pagina] of [[!c.cliente, cliente], [!c.trabajador, trabajador]] as const) {
    if (!falta) continue;
    const acepta = await pagina.request.put(`/api/contracts/${contratoId}/accept`, { data: {} });
    expect(acepta.status(), await acepta.text()).toBeLessThan(300);
  }
  return contratoId;
}

test('H15: equipo de 2 con el trabajo «open» y un contrato: la ficha muestra el contrato, el lugar libre y la suma', async ({ page, otraPersona }, info) => {
  const cliente = Persona.nueva(page, 'equipo15');
  await cliente.darseDeAlta();
  const otra = await otraPersona();
  const trabaja = Persona.nueva(otra, 'lugar15');
  await trabaja.darseDeAlta();
  const titulo = `[PRUEBA] Pintar dos ambientes ${Date.now()}`;
  const jobId = await trabajoDeEquipo({ clienteId: await idDe(cliente.correo), titulo, lugares: 2, precio: 20000 });
  await elegirYAceptar(page, otra, await postularse(otra, jobId, 10000));
  expect((await consulta<{ status: string }>('SELECT status FROM jobs WHERE id = $1', [jobId]))[0].status).toBe('open');

  for (const [quien, pagina] of [['cliente', page], ['trabajador', otra]] as const) {
    await pagina.goto(`/jobs/${jobId}`);
    const lugares = pagina.getByTestId('reparto-por-lugar');
    await expect(lugares).toHaveCount(2, { timeout: 20_000 });
    await expect(lugares.nth(0), quien).toContainText(trabaja.datos.nombre);
    await expect(lugares.nth(0)).toContainText('$10.000,00');
    await expect(lugares.nth(1)).toContainText('libre');
    await expect(pagina.getByTestId('reparto-suma-contratos')).toContainText('Suma de 1 contrato');
    await expect(pagina.getByTestId('reparto-suma-contratos')).toContainText('$10.000,00');
    await pagina.screenshot({ path: info.outputPath(`h15-${quien}.png`), fullPage: true });
  }
});

test('H18: «Mis contratos» dice «Como Cliente» o «Como Trabajador» según la parte, para la misma persona', async ({ page, otraPersona }) => {
  const ana = Persona.nueva(page, 'ambos18');
  await ana.darseDeAlta();
  const otra = await otraPersona();
  const beto = Persona.nueva(otra, 'otro18');
  await beto.darseDeAlta();
  const [anaId, betoId] = [await idDe(ana.correo), await idDe(beto.correo)];
  const comoCliente = `[PRUEBA] Ana contrata ${Date.now()}`;
  const comoTrabajadora = `[PRUEBA] Ana trabaja ${Date.now()}`;
  // Ana publica y elige a Beto; Beto publica y elige a Ana.
  const j1 = await trabajoDeEquipo({ clienteId: anaId, titulo: comoCliente, lugares: 1, precio: 20000 });
  await elegirYAceptar(page, otra, await postularse(otra, j1, 20000));
  const j2 = await trabajoDeEquipo({ clienteId: betoId, titulo: comoTrabajadora, lugares: 1, precio: 20000 });
  await elegirYAceptar(otra, page, await postularse(page, j2, 20000));

  await page.goto('/contracts');
  const tarjeta = (t: string) => page.getByRole('link').filter({ hasText: t });
  await expect(tarjeta(comoCliente)).toContainText('Como Cliente', { timeout: 20_000 });
  await expect(tarjeta(comoCliente)).not.toContainText('Como Trabajador');
  await expect(tarjeta(comoTrabajadora)).toContainText('Como Trabajador');
  await expect(tarjeta(comoTrabajadora)).not.toContainText('Como Cliente');

  // Y Beto ve lo mismo, al revés.
  await otra.goto('/contracts');
  await expect(otra.getByRole('link').filter({ hasText: comoCliente })).toContainText('Como Trabajador', { timeout: 20_000 });
  await expect(otra.getByRole('link').filter({ hasText: comoTrabajadora })).toContainText('Como Cliente');
});

test('H19: la cotización sigue abierta después de contratar; pagarla avisa con 409 y sin crear pago, y confirmando se puede pagar', async ({ page, otraPersona }) => {
  const cliente = Persona.nueva(page, 'cotiza19');
  await cliente.darseDeAlta();
  const otra = await otraPersona();
  const trabaja = Persona.nueva(otra, 'envia19');
  await trabaja.darseDeAlta();
  const clienteId = await idDe(cliente.correo);
  const jobId = await trabajoDeEquipo({ clienteId, titulo: `[PRUEBA] Arreglo con cotización ${Date.now()}`, lugares: 1, precio: 20000 });
  const propuesta = await postularse(otra, jobId, 20000);

  const enviada = await otra.request.post('/api/quotes', {
    data: { recipientId: clienteId, jobId, proposalId: propuesta, title: 'Materiales extra', items: [{ description: 'Pintura', qty: 1, unitPrice: 5000 }] },
  });
  expect(enviada.status(), await enviada.text()).toBeLessThan(300);
  const [{ id: quoteId }] = await consulta<{ id: string }>('SELECT id FROM quotes WHERE job_id = $1', [jobId]);

  await elegirYAceptar(page, otra, propuesta);
  // Decisión del dueño (2026-12-09): las cotizaciones abiertas no se cierran solas al contratar.
  expect((await consulta<{ status: string }>('SELECT status FROM quotes WHERE id = $1', [quoteId]))[0].status).toBe('sent');

  const pagosAntes = (await consulta('SELECT id FROM payments WHERE payer_id = $1', [clienteId])).length;
  const sinConfirmar = await page.request.post(`/api/quotes/${quoteId}/pay`, { data: {} });
  expect(sinConfirmar.status()).toBe(409);
  const cuerpo = await sinConfirmar.json();
  expect(cuerpo.code).toBe('CONTRATO_YA_EXISTE');
  expect(cuerpo.requiereConfirmacion).toBe(true);
  expect((await consulta('SELECT id FROM payments WHERE payer_id = $1', [clienteId])).length).toBe(pagosAntes);

  const confirmando = await page.request.post(`/api/quotes/${quoteId}/pay`, { data: { confirmarConContratoExistente: true } });
  expect(confirmando.status(), await confirmando.text()).toBe(200);
});

/** Equipo flexible de 2 con una sola persona elegida (a $10.000 de $20.000), por la puerta real de contratar. */
async function equipoFlexibleUnoDeDos(page: Page, otraPersona: () => Promise<Page>) {
  const cliente = Persona.nueva(page, 'flex25');
  await cliente.darseDeAlta();
  const otra = await otraPersona();
  await Persona.nueva(otra, 'unico25').darseDeAlta();
  const clienteId = await idDe(cliente.correo);
  const jobId = await trabajoDeEquipo({ clienteId, titulo: `[PRUEBA] Equipo flexible ${Date.now()}`, lugares: 2, precio: 20000, admiteMenos: true });
  const contratoId = await elegirYAceptar(page, otra, await postularse(otra, jobId, 10000));
  return { clienteId, jobId, contratoId };
}

/**
 * Hallazgo 25a. Hasta el 2026-12-15 fallaba: la puerta de contratar crea el contrato en «pending» con las DOS aceptaciones ya marcadas, y el botón
 * «Empezar con 1 de 2» y la ruta start-with-current exigían «accepted», así que un equipo flexible nunca podía empezar con menos. Ahora cuentan como
 * aceptado el contrato con las dos aceptaciones (`contratoAceptadoPorLasDosPartes`). Esta prueba lo recorre por la web, sin tocar la base.
 */
test('H25a: equipo flexible 1 de 2: quien publicó empieza con «Empezar con 1 de 2» y quien empieza cobra el 100 %, sin saldo a favor', async ({ page, otraPersona }) => {
  const { clienteId, jobId, contratoId } = await equipoFlexibleUnoDeDos(page, otraPersona);
  await page.goto(`/jobs/${jobId}`);
  await expect(page.getByTestId('reparto-por-lugar')).toHaveCount(2, { timeout: 20_000 });
  await page.getByRole('button', { name: 'Empezar con 1 de 2' }).click();
  const respuesta = page.waitForResponse((r) => r.url().includes(`/api/jobs/${jobId}/start-with-current`));
  await page.getByRole('dialog').getByRole('button', { name: 'Empezar', exact: true }).click();
  const r = await respuesta;
  expect(r.status(), await r.text()).toBe(200);
  const d = await r.json();
  expect(d.plazasSinCubrirRepartidas).toMatchObject({ personas: 1, lugares: 2 });
  expect(d.saldoAFavor ?? 0).toBe(0);
  expect(Number((await consulta<{ price: string }>('SELECT price FROM contracts WHERE id = $1', [contratoId]))[0].price)).toBe(20000);
  expect((await consulta('SELECT id FROM balance_transactions WHERE user_id = $1', [clienteId])).length).toBe(0);
});

/** Equipo de 2 que se completa con dos personas a $8.000 cada una: sobran $4.000 del presupuesto de $20.000. */
async function equipoCompletoMasBarato(page: Page, otraPersona: () => Promise<Page>) {
  const cliente = Persona.nueva(page, 'menos25');
  await cliente.darseDeAlta();
  const clienteId = await idDe(cliente.correo);
  const titulo = `[PRUEBA] Equipo completo barato ${Date.now()}`;
  const jobId = await trabajoDeEquipo({ clienteId, titulo, lugares: 2, precio: 20000 });
  for (const etiqueta of ['uno25', 'dos25']) {
    const otra = await otraPersona();
    await Persona.nueva(otra, etiqueta).darseDeAlta();
    await elegirYAceptar(page, otra, await postularse(otra, jobId, 8000));
  }
  const movimientos = await consulta<{ description: string; amount: string }>('SELECT description, amount FROM balance_transactions WHERE user_id = $1', [clienteId]);
  return { titulo, movimientos };
}

test('H25b: equipo de 2 completo contratado por menos: lo que sobra vuelve al saldo y el concepto nombra el trabajo en Balance', async ({ page, otraPersona }, info) => {
  const { titulo, movimientos } = await equipoCompletoMasBarato(page, otraPersona);
  expect(movimientos.length).toBe(1);
  expect(Number(movimientos[0].amount)).toBeCloseTo(4000, 2);
  expect(movimientos[0].description).toContain(titulo);
  await page.goto('/balance');
  await expect(page.getByText(titulo, { exact: false }).first()).toBeVisible({ timeout: 20_000 });
  // Spec 009 (una sola fecha, T26 7.12): lo que sobra queda a favor pendiente hasta liquidarse; el saldo disponible no lo suma todavía (009 T27b).
  // El bloque más chico con el concepto, la marca de pendiente y el monto: la fila del movimiento.
  const movimiento = page.locator('div').filter({ hasText: titulo }).filter({ hasText: 'A favor pendiente' }).filter({ hasText: '+$4.000' }).last();
  await expect(movimiento).toBeVisible();
  await expect(movimiento).toContainText(/pasa a tu saldo el \d{1,2}\/\d{1,2}\/\d{4}/);
  // Con separador de miles, como el resto de la pantalla (observación E, regresión 006: decía «$4000.00»).
  await expect(page.locator('body')).not.toContainText('$4000.00');
  await page.screenshot({ path: info.outputPath('h25b-balance.png'), fullPage: true });
});

/**
 * Hallazgo 25c. Hasta el 2026-12-15, con el equipo COMPLETO el concepto decía «Plazas sin cubrir «título»: …» aunque no quedó ninguna sin cubrir: el
 * texto salía de «hay más de un lugar», no de «quedaron lugares vacíos». Ahora dice «Diferencia a favor … los trabajadores contratados suman …».
 */
test('H25c: con el equipo completo, el concepto del saldo a favor no dice «Plazas sin cubrir»', async ({ page, otraPersona }) => {
  const { titulo, movimientos } = await equipoCompletoMasBarato(page, otraPersona);
  expect(movimientos[0]?.description).not.toMatch(/Plazas sin cubrir/);
  expect(movimientos[0]?.description).toContain(`Diferencia a favor «${titulo}»`);
  expect(movimientos[0]?.description).toMatch(/los trabajadores contratados suman \$\s?16\.000/);
});
