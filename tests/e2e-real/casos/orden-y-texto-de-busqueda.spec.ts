import type { Page } from '@playwright/test';
import { test, expect } from '../ayudas/base';
import { consulta } from '../ayudas/base-de-datos';
import { Persona } from '../ayudas/personas';
import { administradorEn } from '../ayudas/flujos';

/**
 * Orden de los perfiles por cercanía, presupuesto y día, y texto buscado (decisiones del dueño, 2026-12-10), en un navegador real:
 *  - sin indicar nada, va primero la mejor puntuación; con «Cerca de mí» (ubicación concedida) va primero quien trabaja en esa zona, con su etiqueta «Trabaja en tu zona»;
 *  - nunca aparece una distancia en la pantalla;
 *  - lo que se escribe se guarda SOLO al confirmar la búsqueda (Enter), sin personas, y el dueño lo ve en «Qué se busca».
 */
const letras = (n: number) => Array.from(String(n), (d) => 'abcdefghij'[Number(d)]).join('');
const idDe = async (correo: string) => (await consulta<{ id: string }>('SELECT id FROM users WHERE lower(email) = lower($1)', [correo]))[0].id;
const sinDesborde = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

test('los perfiles se ordenan por cercanía, no muestran distancias y el texto buscado se guarda al confirmar @celular', async ({ page, otraPersona }, info) => {
  test.setTimeout(300_000);
  const marca = `orden${letras(Date.now())}`;

  // Dos electricistas con el mismo rubro: la mejor puntuación está lejos (Rosario) y la peor en Palermo.
  const alta = async (clave: string, rating: number, lat: number, lng: number) => {
    const p = Persona.nueva(await otraPersona(), clave);
    await p.darseDeAlta();
    const id = await idDe(p.correo);
    await consulta(
      "UPDATE users SET role = 'both', name = $2, profession = $3, work_categories = ARRAY['electricidad'], work_any_category = false, rating = $4, work_zones = $5::jsonb WHERE id = $1",
      [id, `Perfil ${clave}`, `Electricista ${marca}`, rating, JSON.stringify([{ name: 'zona', area: { tipo: 'radio', lat, lng, radiusKm: 5 } }])],
    );
    return id;
  };
  await alta('lejano', 4.9, -32.95, -60.64);
  await alta('cercano', 4.0, -34.58, -58.42);

  const tarjetas = page.getByTestId('tarjeta-de-perfil');
  const buscar = async (texto: string) => {
    const campo = page.getByPlaceholder('Buscar usuarios por nombre o @usuario...');
    await campo.fill(texto);
    await campo.press('Enter');
  };

  // Quien busca está en Palermo y concede la ubicación.
  await page.context().grantPermissions(['geolocation']);
  await page.context().setGeolocation({ latitude: -34.58, longitude: -58.42 });

  await page.goto('/?buscar=perfiles#trabajos');
  await expect(page.getByTestId('filtros-de-perfiles')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('orden-de-perfiles')).toBeVisible();

  // Sin indicar nada: la mejor puntuación primero y sin etiquetas de coincidencia.
  await buscar(marca);
  await expect(tarjetas).toHaveCount(2, { timeout: 20_000 });
  await expect(tarjetas.first()).toContainText('Perfil lejano');
  await expect(page.getByTestId('coincidencias-del-perfil')).toHaveCount(0);

  // «Cerca de mí»: primero quien trabaja en su zona, con su etiqueta; la lista dice por qué está ordenada así.
  await page.getByRole('button', { name: 'Cerca de mí' }).click();
  await expect(tarjetas.first()).toContainText('Perfil cercano', { timeout: 20_000 });
  await expect(tarjetas.first().getByTestId('coincidencias-del-perfil')).toContainText('Trabaja en tu zona');
  await expect(tarjetas.nth(1)).toContainText('Perfil lejano');
  await expect(tarjetas.nth(1).getByTestId('coincidencias-del-perfil')).toHaveCount(0);
  await expect(page.getByTestId('orden-de-los-perfiles')).toContainText('cercanía');

  // Ninguna distancia ni coordenada a la vista.
  const texto = await page.locator('body').innerText();
  expect(texto).not.toMatch(/\d+([.,]\d+)?\s?km\b/i);
  expect(texto).not.toMatch(/-34\.58|-32\.95|-60\.64/);
  expect(await sinDesborde(page)).toBe(true);
  await page.waitForTimeout(700); // que terminen las transiciones
  await page.screenshot({ path: info.outputPath('1-perfiles-por-cercania.png'), fullPage: false });

  // El texto buscado se guardó al confirmar (Enter) y NO se guardó lo que se iba escribiendo.
  await expect.poll(async () => (await consulta<{ total: number }>('SELECT total::int AS total FROM search_terms WHERE term = $1', [marca]))[0]?.total ?? 0, { timeout: 20_000 }).toBeGreaterThanOrEqual(1);
  const parciales = await consulta<{ term: string }>('SELECT term FROM search_terms WHERE term LIKE $1 AND term <> $2', [`${marca.slice(0, 8)}%`, marca]);
  expect(parciales).toEqual([]);
  const columnas = await consulta<{ column_name: string }>("SELECT column_name FROM information_schema.columns WHERE table_name = 'search_terms' ORDER BY column_name");
  expect(columnas.map((c) => c.column_name)).toEqual(['day', 'kind', 'term', 'total', 'without_results']);

  // El dueño lo ve en «Qué se busca» (no antes de tocar el botón) y un administrador común no lo puede leer.
  const duenio = await otraPersona();
  await administradorEn(duenio, 'owner');
  await duenio.goto('/admin/metricas');
  const caja = duenio.getByTestId('lo-mas-buscado');
  await caja.scrollIntoViewIfNeeded();
  await expect(caja.getByText(marca)).toHaveCount(0);
  await caja.getByRole('button', { name: 'Mostrar lo buscado' }).click();
  const fila = caja.getByRole('row').filter({ hasText: marca });
  await expect(fila).toBeVisible({ timeout: 20_000 });
  await expect(fila).toContainText('Perfiles');
  await duenio.waitForTimeout(700);
  await duenio.screenshot({ path: info.outputPath('2-que-se-busca.png'), fullPage: false });

  const admin = await otraPersona();
  await administradorEn(admin, 'admin');
  expect((await admin.request.get('/api/admin/metricas/busquedas')).status()).toBe(403);

  await consulta('DELETE FROM search_terms WHERE term = $1', [marca]);
});
