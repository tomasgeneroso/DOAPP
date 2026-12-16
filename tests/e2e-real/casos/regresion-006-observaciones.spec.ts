import { test, expect } from '../ayudas/base';
import { Persona } from '../ayudas/personas';

/**
 * Observaciones nuevas de la regresión de la spec 006 (2026-12-15), decididas por el dueño el 2026-12-16:
 *   A · un solo <h1> por página (el oculto de index.html pasó a ser contenido de partida de #root, que React reemplaza).
 *   C · al tocar «Perfiles» los perfiles se piden una sola vez.
 *   D · «Tu guía de inicio» se minimiza a un botón chico y se vuelve a abrir.
 * La B (rótulo «Pendiente de aprobación») la recorren A-publicar-y-pagar y ayudas/flujos.
 */

test('A: el HTML sin JavaScript trae el título, y la página viva tiene un solo <h1>', async ({ page }) => {
  const html = await (await page.request.get('/')).text();
  expect(html).toMatch(/<div id="root">[\s\S]*<h1[^>]*>DoApp - Plataforma Freelance Argentina/);
  expect(html).not.toMatch(/position:absolute;width:1px;height:1px[^"]*"[^>]*>\s*DoApp/);
  await page.goto('/');
  await expect(page.getByRole('tab', { name: /Perfiles/ }).or(page.getByRole('button', { name: /Perfiles/ })).first()).toBeVisible();
  await expect(page.locator('h1')).toHaveCount(1);
});

test('C: al tocar «Perfiles» se piden los perfiles una sola vez', async ({ page }) => {
  await page.goto('/');
  const pestana = page.getByRole('tab', { name: /Perfiles/ }).or(page.getByRole('button', { name: /Perfiles/ })).first();
  await expect(pestana).toBeVisible();
  // Que se calme la carga inicial (incluida la búsqueda con espera del primer render).
  await page.waitForTimeout(1200);
  const pedidos: string[] = [];
  page.on('request', (r) => { if (r.url().includes('/api/users/directory')) pedidos.push(r.url()); });
  await pestana.click();
  await page.waitForTimeout(1500); // más que la espera de 500 ms del buscador
  expect(pedidos).toHaveLength(1);
});

test('D: «Tu guía de inicio» se minimiza, sigue minimizada al volver y se vuelve a abrir', async ({ page }) => {
  const persona = Persona.nueva(page, 'guia006');
  await persona.darseDeAlta();
  await page.goto('/');
  const guia = page.getByTestId('guia-de-inicio');
  await expect(guia).toBeVisible();
  await page.getByTestId('minimizar-guia-de-inicio').click();
  await expect(guia).toBeHidden();
  const abrir = page.getByTestId('abrir-guia-de-inicio');
  await expect(abrir).toBeVisible();
  const caja = await abrir.boundingBox();
  expect(caja && caja.width <= 48 && caja.height <= 48).toBeTruthy();
  await page.reload();
  await expect(abrir).toBeVisible();
  await expect(guia).toBeHidden();
  await abrir.click();
  await expect(guia).toBeVisible();
  await expect(abrir).toBeHidden();
});
