import type { Page } from '@playwright/test';
import { test, expect } from '../ayudas/base';
import { consulta } from '../ayudas/base-de-datos';
import { Persona } from '../ayudas/personas';

/**
 * Pedidos del dueño del 2026-12-10, en un navegador real:
 *  - `/profesionales?rubro=limpieza` no existe como página: lleva directo al buscador del inicio, ya en «Perfiles» y con el rubro puesto; los rubros de la portada
 *    y «Ver perfiles» van al mismo lugar;
 *  - «Dónde trabaja» en el perfil es desplegable (nace cerrado con un resumen) y el aviso «¿Tu trabajo es en otra zona?…» está en el botoncito «i», no en un renglón;
 *  - la biografía y el horario usan la misma ficha, sin el contorno blanco del navegador al tocarlas, en claro y en oscuro.
 */
const capturar = async (page: Page, ruta: string) => {
  await page.waitForTimeout(700); // que terminen las transiciones
  await page.screenshot({ path: ruta, fullPage: false });
};
const idDe = async (correo: string) => (await consulta<{ id: string }>('SELECT id FROM users WHERE lower(email) = lower($1)', [correo]))[0].id;

test('/profesionales no es una página: lleva al buscador del inicio con «Perfiles» y el rubro', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/profesionales?rubro=limpieza');
  await expect(page).toHaveURL(/\/\?buscar=perfiles&rubro=limpieza#trabajos$/, { timeout: 20_000 });
  const filtros = page.getByTestId('filtros-de-perfiles');
  await expect(filtros).toBeVisible({ timeout: 20_000 });
  await expect(filtros.locator('select').nth(1)).toHaveValue('limpieza');
  await expect(page.getByTestId('lista-de-perfiles').or(page.getByTestId('sin-perfiles'))).toBeVisible({ timeout: 20_000 });

  // Un rubro que no existe se ignora (no rompe nada): perfiles de todos los rubros.
  await page.goto('/profesionales?rubro=inventado');
  await expect(page).toHaveURL(/\/\?buscar=perfiles#trabajos$/, { timeout: 20_000 });
  await expect(page.getByTestId('filtros-de-perfiles').locator('select').nth(1)).toHaveValue('');

  // Sin rubro: «Perfiles» a secas.
  await page.goto('/profesionales');
  await expect(page).toHaveURL(/\/\?buscar=perfiles#trabajos$/, { timeout: 20_000 });
  await expect(page.getByTestId('filtros-de-perfiles')).toBeVisible();
});

test('la portada manda cada rubro y «Ver perfiles» al buscador del inicio, y el resultado muestra a quien trabaja en ese rubro', async ({ page, otraPersona }, info) => {
  test.setTimeout(240_000);
  // Alguien que trabaja en limpieza y se deja encontrar.
  const ana = Persona.nueva(await otraPersona(), 'limpia');
  await ana.darseDeAlta();
  const id = await idDe(ana.correo);
  await consulta("UPDATE users SET role = 'both', profession = 'Limpieza de hogares', work_categories = ARRAY['limpieza'], work_any_category = false WHERE id = $1", [id]);

  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible({ timeout: 20_000 });
  const rubros = page.getByTestId('rubros-de-la-portada');
  await rubros.scrollIntoViewIfNeeded();
  const enlaces = rubros.getByRole('link');
  expect(await enlaces.count()).toBeGreaterThan(3);
  for (let i = 0; i < Math.min(await enlaces.count(), 4); i += 1) {
    expect(await enlaces.nth(i).getAttribute('href')).toMatch(/^\/\?buscar=perfiles&rubro=[a-z_]+#trabajos$/);
  }
  const verPerfiles = page.getByRole('link', { name: 'Ver perfiles' });
  await expect(verPerfiles).toHaveAttribute('href', '/?buscar=perfiles#trabajos');

  // Tocar «Limpieza» abre el buscador en perfiles de limpieza, sin salir de la página, y aparece quien trabaja ahí.
  await rubros.getByRole('link', { name: /Limpieza/ }).first().click();
  await expect(page).toHaveURL(/\/\?buscar=perfiles&rubro=limpieza#trabajos$/);
  await expect(page.getByTestId('filtros-de-perfiles').locator('select').nth(1)).toHaveValue('limpieza', { timeout: 20_000 });
  await expect(page.getByTestId('lista-de-perfiles')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('tarjeta-de-perfil').filter({ hasText: 'Limpieza de hogares' }).first()).toBeVisible();
  await capturar(page, info.outputPath('00-buscador-de-perfiles-con-rubro.png'));
});

test('perfil: «Dónde trabaja» se despliega, el aviso de otra zona va en la «i» y las fichas se ven bien en claro y oscuro', async ({ page }, info) => {
  test.setTimeout(240_000);
  const ana = Persona.nueva(page, 'fichas');
  await ana.darseDeAlta();
  const id = await idDe(ana.correo);
  await consulta(
    "UPDATE users SET role = 'both', bio = 'Plomero con 10 años de experiencia en Rosario y alrededores.', address = jsonb_build_object('city', 'Rosario'), work_radius_km = 15, work_categories = ARRAY['plomeria'], work_any_category = false WHERE id = $1",
    [id],
  );
  await page.goto(`/profile/${id}`);

  // Dónde trabaja: cerrado con el resumen; el texto largo y el aviso no están a la vista.
  const zona = page.getByTestId('donde-trabaja');
  await expect(zona).toBeVisible({ timeout: 20_000 });
  const abrirZona = page.getByTestId('abrir-donde-trabaja');
  await expect(abrirZona).toHaveAttribute('aria-expanded', 'false');
  await expect(abrirZona).toContainText('Rosario');
  await expect(abrirZona).toContainText('hasta 15 km');
  await expect(zona).not.toContainText('puede trabajar en');
  await expect(page.getByText('¿Tu trabajo es en otra zona?', { exact: false })).toHaveCount(0);

  // Abierto: cuenta dónde trabaja y trae la «i»; el aviso sale al pasar el mouse (no es un renglón fijo).
  await abrirZona.click();
  await expect(abrirZona).toHaveAttribute('aria-expanded', 'true');
  await expect(zona).toContainText('puede trabajar en');
  await expect(zona).toContainText('Rosario');
  await expect(page.getByText('¿Tu trabajo es en otra zona?', { exact: false })).toHaveCount(0);
  await zona.getByTestId('info-icono').hover();
  await expect(page.getByRole('tooltip')).toContainText('¿Tu trabajo es en otra zona?');
  await page.mouse.move(0, 0);
  await expect(page.getByRole('tooltip')).toHaveCount(0);

  // La biografía: misma ficha; al tocarla no queda un contorno blanco del navegador.
  const bio = page.getByTestId('biografia-desplegar');
  await bio.click();
  await expect(page.getByTestId('biografia-contenido')).toContainText('Plomero con 10 años');
  const contorno = await bio.evaluate((el) => {
    const e = getComputedStyle(el);
    return { estilo: e.outlineStyle, ancho: e.outlineWidth, color: e.outlineColor };
  });
  // Tailwind (`focus:outline-none`) deja un contorno TRANSPARENTE de 2 px: no se ve, que es lo que importa.
  expect(contorno.estilo === 'none' || contorno.ancho === '0px' || contorno.color === 'rgba(0, 0, 0, 0)' || contorno.color === 'transparent', JSON.stringify(contorno)).toBe(true);
  await page.mouse.move(0, 0);
  await capturar(page, info.outputPath('01-fichas-del-perfil-claro.png'));
  await page.evaluate(() => document.documentElement.classList.add('dark'));
  await capturar(page, info.outputPath('02-fichas-del-perfil-oscuro.png'));
  await page.setViewportSize({ width: 390, height: 844 });
  await capturar(page, info.outputPath('03-fichas-del-perfil-celular-oscuro.png'));
});
