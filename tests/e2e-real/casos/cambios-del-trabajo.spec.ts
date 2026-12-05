import type { Page } from '@playwright/test';
import { test, expect } from '../ayudas/base';
import { consulta } from '../ayudas/base-de-datos';
import { administradorEn } from '../ayudas/flujos';
import { Persona } from '../ayudas/personas';
import { contratarAMano, idDeLaCuenta, trabajoAbierto } from '../ayudas/trabajos-de-prueba';

/**
 * Cambiar el trabajo con alguien elegido (pedido del dueño, 2026-12-03), en un navegador real y con las dos partes y el equipo: con alguien elegido, editar la descripción (o el lugar,
 * las fotos…) NO se aplica: queda como pedido, lo ve la persona elegida CON la advertencia de revisar antes de aceptar, y se aplica cuando acepta; un pedido sin responder vence cuando
 * termina el contrato; y todo queda en una cronología desplegable que ven las dos partes y el equipo.
 */
const capturar = async (page: Page, ruta: string) => {
  await page.waitForTimeout(700); // que terminen las transiciones
  await page.screenshot({ path: ruta, fullPage: true });
};

const DESCRIPCION_VIEJA = 'Descripción de un trabajo de prueba.';
const DESCRIPCION_NUEVA = 'Hay que pintar también el techo del comedor, con pintura lavable y dos manos, además de las paredes que ya estaban acordadas.';

const descripcionGuardada = async (jobId: string) => (await consulta<{ description: string }>('SELECT description FROM jobs WHERE id = $1', [jobId]))[0].description;

/**
 * La fecha de fin que ya tiene el trabajo, para reenviarla igual. Antes se mandaba «ahora + 14 días» calculado en el momento: el servidor compara las fechas por minuto, así que
 * si el minuto del reloj había cambiado desde que se creó el trabajo lo tomaba por un cambio de fechas y respondía FECHAS_ACORDADAS_EN_EL_CONTRATO en vez del código que se probaba
 * (el recorrido fallaba según la hora a la que corría).
 */
const finGuardado = async (jobId: string) => new Date((await consulta<{ fin: string }>('SELECT end_date AS fin FROM jobs WHERE id = $1', [jobId]))[0].fin).toISOString();

/** Un trabajo abierto con una categoría que existe en el selector del formulario: así lo único que cambia al enviar es lo que escribe la persona. */
async function trabajoParaEditar(titulo: string, clienteId: string): Promise<string> {
  const jobId = await trabajoAbierto({ titulo, clienteId });
  await consulta("UPDATE jobs SET category = 'plomeria' WHERE id = $1", [jobId]);
  return jobId;
}

/** Quien contrató cambia la descripción desde la pantalla de edición, como lo haría una persona. */
async function pedirElCambioDeLaDescripcion(owner: Page, jobId: string) {
  await owner.goto(`/jobs/${jobId}/edit`);
  // El aviso de antes de tocar nada: con personas elegidas los cambios se piden.
  await expect(owner.getByTestId('cambios-necesitan-aceptacion')).toBeVisible({ timeout: 30_000 });
  await owner.locator('textarea').first().fill(DESCRIPCION_NUEVA);
  await owner.locator('form button[type="submit"]').click();
  await owner.waitForURL(new RegExp(`/jobs/${jobId}$`), { timeout: 30_000 });
}

test('con alguien elegido el cambio de la descripción se pide, se ve con la advertencia y se aplica cuando acepta', async ({ page, otraPersona }, info) => {
  test.setTimeout(420_000);
  const duena = Persona.nueva(page, 'pidecambiotrabajo');
  await duena.darseDeAlta();
  const trabajadora = Persona.nueva(await otraPersona(), 'respondecambiotrabajo');
  await trabajadora.darseDeAlta();
  const [duenaId, trabajadoraId] = [await idDeLaCuenta(duena.correo), await idDeLaCuenta(trabajadora.correo)];
  const jobId = await trabajoParaEditar(`[PRUEBA] Cambio del trabajo ${Date.now().toString(36)}`, duenaId);
  await contratarAMano({ jobId, clienteId: duenaId, trabajadorId: trabajadoraId });

  const owner = page;
  const worker = trabajadora.page;

  // ── 1. Quien contrató edita: queda como pedido y el trabajo NO cambia ──
  await pedirElCambioDeLaDescripcion(owner, jobId);
  const suPedido = owner.getByTestId('cambios-del-trabajo').getByTestId('pedido-de-cambio');
  await expect(suPedido).toBeVisible({ timeout: 30_000 });
  await expect(suPedido).toContainText('pidió cambiar el trabajo: descripción');
  await expect(suPedido).toContainText(`«${DESCRIPCION_VIEJA}» → «${DESCRIPCION_NUEVA}»`);
  await expect(suPedido.getByTestId('avance-del-pedido')).toContainText('Falta');
  await expect(suPedido.getByTestId('retirar-el-pedido')).toBeVisible();
  // Quien lo pidió no responde su propio pedido ni ve la advertencia.
  await expect(suPedido.getByTestId('aceptar-el-cambio')).toHaveCount(0);
  await expect(suPedido.getByTestId('advertencia-revisar-antes-de-aceptar')).toHaveCount(0);
  expect(await descripcionGuardada(jobId)).toBe(DESCRIPCION_VIEJA);
  await capturar(owner, info.outputPath('1-pedido-visto-por-quien-contrato.png'));

  // Que la pantalla no lo ofrezca no es un control: otro pedido mientras hay uno esperando lo rechaza el servidor.
  const repetido = await owner.request.put(`/api/jobs/${jobId}`, { data: { description: `${DESCRIPCION_NUEVA} Y también las puertas.`, endDate: await finGuardado(jobId) } });
  expect(repetido.status()).toBe(409);
  expect((await repetido.json()).code).toBe('YA_HAY_UN_PEDIDO');

  // ── 2. La persona elegida lo ve CON la advertencia y lo acepta ──
  await worker.goto(`/jobs/${jobId}`);
  const paraElla = worker.getByTestId('cambios-del-trabajo').getByTestId('pedido-de-cambio');
  await expect(paraElla).toBeVisible({ timeout: 30_000 });
  await expect(paraElla).toContainText('pidió cambiar el trabajo: descripción');
  await expect(paraElla.getByTestId('advertencia-revisar-antes-de-aceptar')).toContainText('Revisá el trabajo completo antes de aceptar');
  await capturar(worker, info.outputPath('2-pedido-visto-por-quien-trabaja-con-la-advertencia.png'));
  await paraElla.getByTestId('aceptar-el-cambio').click();
  await expect(worker.getByTestId('aviso-de-cambios-del-trabajo')).toContainText('el cambio ya está aplicado', { timeout: 30_000 });
  expect(await descripcionGuardada(jobId)).toBe(DESCRIPCION_NUEVA);

  // Quien contrató se entera sin recargar: el pedido pasa a «aplicado» y se avisa dentro de DOAPP.
  await expect(owner.getByTestId('cambios-del-trabajo').getByTestId('pedido-de-cambio')).toHaveCount(0, { timeout: 30_000 });
  const [{ avisos }] = await consulta<{ avisos: string }>("SELECT count(*)::text AS avisos FROM notifications WHERE recipient_id = $1 AND title = 'Aceptaron el cambio del trabajo'", [duenaId]);
  expect(Number(avisos)).toBe(1);

  // ── 3. La cronología, desplegable, la ven las dos partes ──
  for (const pagina of [owner, worker]) {
    await pagina.getByTestId('abrir-historial-de-cambios-del-trabajo').click();
    const entradas = pagina.getByTestId('cambio-del-trabajo');
    await expect(entradas).toHaveCount(1);
    await expect(entradas.first().getByTestId('estado-del-cambio')).toHaveText('Aceptado y aplicado');
    await entradas.first().getByRole('button').click();
    await expect(entradas.first().getByTestId('detalle-del-cambio')).toContainText('aceptó');
  }
  await capturar(owner, info.outputPath('3-historial-visto-por-quien-contrato.png'));
  await capturar(worker, info.outputPath('4-historial-visto-por-quien-trabaja.png'));

  // ── 4. El equipo la ve en la ficha de la publicación ──
  const delEquipo = await otraPersona();
  await administradorEn(delEquipo, 'owner');
  await delEquipo.goto(`/admin/jobs/${jobId}/expediente`);
  await delEquipo.getByRole('tab', { name: /Tareas/ }).click();
  const ficha = delEquipo.getByTestId('historial-de-cambios-del-trabajo-ficha');
  await expect(ficha).toBeVisible({ timeout: 30_000 });
  await expect(ficha.getByTestId('cambio-del-trabajo')).toHaveCount(1);
  await expect(ficha).toContainText('pidió cambiar el trabajo: descripción');
  await capturar(delEquipo, info.outputPath('5-historial-visto-por-el-equipo.png'));
});

test('la persona elegida rechaza con su motivo y el trabajo queda como estaba; quien contrató puede retirar un pedido', async ({ page, otraPersona }, info) => {
  test.setTimeout(420_000);
  const duena = Persona.nueva(page, 'cambiorechazado');
  await duena.darseDeAlta();
  const trabajadora = Persona.nueva(await otraPersona(), 'rechazacambio');
  await trabajadora.darseDeAlta();
  const [duenaId, trabajadoraId] = [await idDeLaCuenta(duena.correo), await idDeLaCuenta(trabajadora.correo)];
  const jobId = await trabajoParaEditar(`[PRUEBA] Cambio rechazado ${Date.now().toString(36)}`, duenaId);
  await contratarAMano({ jobId, clienteId: duenaId, trabajadorId: trabajadoraId });
  const owner = page;
  const worker = trabajadora.page;

  await pedirElCambioDeLaDescripcion(owner, jobId);
  await worker.goto(`/jobs/${jobId}`);
  const paraElla = worker.getByTestId('cambios-del-trabajo').getByTestId('pedido-de-cambio');
  await expect(paraElla).toBeVisible({ timeout: 30_000 });
  await paraElla.getByTestId('rechazar-el-cambio').click();
  await paraElla.getByTestId('motivo-del-rechazo').fill('Eso no estaba acordado');
  await paraElla.getByTestId('confirmar-el-rechazo').click();
  await expect(worker.getByTestId('aviso-de-cambios-del-trabajo')).toContainText('Rechazado', { timeout: 30_000 });
  expect(await descripcionGuardada(jobId)).toBe(DESCRIPCION_VIEJA);
  await expect(owner.getByTestId('cambios-del-trabajo').getByTestId('pedido-de-cambio')).toHaveCount(0, { timeout: 30_000 });
  const [{ mensaje }] = await consulta<{ mensaje: string }>("SELECT message AS mensaje FROM notifications WHERE recipient_id = $1 AND title = 'Rechazaron el cambio del trabajo'", [duenaId]);
  expect(mensaje).toContain('Eso no estaba acordado');

  // Se puede pedir otro, y quien lo pidió lo retira antes de que respondan.
  await pedirElCambioDeLaDescripcion(owner, jobId);
  const nuevo = owner.getByTestId('cambios-del-trabajo').getByTestId('pedido-de-cambio');
  await expect(nuevo).toBeVisible({ timeout: 30_000 });
  await nuevo.getByTestId('retirar-el-pedido').click();
  await expect(owner.getByTestId('cambios-del-trabajo').getByTestId('pedido-de-cambio')).toHaveCount(0, { timeout: 30_000 });
  await expect(worker.getByTestId('cambios-del-trabajo').getByTestId('pedido-de-cambio')).toHaveCount(0, { timeout: 30_000 });
  await owner.getByTestId('abrir-historial-de-cambios-del-trabajo').click();
  const estados = owner.getByTestId('cambio-del-trabajo').getByTestId('estado-del-cambio');
  await expect(estados).toHaveText(['Rechazado', 'Retirado']);
  await capturar(owner, info.outputPath('6-rechazado-y-retirado.png'));
});

test('un pedido sin responder VENCE cuando termina el contrato: nadie lo puede aceptar a destiempo y las dos partes lo ven', async ({ page, otraPersona }, info) => {
  test.setTimeout(420_000);
  const duena = Persona.nueva(page, 'cambiovencido');
  await duena.darseDeAlta();
  const trabajadora = Persona.nueva(await otraPersona(), 'vencecambio');
  await trabajadora.darseDeAlta();
  const [duenaId, trabajadoraId] = [await idDeLaCuenta(duena.correo), await idDeLaCuenta(trabajadora.correo)];
  const jobId = await trabajoParaEditar(`[PRUEBA] Cambio vencido ${Date.now().toString(36)}`, duenaId);
  await contratarAMano({ jobId, clienteId: duenaId, trabajadorId: trabajadoraId });
  const owner = page;
  const worker = trabajadora.page;

  await pedirElCambioDeLaDescripcion(owner, jobId);
  await worker.goto(`/jobs/${jobId}`);
  await expect(worker.getByTestId('cambios-del-trabajo').getByTestId('pedido-de-cambio')).toBeVisible({ timeout: 30_000 });

  // El tiempo corrido: el contrato terminó ayer sin que nadie respondiera.
  await consulta("UPDATE contracts SET end_date = now() - interval '1 day' WHERE job_id = $1", [jobId]);

  // La lectura lo vence en el momento (y el barrido de cada 5 minutos lo haría aunque nadie mirara).
  await worker.reload();
  await expect(worker.getByTestId('cambios-del-trabajo').getByTestId('pedido-de-cambio')).toHaveCount(0, { timeout: 30_000 });
  await worker.getByTestId('abrir-historial-de-cambios-del-trabajo').click();
  await expect(worker.getByTestId('cambio-del-trabajo').getByTestId('estado-del-cambio')).toHaveText('Venció al terminar el contrato');
  expect(await descripcionGuardada(jobId)).toBe(DESCRIPCION_VIEJA);
  await capturar(worker, info.outputPath('7-pedido-vencido-visto-por-quien-trabaja.png'));

  await owner.reload();
  await owner.getByTestId('abrir-historial-de-cambios-del-trabajo').click();
  await expect(owner.getByTestId('cambio-del-trabajo').getByTestId('estado-del-cambio')).toHaveText('Venció al terminar el contrato');
  const [{ avisos }] = await consulta<{ avisos: string }>("SELECT count(*)::text AS avisos FROM notifications WHERE recipient_id = $1 AND title = 'Venció un pedido de cambio del trabajo'", [duenaId]);
  expect(Number(avisos)).toBe(1);

  // Con el contrato terminado ya no se piden cambios: el servidor lo cierra aunque la pantalla se haya quedado abierta.
  const tarde = await owner.request.put(`/api/jobs/${jobId}`, { data: { description: `${DESCRIPCION_NUEVA} Otra vez.`, endDate: await finGuardado(jobId) } });
  expect([tarde.status(), (await tarde.json()).code]).toEqual([409, 'TRABAJO_CERRADO']);
  await capturar(owner, info.outputPath('8-pedido-vencido-visto-por-quien-contrato.png'));
});
