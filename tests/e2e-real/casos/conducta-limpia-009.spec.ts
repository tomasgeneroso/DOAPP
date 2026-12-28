import { test, expect } from '../ayudas/base';
import { Persona } from '../ayudas/personas';
import { consulta } from '../ayudas/base-de-datos';
import { administradorEn } from '../ayudas/flujos';

/**
 * Spec 009, T25c y T25d (R13 y R14, dueño, 2026-12-28): «Para que pueda utilizar o retirar, un usuario debe tener conducta limpia», y frena un reporte
 * por estafa, mal trabajo o problema de contrato, que «lo confirma el equipo». Un reporte ajeno sin confirmar no frena; cuando soporte confirma el motivo
 * en el panel, la pantalla de retiro dice por qué no puede retirar y no deja pedirlo; al cerrarse el reporte, vuelve a poder.
 */

test('un reporte en su contra frena cuando soporte confirma el motivo en el panel: la pantalla de retiro lo dice y no deja pedir; cerrado, vuelve @celular', async ({ page, otraPersona }, info) => {
  const persona = Persona.nueva(page, 'frenada');
  await persona.darseDeAlta();
  await consulta('UPDATE users SET balance_ars = 4000 WHERE lower(email) = lower($1)', [persona.correo]);
  await consulta(
    `INSERT INTO balance_transactions (id, user_id, type, amount, balance_before, balance_after, description, status, metadata, created_at, updated_at)
     SELECT gen_random_uuid(), id, 'adjustment', 4000, 0, 4000, 'Saldo inicial de la prueba', 'completed', '{}'::jsonb, now(), now() FROM users WHERE lower(email) = lower($1)`,
    [persona.correo],
  );
  // Un reporte que hizo OTRA persona sobre ella, todavía abierto. Quien denuncia se da de alta acá: en una base nueva no hay nadie más.
  const denunciante = Persona.nueva(await otraPersona(), 'denuncia');
  await denunciante.darseDeAlta();
  const [ticket] = await consulta<{ id: string }>(
    `INSERT INTO tickets (id, ticket_number, subject, category, priority, status, created_by, related_user, messages, tags, created_at, updated_at)
     SELECT gen_random_uuid(), 'T-E2E-' || floor(random() * 1e9)::text, 'Reporte de usuario', 'report_user', 'medium', 'open', otra.id, yo.id, '[]'::jsonb, '{}', now(), now()
       FROM users yo, users otra
      WHERE lower(yo.email) = lower($1) AND lower(otra.email) = lower($2)
     RETURNING id`,
    [persona.correo, denunciante.correo],
  );
  expect(ticket?.id).toBeTruthy();

  const respuestas: string[] = [];
  page.on('response', async (r) => {
    if (r.url().endsWith('/api/balance')) respuestas.push(JSON.stringify((await r.json().catch(() => ({})))?.frenadoPorConducta ?? null));
  });
  // Sin motivo confirmado no frena.
  await page.goto('/withdrawals');
  await expect(page.getByRole('heading', { name: 'Nueva Solicitud' })).toBeVisible();
  await expect(page.getByTestId('saldo-frenado-por-conducta')).toHaveCount(0);

  // Soporte lo revisa y confirma «Mal trabajo» en el panel.
  const panel = await otraPersona();
  await administradorEn(panel, 'support');
  await panel.goto(`/admin/tickets/${ticket.id}`);
  const motivo = panel.getByTestId('motivo-de-conducta');
  await expect(motivo).toContainText('Sin confirmar: no frena el saldo');
  await panel.locator('#motivo-de-conducta').selectOption('mal_trabajo');
  await expect(panel.getByTestId('efecto-del-motivo')).toContainText('Mientras este reporte siga abierto');
  await panel.screenshot({ path: info.outputPath('0-soporte-confirma-el-motivo.png'), fullPage: true });

  await page.reload();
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
