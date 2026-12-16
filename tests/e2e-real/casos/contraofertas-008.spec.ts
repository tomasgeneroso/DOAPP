import { test, expect } from '../ayudas/base';
import { consulta } from '../ayudas/base-de-datos';
import { clienteQueLlegaAlPago, publicarYLlegarAlPago } from '../ayudas/flujos';
import { trabajoDePrueba } from '../ayudas/trabajos';
import { Persona } from '../ayudas/personas';
import { idDeLaCuenta, trabajoAbierto } from '../ayudas/trabajos-de-prueba';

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

  test('T5 · el filtro «Acepta contraofertas» de la búsqueda deja solo las que dicen sí', async ({ page, otraPersona }) => {
    // Las publica otra persona: quien busca no es la dueña (si no, las vería también en «Tu trabajo»).
    const cliente = Persona.nueva(await otraPersona(), 'cliente');
    await cliente.darseDeAlta();
    const clienteId = await idDeLaCuenta(cliente.correo);
    const marca = `contra${Date.now().toString(36)}`;
    const conSi = await trabajoAbierto({ titulo: `Acepta ${marca}`, clienteId });
    const conNo = await trabajoAbierto({ titulo: `No acepta ${marca}`, clienteId });
    await consulta('UPDATE jobs SET allow_counter_offers = (id = $1) WHERE id IN ($1, $2)', [conSi, conNo]);

    await page.goto('/');
    const campo = page.getByPlaceholder(/Buscar por título/i);
    await campo.fill(marca);
    await campo.press('Enter');
    await expect(page.getByRole('heading', { name: `No acepta ${marca}`, exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole('heading', { name: `Acepta ${marca}`, exact: true })).toBeVisible();

    await page.getByTitle(/^Filtrá por/).click();
    await page.getByRole('checkbox', { name: 'Acepta contraofertas' }).check();
    await expect(page.getByRole('heading', { name: `No acepta ${marca}`, exact: true })).toHaveCount(0, { timeout: 20_000 });
    await expect(page.getByRole('heading', { name: `Acepta ${marca}`, exact: true })).toBeVisible();

    await page.getByRole('checkbox', { name: 'Acepta contraofertas' }).uncheck();
    await expect(page.getByRole('heading', { name: `No acepta ${marca}`, exact: true })).toBeVisible({ timeout: 20_000 });
  });
});
