import { test, expect } from '../ayudas/base';
import { clienteQueLlegaAlPago, publicarYLlegarAlPago } from '../ayudas/flujos';
import { completarYaPague, elegirTransferencia } from '../ayudas/transferencia';

/**
 * Hallazgo del dueño en staging (2026-12-23): «si voy a pagar con MP, no lo hago, vuelvo y quiero pagar por transferencia, se bloquea en
 * procesando». Al ir a Mercado Pago la página deja puestos el candado y el «Procesando» (se está yendo); al volver con «Atrás» el navegador la
 * devuelve tal como quedó, y quedaba trabada.
 *
 * Playwright apaga la caché de «Atrás» de Chromium; los navegadores de verdad la usan. Acá se enciende, para volver como vuelve la persona.
 */
test.use({
  launchOptions: {
    // La configuración local apunta al Chromium instalado; acá hay que repetirlo porque `launchOptions` se reemplaza entero.
    ...(process.env.E2E_CHROMIUM ? { executablePath: process.env.E2E_CHROMIUM } : {}),
    ignoreDefaultArgs: ['--disable-back-forward-cache'],
  },
});

test('Mercado Pago: ir a pagar, volver con «Atrás» sin pagar y pagar por transferencia no queda en «Procesando»', async ({ page }) => {
  await clienteQueLlegaAlPago(page);
  await publicarYLlegarAlPago(page);
  // Anota si el navegador devolvió la página guardada (back/forward cache) al volver.
  await page.addInitScript(() => window.addEventListener('pageshow', (e) => { (window as any).__restaurada = (e as PageTransitionEvent).persisted; }));
  await page.reload();
  await page.getByRole('button', { name: /Mercado\s*Pago/ }).first().click();
  await page.getByRole('button', { name: 'Completar pago' }).click();
  await expect(page.getByText('Gemelo de pruebas de Mercado Pago')).toBeVisible({ timeout: 30_000 });

  // No paga: vuelve con «Atrás».
  await page.goBack({ waitUntil: 'commit' }); // restaurada de la caché no vuelve a dispararse «load»
  await expect(page).toHaveURL(/\/payment/);
  expect(await page.evaluate(() => (window as any).__restaurada)).toBe(true); // volvió como la deja el navegador de verdad

  await elegirTransferencia(page);
  await completarYaPague(page);
  await page.getByRole('button', { name: 'Completar pago' }).click();
  await expect(page).toHaveURL(/\/my-jobs/, { timeout: 30_000 });
});
