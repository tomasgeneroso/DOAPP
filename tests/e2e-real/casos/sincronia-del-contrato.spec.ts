import { test, expect } from '../ayudas/base';
import { Persona } from '../ayudas/personas';
import { consulta } from '../ayudas/base-de-datos';
import type { Page } from '@playwright/test';

/**
 * Todas las tarjetas del contrato dicen lo mismo, siempre (pedido del dueño, 2026-12-05: «confirmé en la vista del trabajo desde "Contrato del trabajo" pero no se
 * actualizó "Estado del contrato". ¡Verificar que todo se sincronice siempre!»).
 *
 * La pantalla del trabajo muestra el contrato en varios lugares (la tarjeta lateral «Contrato del trabajo», el aviso «Confirmar trabajo hecho» y «Estado del
 * contrato» adentro del seguimiento) y cada uno leía su propia copia. Acá la persona deja abierto el trabajo SIN tiempo real (se corta el socket a propósito: es
 * lo que pasa con una conexión mala) y confirma desde un lugar; los demás tienen que cambiar solos, sin recargar la página.
 */

async function sinTiempoReal(page: Page) {
  // El socket se cierra apenas abre: la pantalla solo puede enterarse por lo que ella misma hace o por su sondeo.
  await page.routeWebSocket(/socket\.io/, (ws) => void ws.close());
  await page.route('**/socket.io/**', (ruta) => void ruta.abort());
}

const marcarSinRecarga = (page: Page) =>
  page.evaluate(() => {
    (window as unknown as { __sinRecarga: boolean }).__sinRecarga = true;
  });
const seguiSinRecargar = (page: Page) => page.evaluate(() => (window as unknown as { __sinRecarga?: boolean }).__sinRecarga === true);

/** Un trabajo en curso entre dos personas, con la garantía del pago, que termina en 3 minutos (para que «terminé» ya se pueda tocar). */
async function trabajoEnCurso(correoDelCliente: string, correoDelTrabajador: string): Promise<{ jobId: string; contractId: string }> {
  const [cliente] = await consulta<{ id: string }>('SELECT id FROM users WHERE lower(email) = lower($1)', [correoDelCliente]);
  const [trabajador] = await consulta<{ id: string }>('SELECT id FROM users WHERE lower(email) = lower($1)', [correoDelTrabajador]);
  const [job] = await consulta<{ id: string }>(
    `INSERT INTO jobs (id, title, summary, description, price, category, location, start_date, end_date, client_id, status, selected_workers, publication_paid, created_at, updated_at)
     VALUES (gen_random_uuid(), '[PRUEBA] Sincronía del contrato', 'Todas las tarjetas dicen lo mismo', 'Trabajo de prueba para ver que la tarjeta del contrato y el resto de la pantalla se actualicen juntas.', 10000, 'Reparaciones', 'Almagro',
             now() - interval '2 hours', now() + interval '3 minutes', $1, 'in_progress', ARRAY[$2::uuid], true, now(), now())
     RETURNING id`,
    [cliente.id, trabajador.id],
  );
  const [contrato] = await consulta<{ id: string }>(
    `INSERT INTO contracts (id, job_id, client_id, doer_id, type, price, total_price, start_date, end_date, status, payment_status, escrow_status, terms_accepted, terms_accepted_by_client, terms_accepted_by_doer, client_confirmed, doer_confirmed, created_at, updated_at)
     VALUES (gen_random_uuid(), $1, $2, $3, 'trabajo', 10000, 10000, now() - interval '2 hours', now() + interval '3 minutes', 'in_progress', 'escrow', 'held_escrow', true, true, true, false, false, now(), now())
     RETURNING id`,
    [job.id, cliente.id, trabajador.id],
  );
  return { jobId: job.id, contractId: contrato.id };
}

/** El trabajador avisa que terminó (con sus horas) y después llega la hora de fin: es lo que ve quien contrató cuando le toca cerrar. */
async function queElTrabajadorYaTermino(paginaDelTrabajador: Page, jobId: string, contractId: string) {
  await paginaDelTrabajador.goto(`/jobs/${jobId}`);
  await paginaDelTrabajador.getByTestId('terminar-el-trabajo').first().click();
  await paginaDelTrabajador.getByRole('button', { name: 'Confirmar horas' }).click();
  await expect.poll(async () => (await consulta<{ doer_confirmed: boolean }>('SELECT doer_confirmed FROM contracts WHERE id = $1', [contractId]))[0].doer_confirmed, { timeout: 15_000 }).toBe(true);
  await consulta(`UPDATE jobs SET end_date = now() - interval '1 minute' WHERE id = $1`, [jobId]);
  await consulta(`UPDATE contracts SET end_date = now() - interval '1 minute' WHERE id = $1`, [contractId]);
}

/** Lo que muestra la pantalla del trabajo sobre el contrato, mirado en cada lugar. */
const embebido = (p: Page) => p.getByTestId('contrato-embebido');
const botonDeLaTarjetaDelContrato = (p: Page) => embebido(p).getByTestId('terminar-el-trabajo');
const avisoDeConfirmarArriba = (p: Page) => p.getByRole('button', { name: 'Confirmar trabajo hecho' });

async function personasConTrabajo(page: Page, otraPersona: () => Promise<Page>) {
  const dueno = Persona.nueva(page, 'sincro');
  await dueno.darseDeAlta();
  const paginaDelTrabajador = await otraPersona();
  const trabajador = Persona.nueva(paginaDelTrabajador, 'obrero');
  await trabajador.darseDeAlta();
  const { jobId, contractId } = await trabajoEnCurso(dueno.correo, trabajador.correo);
  await queElTrabajadorYaTermino(paginaDelTrabajador, jobId, contractId);
  return { jobId, contractId };
}

test.describe('Sincronía del contrato · todas las tarjetas dicen lo mismo', () => {
  test('S1 · confirmar desde «Confirmar trabajo hecho» actualiza también «Estado del contrato» (sin tiempo real y sin recargar)', async ({ page, otraPersona }, info) => {
    await sinTiempoReal(page);
    const { jobId, contractId } = await personasConTrabajo(page, otraPersona);

    await page.goto(`/jobs/${jobId}`);
    await expect(embebido(page)).toBeVisible({ timeout: 20_000 });
    // Antes: la tarjeta de adentro ofrece cerrar (el trabajador ya avisó) y el aviso de arriba también.
    await expect(botonDeLaTarjetaDelContrato(page)).toBeVisible();
    await expect(avisoDeConfirmarArriba(page)).toBeVisible();
    await marcarSinRecarga(page);
    await page.screenshot({ path: info.outputPath('antes.png'), fullPage: true });

    // Confirma desde el aviso de arriba (no desde la tarjeta del contrato).
    await avisoDeConfirmarArriba(page).click();
    await expect.poll(async () => (await consulta<{ status: string }>('SELECT status FROM contracts WHERE id = $1', [contractId]))[0].status, { timeout: 15_000 }).toBe('completed');

    // La tarjeta de adentro cambia SOLA: ya no pide confirmar ni dice «esperando».
    await expect(botonDeLaTarjetaDelContrato(page)).toBeHidden({ timeout: 15_000 });
    await expect(embebido(page).getByText('Esperando confirmación')).toHaveCount(0);
    await expect(avisoDeConfirmarArriba(page)).toBeHidden();
    expect(await seguiSinRecargar(page)).toBe(true);
    await page.screenshot({ path: info.outputPath('despues.png'), fullPage: true });
  });

  test('S2 · confirmar desde «Confirmar y liberar el pago» (la tarjeta del contrato) actualiza el aviso de arriba y la tarjeta lateral (sin tiempo real)', async ({ page, otraPersona }, info) => {
    await sinTiempoReal(page);
    const { jobId, contractId } = await personasConTrabajo(page, otraPersona);

    await page.goto(`/jobs/${jobId}`);
    await expect(botonDeLaTarjetaDelContrato(page)).toBeVisible({ timeout: 20_000 });
    await expect(avisoDeConfirmarArriba(page)).toBeVisible();
    await marcarSinRecarga(page);

    await botonDeLaTarjetaDelContrato(page).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Confirmar' }).click();
    await expect.poll(async () => (await consulta<{ status: string }>('SELECT status FROM contracts WHERE id = $1', [contractId]))[0].status, { timeout: 15_000 }).toBe('completed');

    await expect(avisoDeConfirmarArriba(page)).toBeHidden({ timeout: 15_000 });
    await expect(botonDeLaTarjetaDelContrato(page)).toBeHidden();
    // La tarjeta lateral «Contrato del trabajo» dice «Completado».
    await expect(page.getByText('Completado').first()).toBeVisible();
    expect(await seguiSinRecargar(page)).toBe(true);
    await page.screenshot({ path: info.outputPath('despues.png'), fullPage: true });
  });

  test('S3 · si el contrato cambia por otro lado y no llega el aviso en vivo, el sondeo actualiza TODAS las tarjetas', async ({ page, otraPersona }, info) => {
    test.setTimeout(120_000);
    await sinTiempoReal(page);
    const { jobId, contractId } = await personasConTrabajo(page, otraPersona);

    await page.goto(`/jobs/${jobId}`);
    await expect(botonDeLaTarjetaDelContrato(page)).toBeVisible({ timeout: 20_000 });
    await marcarSinRecarga(page);

    // Pasa algo que esta pantalla no hizo (otra pestaña, otro dispositivo, la persona de soporte): se escribe en la base sin avisar a nadie.
    await consulta(`UPDATE contracts SET status = 'completed', client_confirmed = true, doer_confirmed = true WHERE id = $1`, [contractId]);

    // El sondeo (cada 20 s) lo ve y las dos tarjetas lo muestran, sin recargar.
    await expect(botonDeLaTarjetaDelContrato(page)).toBeHidden({ timeout: 45_000 });
    await expect(avisoDeConfirmarArriba(page)).toBeHidden({ timeout: 10_000 });
    await expect(page.getByText('Completado').first()).toBeVisible();
    expect(await seguiSinRecargar(page)).toBe(true);
    await page.screenshot({ path: info.outputPath('despues.png'), fullPage: true });
  });
});
