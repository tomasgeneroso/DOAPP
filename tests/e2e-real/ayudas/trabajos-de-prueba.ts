import { consulta } from './base-de-datos';

/**
 * Trabajos armados a mano en la base de las pruebas para los recorridos de navegador que no necesitan pasar por el pago: un trabajo abierto y la contratación (lo que deja la
 * única puerta de contratar: el contrato y la persona anotada como elegida en el trabajo).
 */
export const idDeLaCuenta = async (correo: string): Promise<string> => (await consulta<{ id: string }>('SELECT id FROM users WHERE lower(email) = lower($1)', [correo]))[0].id;

/** Un trabajo ABIERTO y sin nadie elegido, con las fechas por delante. */
export async function trabajoAbierto(a: { titulo: string; clienteId: string }): Promise<string> {
  const [{ id }] = await consulta<{ id: string }>(
    `INSERT INTO jobs (id, title, summary, description, price, category, location, start_date, end_date, client_id, status, selected_workers, max_workers, publication_paid, created_at, updated_at)
     VALUES (gen_random_uuid(), $1, 'Resumen de prueba', 'Descripción de un trabajo de prueba.', 20000, 'Reparaciones', 'Corrientes', now() + interval '7 days', now() + interval '14 days', $2, 'open', ARRAY[]::uuid[], 1, true, now(), now()) RETURNING id`,
    [a.titulo, a.clienteId],
  );
  return id;
}

/** Se contrata: nace el contrato y queda elegida la persona. */
export async function contratarAMano(a: { jobId: string; clienteId: string; trabajadorId: string }): Promise<void> {
  await consulta(
    `INSERT INTO contracts (id, job_id, client_id, doer_id, type, price, total_price, start_date, end_date, status, payment_status, escrow_status, terms_accepted, terms_accepted_by_client, terms_accepted_by_doer, client_confirmed, doer_confirmed, created_at, updated_at)
     VALUES (gen_random_uuid(), $1, $2, $3, 'trabajo', 20000, 20000, now() + interval '7 days', now() + interval '14 days', 'accepted', 'held', 'held_escrow', true, true, true, false, false, now(), now())`,
    [a.jobId, a.clienteId, a.trabajadorId],
  );
  await consulta('UPDATE jobs SET doer_id = $2, selected_workers = ARRAY[$2::uuid] WHERE id = $1', [a.jobId, a.trabajadorId]);
}

/** Tareas de un trabajo, en el orden que se den, todas pendientes y sin depender unas de otras. */
export async function tareasDelTrabajo(a: { jobId: string; clienteId: string; titulos: string[] }): Promise<string[]> {
  const ids: string[] = [];
  for (const [i, titulo] of a.titulos.entries()) {
    const [{ id }] = await consulta<{ id: string }>(
      `INSERT INTO job_tasks (id, job_id, created_by_id, title, order_index, status, requires_previous_completion, created_at, updated_at)
       VALUES (gen_random_uuid(), $1, $2, $3, $4, 'pending', false, now(), now()) RETURNING id`,
      [a.jobId, a.clienteId, titulo, i],
    );
    ids.push(id);
  }
  return ids;
}
