import { test, expect } from '../ayudas/base';
import { Persona } from '../ayudas/personas';
import { consulta } from '../ayudas/base-de-datos';
import { idDeLaCuenta } from '../ayudas/trabajos-de-prueba';

/**
 * Spec 009, T34 (QA de staging del 2026-12-29): en un celular (390 px) las estrellas de la reseña obligatoria quedaban cortadas: el rótulo
 * ocupaba 176 px fijos al lado y las 5 estrellas no entraban. Ahora el rótulo va arriba y las 5 estrellas de cada fila se ven y se tocan.
 */
test('T34 · a 390 px, las 5 estrellas de cada fila de la reseña se ven enteras y se pueden tocar @celular', async ({ page, otraPersona }, info) => {
  const cliente = Persona.nueva(await otraPersona(), 'cliente');
  await cliente.darseDeAlta();
  const trabajador = Persona.nueva(page, 'resena');
  await trabajador.darseDeAlta();
  const clienteId = await idDeLaCuenta(cliente.correo);
  const trabajadorId = await idDeLaCuenta(trabajador.correo);
  const [{ id: jobId }] = await consulta<{ id: string }>(
    `INSERT INTO jobs (id, title, summary, description, price, category, location, start_date, end_date, client_id, doer_id, status, selected_workers, max_workers, publication_paid, created_at, updated_at)
     VALUES (gen_random_uuid(), $1, 'Resumen de prueba', 'Descripción de un trabajo de prueba.', 15000, 'Reparaciones', 'Corrientes', now() - interval '6 hours', now() - interval '1 hour', $2, $3, 'completed', ARRAY[$3::uuid], 1, true, now(), now()) RETURNING id`,
    [`Pintura de una reja ${Date.now()}`, clienteId, trabajadorId],
  );
  await consulta(
    `INSERT INTO contracts (id, job_id, client_id, doer_id, type, price, total_price, start_date, end_date, status, payment_status, escrow_status, terms_accepted, terms_accepted_by_client, terms_accepted_by_doer, client_confirmed, doer_confirmed, created_at, updated_at)
     VALUES (gen_random_uuid(), $1, $2, $3, 'trabajo', 15000, 15000, now() - interval '6 hours', now() - interval '1 hour', 'completed', 'completed', 'released', true, true, true, true, true, now(), now())`,
    [jobId, clienteId, trabajadorId],
  );

  await page.setViewportSize({ width: 390, height: 844 });
  // Una cuenta nueva ve además «Completá tu perfil» encima, un rato después de entrar: queda cerrado como si la persona ya lo hubiera cerrado.
  await page.addInitScript(() => localStorage.setItem('completeProfileDismissedAt', String(Date.now())));
  await page.goto('/dashboard');
  const filas = page.getByTestId('dimension-de-la-resena');
  await expect(filas.first()).toBeVisible({ timeout: 20_000 });
  const cuantas = await filas.count();
  expect(cuantas).toBeGreaterThan(0);
  for (let i = 0; i < cuantas; i++) {
    const fila = filas.nth(i);
    await fila.scrollIntoViewIfNeeded();
    const estrellas = fila.getByRole('button');
    await expect(estrellas).toHaveCount(5);
    const caja = (await fila.boundingBox())!;
    const quinta = (await estrellas.nth(4).boundingBox())!;
    // Entera dentro de su fila y de la pantalla.
    expect(quinta.x + quinta.width).toBeLessThanOrEqual(caja.x + caja.width + 0.5);
    expect(quinta.x + quinta.width).toBeLessThanOrEqual(390);
    await estrellas.nth(4).click();
  }
  await page.screenshot({ path: info.outputPath('resena-a-390.png'), fullPage: false });
});
