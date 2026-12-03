import type { Page } from '@playwright/test';
import { test, expect } from '../ayudas/base';
import { consulta } from '../ayudas/base-de-datos';
import { administradorEn } from '../ayudas/flujos';
import { Persona } from '../ayudas/personas';
import { contratarAMano, idDeLaCuenta, tareasDelTrabajo, trabajoAbierto } from '../ayudas/trabajos-de-prueba';

/**
 * Cambiar o quitar una tarea (pedido del dueño, 2026-12-03), en un navegador real y con las dos partes y el equipo: sin nadie elegido se cambia directo; con alguien elegido el cambio se
 * PIDE y lo acepta la otra parte, en los dos sentidos; y todo queda en una cronología desplegable que ven quien contrató, quien trabaja y el equipo.
 */
const capturar = async (page: Page, ruta: string) => {
  await page.waitForTimeout(700); // que terminen las transiciones
  await page.screenshot({ path: ruta, fullPage: true });
};
const titulo = (page: Page, texto: string) => page.getByRole('heading', { level: 4, name: texto, exact: true });

test('sin nadie elegido una tarea se cambia y se quita directo, y el historial lo cuenta', async ({ page }, info) => {
  test.setTimeout(240_000);
  const duena = Persona.nueva(page, 'tareasdirecto');
  await duena.darseDeAlta();
  const duenaId = await idDeLaCuenta(duena.correo);
  const jobId = await trabajoAbierto({ titulo: `[PRUEBA] Tareas directo ${Date.now().toString(36)}`, clienteId: duenaId });
  await tareasDelTrabajo({ jobId, clienteId: duenaId, titulos: ['Pintar el living', 'Pintar el pasillo'] });

  await page.goto(`/jobs/${jobId}`);
  await expect(titulo(page, 'Pintar el living')).toBeVisible({ timeout: 20_000 });
  // Sin nadie elegido no hay nada que pedir.
  await expect(page.getByTestId('aviso-cambios-con-aceptacion')).toHaveCount(0);

  await page.getByRole('button', { name: 'Editar la tarea Pintar el living' }).click();
  await page.getByTestId('formulario-de-tarea').getByPlaceholder('Título de la tarea').fill('Pintar el living y el comedor');
  await page.getByTestId('guardar-tarea').click();
  await expect(titulo(page, 'Pintar el living y el comedor')).toBeVisible({ timeout: 20_000 });

  await page.getByRole('button', { name: 'Quitar la tarea Pintar el pasillo' }).click();
  await page.getByRole('button', { name: /Sí, eliminar/ }).click();
  await expect(titulo(page, 'Pintar el pasillo')).toHaveCount(0, { timeout: 20_000 });

  // Los dos cambios quedaron en la cronología, que se despliega.
  await expect(page.getByTestId('cambio-de-tarea')).toHaveCount(0); // plegada
  await page.getByTestId('abrir-historial-de-cambios').click();
  const entradas = page.getByTestId('cambio-de-tarea');
  await expect(entradas).toHaveCount(2);
  await expect(entradas.first()).toContainText('cambió la tarea «Pintar el living»');
  await expect(entradas.first().getByTestId('estado-del-cambio')).toHaveText('Hecho antes de contratar');
  await expect(entradas.nth(1)).toContainText('quitó la tarea «Pintar el pasillo»');
  await entradas.first().getByRole('button').click();
  await expect(entradas.first().getByTestId('detalle-del-cambio')).toContainText('Título: «Pintar el living» → «Pintar el living y el comedor»');
  await capturar(page, info.outputPath('1-cambios-directos-y-su-historial.png'));
});

test('con alguien elegido el cambio se pide y lo acepta la otra parte, en los dos sentidos; el equipo ve la cronología', async ({ page, otraPersona }, info) => {
  test.setTimeout(420_000);
  const duena = Persona.nueva(page, 'pideelcambio');
  await duena.darseDeAlta();
  const trabajadora = Persona.nueva(await otraPersona(), 'respondeelcambio');
  await trabajadora.darseDeAlta();
  const [duenaId, trabajadoraId] = [await idDeLaCuenta(duena.correo), await idDeLaCuenta(trabajadora.correo)];
  const jobId = await trabajoAbierto({ titulo: `[PRUEBA] Tareas con pedido ${Date.now().toString(36)}`, clienteId: duenaId });
  await tareasDelTrabajo({ jobId, clienteId: duenaId, titulos: ['Pintar el living', 'Pintar el pasillo'] });
  await contratarAMano({ jobId, clienteId: duenaId, trabajadorId: trabajadoraId });

  const owner = page;
  const worker = trabajadora.page;

  // ── 1. Quien contrató pide un cambio: queda pendiente y la tarea no cambia ──
  await owner.goto(`/jobs/${jobId}`);
  await expect(owner.getByTestId('aviso-cambios-con-aceptacion')).toBeVisible({ timeout: 20_000 });
  await owner.getByRole('button', { name: 'Pedir un cambio en la tarea Pintar el living' }).click();
  const formulario = owner.getByTestId('formulario-de-tarea');
  await expect(formulario.getByTestId('aviso-del-pedido')).toContainText('quien trabaja');
  await formulario.getByPlaceholder('Título de la tarea').fill('Pintar el living dos manos');
  await formulario.getByTestId('motivo-del-pedido').fill('Pidieron dos manos');
  await formulario.getByTestId('guardar-tarea').click();
  const suPedido = owner.getByTestId('pedido-de-cambio');
  await expect(suPedido).toBeVisible({ timeout: 20_000 });
  await expect(suPedido).toContainText('pidió cambiar la tarea «Pintar el living»');
  await expect(suPedido).toContainText('Título: «Pintar el living» → «Pintar el living dos manos»');
  await expect(suPedido).toContainText('Motivo: Pidieron dos manos');
  await expect(owner.getByTestId('aviso-de-tareas')).toContainText('Pedido enviado');
  await expect(titulo(owner, 'Pintar el living')).toBeVisible(); // sigue como estaba
  // Con un pedido en curso esa tarea no se vuelve a tocar; quien lo pidió lo puede retirar.
  await expect(owner.getByRole('button', { name: /en la tarea Pintar el living/ })).toHaveCount(0);
  await expect(suPedido.getByTestId('retirar-el-pedido')).toBeVisible();
  await capturar(owner, info.outputPath('2-pedido-de-cambio-visto-por-quien-contrato.png'));
  // Que la pantalla no lo ofrezca no es un control: el servidor tampoco deja editar directo.
  const directo = await owner.request.put(`/api/jobs/${jobId}/tasks/${(await consulta<{ id: string }>("SELECT id FROM job_tasks WHERE job_id = $1 AND title = 'Pintar el pasillo'", [jobId]))[0].id}`, { data: { title: 'Directo igual' } });
  expect(directo.status()).toBe(409);
  expect((await directo.json()).code).toBe('CAMBIO_CON_ACEPTACION');

  // ── 2. Quien trabaja lo ve y lo rechaza con su motivo: la tarea queda como estaba ──
  await worker.goto(`/jobs/${jobId}`);
  const pedidoParaElla = worker.getByTestId('pedido-de-cambio');
  await expect(pedidoParaElla).toBeVisible({ timeout: 20_000 });
  await expect(pedidoParaElla).toContainText('quien contrató');
  await capturar(worker, info.outputPath('3-pedido-de-cambio-visto-por-quien-trabaja.png'));
  await pedidoParaElla.getByTestId('rechazar-el-cambio').click();
  await pedidoParaElla.getByTestId('motivo-del-rechazo').fill('Eso no estaba acordado');
  await pedidoParaElla.getByTestId('confirmar-el-rechazo').click();
  await expect(worker.getByTestId('pedido-de-cambio')).toHaveCount(0, { timeout: 20_000 });
  await expect(worker.getByTestId('aviso-de-tareas')).toContainText('Rechazado');
  await expect(titulo(worker, 'Pintar el living')).toBeVisible();
  // Quien lo pidió se entera sin recargar.
  await expect(owner.getByTestId('pedido-de-cambio')).toHaveCount(0, { timeout: 20_000 });

  // ── 3. Quien contrató pide quitar otra tarea y quien trabaja acepta: desaparece de las dos pantallas ──
  await owner.getByRole('button', { name: 'Pedir que se quite la tarea Pintar el pasillo' }).click();
  await owner.getByRole('button', { name: 'Sí, pedir que se quite' }).click();
  await expect(owner.getByTestId('pedido-de-cambio')).toContainText('pidió quitar la tarea «Pintar el pasillo»', { timeout: 20_000 });
  await expect(titulo(owner, 'Pintar el pasillo')).toBeVisible(); // todavía está
  const quitar = worker.getByTestId('pedido-de-cambio');
  await expect(quitar).toBeVisible({ timeout: 20_000 });
  await quitar.getByTestId('aceptar-el-cambio').click();
  await expect(worker.getByTestId('aviso-de-tareas')).toContainText('Aceptado');
  await expect(titulo(worker, 'Pintar el pasillo')).toHaveCount(0, { timeout: 20_000 });
  await expect(titulo(owner, 'Pintar el pasillo')).toHaveCount(0, { timeout: 20_000 });

  // ── 4. EL OTRO SENTIDO: quien trabaja pide un cambio y quien contrató lo acepta ──
  await worker.getByRole('button', { name: 'Pedir un cambio en la tarea Pintar el living' }).click();
  const formularioDeElla = worker.getByTestId('formulario-de-tarea');
  await expect(formularioDeElla.getByTestId('aviso-del-pedido')).toContainText('quien contrató');
  await formularioDeElla.locator('textarea').fill('Con pintura lavable');
  await formularioDeElla.getByTestId('guardar-tarea').click();
  await expect(worker.getByTestId('pedido-de-cambio')).toContainText('(quien trabaja) pidió cambiar la tarea', { timeout: 20_000 });
  await expect(worker.getByTestId('pedido-de-cambio').getByTestId('aceptar-el-cambio')).toHaveCount(0); // no se responde a sí misma
  const paraElDueno = owner.getByTestId('pedido-de-cambio');
  await expect(paraElDueno).toBeVisible({ timeout: 20_000 });
  await paraElDueno.getByTestId('aceptar-el-cambio').click();
  await expect(owner.getByTestId('pedido-de-cambio')).toHaveCount(0, { timeout: 20_000 });
  await expect(owner.getByText('Con pintura lavable')).toBeVisible();
  await expect(worker.getByText('Con pintura lavable')).toBeVisible({ timeout: 20_000 });
  const [{ description }] = await consulta<{ description: string }>("SELECT description FROM job_tasks WHERE job_id = $1 AND title = 'Pintar el living'", [jobId]);
  expect(description).toBe('Con pintura lavable');

  // ── 5. La cronología, desplegable, la ven las dos partes ──
  for (const pagina of [owner, worker]) {
    await pagina.getByTestId('abrir-historial-de-cambios').click();
    const entradas = pagina.getByTestId('cambio-de-tarea');
    await expect(entradas).toHaveCount(3);
    await expect(entradas.nth(0).getByTestId('estado-del-cambio')).toHaveText('Rechazado');
    await expect(entradas.nth(1).getByTestId('estado-del-cambio')).toHaveText('Aceptado y aplicado');
    await expect(entradas.nth(1)).toContainText('quitar la tarea «Pintar el pasillo»'); // la tarea ya no existe, pero se sabe cuál era
    await expect(entradas.nth(2).getByTestId('estado-del-cambio')).toHaveText('Aceptado y aplicado');
    await entradas.nth(0).getByRole('button').click();
    await expect(entradas.nth(0).getByTestId('detalle-del-cambio')).toContainText('rechazó');
    await expect(entradas.nth(0).getByTestId('detalle-del-cambio')).toContainText('Eso no estaba acordado');
  }
  await capturar(owner, info.outputPath('4-historial-de-cambios-visto-por-quien-contrato.png'));
  await capturar(worker, info.outputPath('5-historial-de-cambios-visto-por-quien-trabaja.png'));

  // ── 6. El equipo la ve en la ficha de la publicación ──
  const delEquipo = await otraPersona();
  await administradorEn(delEquipo, 'owner');
  await delEquipo.goto(`/admin/jobs/${jobId}/expediente`);
  await delEquipo.getByRole('tab', { name: /Tareas/ }).click();
  const ficha = delEquipo.getByTestId('historial-de-cambios-de-tareas-ficha');
  await expect(ficha).toBeVisible({ timeout: 30_000 });
  await expect(ficha.getByTestId('cambio-de-tarea')).toHaveCount(3);
  await expect(ficha).toContainText('pidió cambiar la tarea «Pintar el living»');
  await expect(ficha).toContainText('pidió quitar la tarea «Pintar el pasillo»');
  await capturar(delEquipo, info.outputPath('6-historial-de-cambios-visto-por-el-equipo.png'));
});
