import type { Page } from '@playwright/test';
import { test, expect } from '../ayudas/base';
import { consulta } from '../ayudas/base-de-datos';
import { Persona } from '../ayudas/personas';

/**
 * «Reclamar tareas incompletas» en un navegador real y con las dos partes (reporte del dueño, 2026-12-02: «no puedo reclamar a pesar de no haber seleccionado»).
 * Quien contrató reclama con y sin lista de tareas; quien trabajó ve qué le reclaman, con su nombre.
 */
const capturar = async (page: Page, ruta: string) => {
  await page.waitForTimeout(700); // que terminen las transiciones
  await page.screenshot({ path: ruta, fullPage: true });
};

test('reclamar tareas: sin lista de tareas se cuenta qué falta; con lista, también las marcadas como hechas; quien trabajó lo ve', async ({ page, otraPersona }, info) => {
  test.setTimeout(240_000);
  const cliente = Persona.nueva(page, 'reclama');
  await cliente.darseDeAlta();
  const trabaja = Persona.nueva(await otraPersona(), 'trabajaste');
  await trabaja.darseDeAlta();
  const idDe = async (correo: string) => (await consulta<{ id: string }>('SELECT id FROM users WHERE lower(email) = lower($1)', [correo]))[0].id;
  const [clienteId, trabajadorId] = [await idDe(cliente.correo), await idDe(trabaja.correo)];
  const sello = Date.now().toString(36);

  /** Un trabajo que quien trabajó ya terminó y espera la confirmación de quien contrató, con las tareas que se pidan. */
  const trabajoTerminado = async (titulo: string, tareas: Array<{ titulo: string; estado: string }>) => {
    const [{ id: jobId }] = await consulta<{ id: string }>(
      `INSERT INTO jobs (id, title, summary, description, price, category, location, start_date, end_date, client_id, status, doer_id, selected_workers, max_workers, publication_paid, created_at, updated_at)
       VALUES (gen_random_uuid(), $1, 'Resumen de prueba', 'Descripción de un trabajo de prueba.', 20000, 'Reparaciones', 'Corrientes', now() - interval '3 days', now() - interval '1 day', $2, 'in_progress', $3, ARRAY[$3::uuid], 1, true, now(), now()) RETURNING id`,
      [titulo, clienteId, trabajadorId],
    );
    const [{ id: contratoId }] = await consulta<{ id: string }>(
      `INSERT INTO contracts (id, job_id, client_id, doer_id, type, price, total_price, start_date, end_date, status, payment_status, escrow_status, terms_accepted, terms_accepted_by_client, terms_accepted_by_doer, client_confirmed, doer_confirmed, created_at, updated_at)
       VALUES (gen_random_uuid(), $1, $2, $3, 'trabajo', 20000, 20000, now() - interval '3 days', now() - interval '1 day', 'awaiting_confirmation', 'held', 'held_escrow', true, true, true, false, true, now() - interval '4 days', now()) RETURNING id`,
      [jobId, clienteId, trabajadorId],
    );
    for (const [i, t] of tareas.entries()) {
      await consulta(
        `INSERT INTO job_tasks (id, job_id, created_by_id, title, order_index, status, requires_previous_completion, completed_by_id, completed_at, created_at, updated_at)
         VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, false, $6, $7, now(), now())`,
        [jobId, clienteId, t.titulo, i, t.estado, t.estado === 'completed' ? trabajadorId : null, t.estado === 'completed' ? new Date() : null],
      );
    }
    return { jobId, contratoId };
  };
  const abrirElReclamo = async () => {
    await page.getByRole('button', { name: /Reclamar tareas incompletas/i }).click();
    await expect(page.getByRole('heading', { name: /Reclamar tareas incompletas/i })).toBeVisible();
  };
  const enviar = page.getByRole('button', { name: /Enviar reclamo/i });
  // Las tareas también están en la lista del trabajo, detrás de la ventana: se mira dentro de la ventana.
  const ventana = page.locator('div.fixed.inset-0.z-50').filter({ has: page.getByRole('heading', { name: /Reclamar tareas incompletas/i }) });

  // ── 1. Un trabajo SIN lista de tareas ──
  const sinLista = await trabajoTerminado(`[PRUEBA] Sin lista ${sello}`, []);
  await page.goto(`/jobs/${sinLista.jobId}`);
  await abrirElReclamo();
  await expect(page.getByTestId('trabajo-sin-lista-de-tareas')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText('Estás al día')).toHaveCount(0);
  await expect(page.getByText(/Todas las tareas fueron completadas/i)).toHaveCount(0);
  // Apagado, pero DICE por qué.
  await expect(enviar).toBeDisabled();
  await expect(page.getByTestId('falta-para-reclamar')).toContainText('Contá qué quedó sin hacer');
  await capturar(page, info.outputPath('1-sin-lista-de-tareas.png'));
  await page.getByPlaceholder('Ej: falta pintar el living y el pasillo').fill('Falta pintar el living y el pasillo');
  await expect(enviar).toBeEnabled();
  await enviar.click();
  await expect(page.getByRole('heading', { name: /Reclamar tareas incompletas/i })).toHaveCount(0, { timeout: 20_000 });
  const [{ pendiente, motivo }] = await consulta<{ pendiente: boolean; motivo: string }>('SELECT has_pending_task_claim AS pendiente, task_claim_reason AS motivo FROM contracts WHERE id = $1', [sinLista.contratoId]);
  expect([pendiente, motivo]).toEqual([true, 'Falta pintar el living y el pasillo']);

  // Quien trabajó ve qué le reclaman (y no «no se pudieron cargar»).
  const delTrabajador = trabaja.page;
  await delTrabajador.goto(`/jobs/${sinLista.jobId}`);
  await expect(delTrabajador.getByText('Falta pintar el living y el pasillo').first()).toBeVisible({ timeout: 20_000 });
  await expect(delTrabajador.getByText(/no tiene una lista de tareas/i).first()).toBeVisible();
  await expect(delTrabajador.getByText(/Could not load|No se pudieron cargar/i)).toHaveCount(0);
  await capturar(delTrabajador, info.outputPath('2-lo-ve-quien-trabajo.png'));

  // ── 2. Un trabajo CON lista: la tarea que quien trabajó marcó como hecha también se puede reclamar ──
  const conLista = await trabajoTerminado(`[PRUEBA] Con lista ${sello}`, [
    { titulo: 'Pintar el living', estado: 'completed' },
    { titulo: 'Pintar el pasillo', estado: 'pending' },
  ]);
  await page.goto(`/jobs/${conLista.jobId}`);
  await abrirElReclamo();
  await expect(ventana.getByText('Pintar el living')).toBeVisible({ timeout: 20_000 });
  await expect(ventana.getByText(/Marcada como hecha/)).toBeVisible();
  await expect(enviar).toBeDisabled();
  await expect(page.getByTestId('falta-para-reclamar')).toContainText('Elegí al menos una tarea');
  // Elegir y deselegir: vuelve a pedir una.
  await ventana.getByText('Pintar el living').click();
  await expect(enviar).toBeEnabled();
  await ventana.getByText('Pintar el living').click();
  await expect(enviar).toBeDisabled();
  await ventana.getByText('Pintar el living').click();
  await capturar(page, info.outputPath('3-con-lista-una-marcada-como-hecha.png'));
  await enviar.click();
  await expect(page.getByRole('heading', { name: /Reclamar tareas incompletas/i })).toHaveCount(0, { timeout: 20_000 });
  const [{ ids }] = await consulta<{ ids: string }>("SELECT claimed_task_ids::text AS ids FROM contracts WHERE id = $1", [conLista.contratoId]);
  expect(ids).toMatch(/[0-9a-f-]{36}/);

  await delTrabajador.goto(`/jobs/${conLista.jobId}`);
  await expect(delTrabajador.getByText('Pintar el living').first()).toBeVisible({ timeout: 20_000 });
  await expect(delTrabajador.getByText(/Could not load|No se pudieron cargar/i)).toHaveCount(0);
  await capturar(delTrabajador, info.outputPath('4-quien-trabajo-ve-la-tarea.png'));
});
