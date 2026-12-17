import { test, expect } from '../ayudas/base';
import { consulta } from '../ayudas/base-de-datos';
import { Persona } from '../ayudas/personas';
import { contratarAMano, idDeLaCuenta, trabajoAbierto } from '../ayudas/trabajos-de-prueba';

/**
 * Decisiones del dueño (2026-12-17):
 * - «Enviar cotización» no se muestra si el trabajo no acepta contraofertas (al postularse, después de postularse y en el formulario).
 * - «Reportar» en la lista de contratos lleva al reclamo, no al contrato (el botón está dentro del enlace de la tarjeta).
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
