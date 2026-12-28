import { test, expect } from '../ayudas/base';
import { Persona } from '../ayudas/personas';
import { consulta } from '../ayudas/base-de-datos';

/**
 * Spec 009, T25c (R13, dueño, 2026-12-28): «Para que pueda utilizar o retirar, un usuario debe tener conducta limpia.» Con un reporte de otra persona en su
 * contra, sin cerrar, la pantalla de retiro dice por qué no puede retirar y no deja pedirlo; al cerrarse el reporte, vuelve a poder.
 */

test('con un reporte en su contra la pantalla de retiro lo dice y no deja pedir; cerrado, vuelve @celular', async ({ page }, info) => {
  const persona = Persona.nueva(page, 'frenada');
  await persona.darseDeAlta();
  await consulta('UPDATE users SET balance_ars = 4000 WHERE lower(email) = lower($1)', [persona.correo]);
  await consulta(
    `INSERT INTO balance_transactions (id, user_id, type, amount, balance_before, balance_after, description, status, metadata, created_at, updated_at)
     SELECT gen_random_uuid(), id, 'adjustment', 4000, 0, 4000, 'Saldo inicial de la prueba', 'completed', '{}'::jsonb, now(), now() FROM users WHERE lower(email) = lower($1)`,
    [persona.correo],
  );
  // Un reporte que hizo OTRA persona sobre ella, todavía abierto.
  const [ticket] = await consulta<{ id: string }>(
    `INSERT INTO tickets (id, ticket_number, subject, category, priority, status, created_by, related_user, messages, tags, created_at, updated_at)
     SELECT gen_random_uuid(), 'T-E2E-' || floor(random() * 1e9)::text, 'Reporte de usuario', 'report_user', 'medium', 'open', otra.id, yo.id, '[]'::jsonb, '{}', now(), now()
       FROM users yo, LATERAL (SELECT id FROM users WHERE id <> yo.id ORDER BY created_at LIMIT 1) otra
      WHERE lower(yo.email) = lower($1)
     RETURNING id`,
    [persona.correo],
  );

  const respuestas: string[] = [];
  page.on('response', async (r) => {
    if (r.url().endsWith('/api/balance')) respuestas.push(JSON.stringify((await r.json().catch(() => ({})))?.frenadoPorConducta ?? null));
  });
  await page.goto('/withdrawals');
  const freno = page.getByTestId('saldo-frenado-por-conducta');
  await expect(freno).toContainText('Tenés un reporte abierto en tu contra: hasta que se resuelva, no podés usar ni retirar tu saldo.');
  // En lugar del formulario dice por qué no puede pedirlo, no «saldo insuficiente» (tiene saldo: está frenado).
  await expect(page.getByTestId('retiro-frenado-por-conducta')).toContainText('No podés pedir un retiro por ahora');
  await expect(page.getByText('Saldo insuficiente')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Solicitar retiro|Enviar solicitud/i })).toHaveCount(0);
  // La pantalla lo saca de la ruta del saldo, no lo inventa (lección 25).
  expect(respuestas.some((r) => r.includes('"reportes":1'))).toBe(true);
  await page.screenshot({ path: info.outputPath('1-saldo-frenado.png'), fullPage: true });

  await consulta(`UPDATE tickets SET status = 'closed' WHERE id = $1`, [ticket.id]);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Nueva Solicitud' })).toBeVisible();
  await expect(page.getByTestId('saldo-frenado-por-conducta')).toHaveCount(0);
});
