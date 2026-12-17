import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { test, expect } from '../ayudas/base';
import { consulta } from '../ayudas/base-de-datos';
import { administradorEn } from '../ayudas/flujos';

/**
 * Los resultados de la encuesta de mercado en el panel y los enlaces visibles (pedido del dueño, 2026-12-05): marketing lee los totales de una versión con pocas respuestas
 * (con el aviso «pocos datos»), copia el enlace de la encuesta y su mensaje de invitación, baja la planilla y lo escrito a mano aparece solo cuando se pide; el pie de la web lleva
 * a la encuesta y a la invitación de amigos; y alguien de soporte no puede leer nada de esto.
 *
 * La versión «9.9» es solo de esta prueba: las respuestas de la encuesta real (versión vigente) no se tocan.
 */
const VERSION = '9.9';
const COMENTARIO = 'Quiero poder pagar con transferencia';
const sinDesborde = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

test('marketing lee los resultados, copia el enlace y la invitación, y el pie lleva a la encuesta @celular', async ({ page, otraPersona }, info) => {
  await consulta('DELETE FROM survey_responses WHERE survey_version = $1', [VERSION]);
  for (const respuestas of [{ edad: '25 a 34', comentario: COMENTARIO }, { edad: '18 a 24' }]) {
    await consulta('INSERT INTO survey_responses (id, survey_version, answers, day) VALUES (gen_random_uuid(), $1, $2::jsonb, current_date)', [VERSION, JSON.stringify(respuestas)]);
  }
  try {
    // ── Una persona sin cuenta: el pie le ofrece la encuesta y la invitación de amigos ──
    const visitante = await otraPersona();
    await visitante.goto('/');
    const pie = visitante.locator('footer');
    await expect(pie.getByTestId('pie-invitar')).toBeVisible();
    await expect(pie.getByTestId('pie-encuesta')).toBeVisible();
    await pie.getByTestId('pie-encuesta').click();
    await expect(visitante).toHaveURL(/\/encuesta$/);
    await expect(visitante.getByRole('heading', { name: 'Contanos cómo trabajás y contratás servicios' })).toBeVisible();

    // ── Marketing entra a los resultados ──
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await administradorEn(page, 'marketing');
    await page.goto('/admin/encuesta');
    await expect(page.getByRole('heading', { name: 'Encuesta de mercado', level: 1 })).toBeVisible();

    // El enlace y la invitación están a la vista, con su botón de copiar.
    const enlace = page.getByRole('textbox', { name: 'Enlace de la encuesta', exact: true });
    await expect(enlace).toHaveValue(/\/encuesta$/);
    const direccion = await enlace.inputValue();
    await page.getByRole('button', { name: 'Copiar el enlace de la encuesta' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Copiado' }).first()).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(direccion);
    const invitacion = page.getByRole('textbox', { name: 'Mensaje de invitación a la encuesta' });
    await expect(invitacion).toHaveValue(new RegExp(`${direccion.replace(/[/.]/g, '\\$&')}$`));
    await expect(invitacion).toHaveValue(/libre de comisión/);
    await page.getByRole('button', { name: 'Copiar el mensaje de invitación' }).click();
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain(direccion);

    // La versión de esta prueba: pocas respuestas → lo dice, y cada opción cuenta sobre quienes contestaron.
    await page.getByLabel('Versión').selectOption(VERSION);
    await expect(page.getByTestId('encuesta-total')).toContainText('2');
    await expect(page.getByTestId('encuesta-aviso')).toContainText('Pocos datos: 2 respuestas');
    const edad = page.locator('[data-pregunta="edad"]');
    await expect(edad).toContainText('Contestaron 2');
    await expect(edad.locator('li').filter({ hasText: '25 a 34' })).toContainText('1 · 50 %');
    await expect(page.locator('[data-pregunta="provincia"]')).toContainText('Sin datos: nadie la contestó.');

    // Lo escrito a mano no se muestra hasta pedirlo.
    await expect(page.getByText(COMENTARIO)).toHaveCount(0);
    await page.getByRole('button', { name: 'Mostrar lo escrito' }).click();
    await expect(page.getByText(COMENTARIO)).toBeVisible();
    await page.waitForTimeout(700); // que terminen las transiciones
    await page.screenshot({ path: info.outputPath('1-resultados.png'), fullPage: true });
    await page.getByRole('button', { name: 'Ocultar lo escrito' }).click();
    await expect(page.getByText(COMENTARIO)).toHaveCount(0);
    expect(await sinDesborde(page)).toBe(true);

    // La planilla baja con el nombre de la versión y una fila por respuesta.
    const [descarga] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /Planilla/ }).click()]);
    expect(descarga.suggestedFilename()).toBe(`encuesta-${VERSION}.csv`);
    const csv = readFileSync((await descarga.path())!, 'utf8').replace(/^\uFEFF/, '').trim().split('\n');
    expect(csv).toHaveLength(1 + 2);
    expect(csv[0]).toMatch(/^dia,version,edad/);

    // ── Soporte no puede leer nada de esto ──
    const soporte = await otraPersona();
    await administradorEn(soporte, 'support');
    expect((await soporte.request.get('/api/admin/encuesta')).status()).toBe(403);
    expect((await soporte.request.get('/api/admin/encuesta/csv')).status()).toBe(403);
  } finally {
    await consulta('DELETE FROM survey_responses WHERE survey_version = $1', [VERSION]);
  }
});
