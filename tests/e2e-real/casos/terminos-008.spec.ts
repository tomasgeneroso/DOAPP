import { test, expect } from '../ayudas/base';

/**
 * Spec 008, T16 (criterio 15): los Términos publicados ya no tienen «a cotizar» ni la sección 19; el 6.4, el 7.9 y el 7.12 dicen lo de hoy, y la sección 6 va del 6.1 al 6.8 sin huecos.
 */
test('T16 · los Términos sin «a cotizar» ni sección 19, con el 6.4, el 7.9 y el 7.12 nuevos @celular', async ({ page }) => {
  // En el entorno de pruebas /legal/… va por el proxy al servidor (por los PDF): se llega navegando dentro de la web, como desde el pie de página.
  await page.goto('/');
  await page.evaluate(() => {
    window.history.pushState({}, '', '/legal/terminos-y-condiciones');
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  const cuerpo = page.locator('main');
  await expect(cuerpo.getByText(/Toda publicación indica un monto/)).toBeVisible();
  // El 6.6 viejo se borró y los siguientes se corrieron: la sección 6 termina en el 6.8 (presupuesto).
  await expect(cuerpo.getByText(/^6\.6\. Reseñas y puntuación/)).toBeVisible();
  await expect(cuerpo.getByText(/^6\.7\. Fotos de los trabajos/)).toBeVisible();
  await expect(cuerpo.getByText(/^6\.8\. Cambio de presupuesto/)).toBeVisible();
  // Spec 009, T26: el 7.9 y el 7.12 nuevos (todo al saldo, retiro con su costo, una sola fecha y conducta limpia).
  await expect(cuerpo.getByText(/se acredita en el saldo de la cuenta/).first()).toBeVisible();
  await expect(cuerpo.getByText(/a una cuenta de Mercado Pago, sin costo/).first()).toBeVisible();
  await expect(cuerpo.getByText(/una única fecha/).first()).toBeVisible();
  await expect(cuerpo.getByText(/Conducta limpia:/).first()).toBeVisible();
  await expect(cuerpo.getByText(/28 de Diciembre de 2026/)).toBeVisible();
  const texto = await cuerpo.innerText();
  expect(texto).not.toMatch(/a cotizar|pago al terminar|Trabajos sin protección de pago|Sin contenido|^6\.9\.|elige entre dos vías|transferencia efectiva al Trabajador/im);
});
