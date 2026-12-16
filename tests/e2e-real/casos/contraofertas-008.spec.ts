import { test, expect } from '../ayudas/base';
import { consulta } from '../ayudas/base-de-datos';
import { clienteQueLlegaAlPago, publicarYLlegarAlPago } from '../ayudas/flujos';
import { trabajoDePrueba } from '../ayudas/trabajos';

/**
 * Spec 008 · «Acepta contraofertas: sí/no».
 * Criterio 4: la opción se elige al crear; lo elegido se guarda y se ve igual al editar.
 */
test.describe('008 · acepta contraofertas', () => {
  test('T4 · crear con «no»: se guarda en no y al editar la casilla sigue desmarcada', async ({ page }) => {
    await clienteQueLlegaAlPago(page);
    const { datos, jobId } = await publicarYLlegarAlPago(page, trabajoDePrueba({ aceptaContraofertas: false }));

    const filas = await consulta<{ allow_counter_offers: boolean }>('SELECT allow_counter_offers FROM jobs WHERE id = $1', [jobId]);
    expect(filas).toEqual([{ allow_counter_offers: false }]);

    await page.goto(`/jobs/${jobId}/edit`);
    // La pantalla de edición carga el trabajo (su título) y recién ahí se mira la casilla.
    await expect(page.locator('input[value="' + datos.titulo + '"]')).toBeVisible({ timeout: 15_000 });
    const casilla = page.getByRole('checkbox', { name: /Acepta contraofertas/ });
    await expect(casilla).toBeVisible();
    await expect(casilla).not.toBeChecked();
  });

  test('T4 · por defecto (C2) se crea aceptando contraofertas', async ({ page }) => {
    await clienteQueLlegaAlPago(page);
    const { jobId } = await publicarYLlegarAlPago(page, trabajoDePrueba());
    const filas = await consulta<{ allow_counter_offers: boolean }>('SELECT allow_counter_offers FROM jobs WHERE id = $1', [jobId]);
    expect(filas).toEqual([{ allow_counter_offers: true }]);
  });

});
