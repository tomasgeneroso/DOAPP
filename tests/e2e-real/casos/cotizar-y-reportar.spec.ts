import { test, expect } from '../ayudas/base';
import { consulta } from '../ayudas/base-de-datos';
import { Persona } from '../ayudas/personas';
import { contratarAMano, idDeLaCuenta, trabajoAbierto } from '../ayudas/trabajos-de-prueba';

/**
 * Decisiones del dueño (2026-12-17):
 * - «Enviar cotización» no se muestra si el trabajo no acepta contraofertas (al postularse, después de postularse y en el formulario).
 * - «Reportar» en la lista de contratos lleva al reclamo, no al contrato (el botón está dentro del enlace de la tarjeta).
 * - «Proponer precio» del chat tampoco se muestra si el trabajo del chat no acepta contraofertas, y el panel no ofrece esos trabajos.
 */
test.describe('cotizar solo si acepta · reportar lleva al reclamo', () => {
  test('con «no acepta», al postularse no se ofrece la cotización y el formulario no se abre; con «sí», sí', async ({ page, otraPersona }) => {
    const cliente = Persona.nueva(await otraPersona(), 'cliente');
    await cliente.darseDeAlta();
    const clienteId = await idDeLaCuenta(cliente.correo);
    const marca = Date.now().toString(36);
    const conNo = await trabajoAbierto({ titulo: `Sin cotizar ${marca}`, clienteId });
    const conSi = await trabajoAbierto({ titulo: `Con cotizar ${marca}`, clienteId });
    await consulta('UPDATE jobs SET allow_counter_offers = (id = $1) WHERE id IN ($1, $2)', [conSi, conNo]);

    const trabajador = Persona.nueva(page, 'trabajador');
    await trabajador.darseDeAlta();

    await page.goto(`/jobs/${conSi}/apply`);
    await expect(page.getByRole('button', { name: /Postularme con cotización/ })).toBeVisible({ timeout: 20_000 });

    await page.goto(`/jobs/${conNo}/apply`);
    await expect(page.getByText(`Sin cotizar ${marca}`).first()).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole('button', { name: /Postularme con cotización/ })).toHaveCount(0);

    // Con un enlace viejo al formulario: dice por qué y no deja cotizar.
    await page.goto(`/quotes/new?recipientId=${clienteId}&jobId=${conNo}&apply=true`);
    await expect(page.getByTestId('cotizacion-no-permitida')).toContainText('no acepta contraofertas ni cotizaciones', { timeout: 20_000 });
  });

  test('«Proponer precio» y «Cotizar» del chat: no, si el trabajo del chat no acepta contraofertas; sí, si acepta', async ({ page, otraPersona }) => {
    const yo = Persona.nueva(page, 'quien-pregunta');
    await yo.darseDeAlta();
    const otra = Persona.nueva(await otraPersona(), 'quien-publica');
    await otra.darseDeAlta();
    const [miId, suId] = [await idDeLaCuenta(yo.correo), await idDeLaCuenta(otra.correo)];
    const marca = Date.now().toString(36);
    const conNo = await trabajoAbierto({ titulo: `[PRUEBA] Chat sin contraoferta ${marca}`, clienteId: suId });
    const conSi = await trabajoAbierto({ titulo: `[PRUEBA] Chat con contraoferta ${marca}`, clienteId: suId });
    await consulta('UPDATE jobs SET allow_counter_offers = (id = $1) WHERE id IN ($1, $2)', [conSi, conNo]);
    const chatDe = async (jobId: string) =>
      (await consulta<{ id: string }>(
        `INSERT INTO conversations (id, participants, job_id, type, unread_count, metadata, archived, archived_by, created_at, updated_at)
         VALUES (gen_random_uuid(), ARRAY[$1::uuid, $2::uuid], $3, 'direct', '{}'::jsonb, '{}'::jsonb, false, ARRAY[]::uuid[], now(), now()) RETURNING id`,
        [miId, suId, jobId],
      ))[0].id;
    const [chatNo, chatSi] = [await chatDe(conNo), await chatDe(conSi)];

    await page.goto(`/messages/${chatSi}`);
    await expect(page.getByTestId('codigo-del-trabajo')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('proponer-precio')).toBeVisible();
    await expect(page.getByRole('button', { name: /Cotizar \/ Facturar/ })).toBeVisible();
    // El panel ofrece este trabajo y no el que no acepta, aunque los dos estén abiertos.
    await page.getByTestId('proponer-precio').click();
    const panel = page.getByTestId('panel-proponer-precio');
    await expect(panel.getByText(`Chat con contraoferta ${marca}`).first()).toBeVisible();
    await expect(panel.getByText(`Chat sin contraoferta ${marca}`)).toHaveCount(0);

    await page.goto(`/messages/${chatNo}`);
    await expect(page.getByTestId('codigo-del-trabajo')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('proponer-precio')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Cotizar \/ Facturar/ })).toHaveCount(0);
  });

  test('«Reportar» en la lista de contratos lleva a «nuevo reclamo» de ese contrato', async ({ page, otraPersona }) => {
    const cliente = Persona.nueva(await otraPersona(), 'cliente');
    await cliente.darseDeAlta();
    const trabajador = Persona.nueva(page, 'trabajador');
    await trabajador.darseDeAlta();
    const clienteId = await idDeLaCuenta(cliente.correo);
    const trabajadorId = await idDeLaCuenta(trabajador.correo);
    const jobId = await trabajoAbierto({ titulo: `Para reportar ${Date.now().toString(36)}`, clienteId });
    await contratarAMano({ jobId, clienteId, trabajadorId });
    await consulta(`UPDATE contracts SET status = 'in_progress' WHERE job_id = $1`, [jobId]);
    const [{ id: contratoId }] = await consulta<{ id: string }>('SELECT id FROM contracts WHERE job_id = $1', [jobId]);

    await page.goto('/contracts');
    const boton = page.getByRole('button', { name: 'Reportar', exact: true }).first();
    await expect(boton).toBeVisible({ timeout: 20_000 });
    await boton.click();
    await page.waitForURL((u) => u.pathname.startsWith('/disputes/new'), { timeout: 15_000 });
    expect(new URL(page.url()).searchParams.get('contractId')).toBe(contratoId);
    // Y se queda ahí: antes, el enlace de la tarjeta la llevaba enseguida al contrato.
    await page.waitForTimeout(1500);
    expect(new URL(page.url()).pathname).toMatch(/^\/disputes\/new/);
  });
});
