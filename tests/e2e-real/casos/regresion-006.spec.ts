import type { Page } from '@playwright/test';
import { test, expect } from '../ayudas/base';
import { consulta } from '../ayudas/base-de-datos';
import { administradorEn } from '../ayudas/flujos';
import { Persona } from '../ayudas/personas';

/**
 * Regresión de la especificación 006 (informe UX/UI mobile-first del 2026-12-05) sobre lo que staging corre en `1c3c5fa`, con personas de verdad:
 * lo que la lista «Qué volver a probar en staging» pedía y la suite todavía no recorría en un navegador.
 */
const idDe = async (correo: string) => (await consulta<{ id: string }>('SELECT id FROM users WHERE lower(email) = lower($1)', [correo]))[0].id;
const anchoDelDocumento = (p: Page) => p.evaluate(() => document.documentElement.scrollWidth);

/** Un trabajo pagado que empieza dentro de `minutos` (negativos: ya empezó), en el estado que se pida. */
async function trabajo(clienteId: string, titulo: string, minutos: number, estado = 'open'): Promise<string> {
  const [{ id }] = await consulta<{ id: string }>(
    `INSERT INTO jobs (id, title, summary, description, price, category, location, start_date, end_date, client_id, status, selected_workers, max_workers, publication_paid, created_at, updated_at)
     VALUES (gen_random_uuid(), $1, 'Resumen de prueba', 'Descripción de un trabajo de prueba.', 20000, 'Reparaciones', 'Corrientes',
       now() + make_interval(mins => $3::int), now() + make_interval(mins => $3::int + 120), $2, $4, ARRAY[]::uuid[], 1, true, now(), now()) RETURNING id`,
    [titulo, clienteId, minutos, estado],
  );
  return id;
}

test('H10: al cerrar Notificaciones con Escape el foco vuelve al botón «Notificaciones»', async ({ page }) => {
  const persona = Persona.nueva(page, 'avisos');
  await persona.darseDeAlta();
  await page.goto('/');
  const boton = page.getByRole('button', { name: 'Notificaciones' }).first();
  await boton.click();
  await expect(boton).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Escape');
  await expect(boton).toHaveAttribute('aria-expanded', 'false');
  await expect(boton).toBeFocused();
  // Con el teclado: abrir con Enter, cerrar con Escape, el foco no se pierde en el body.
  await page.keyboard.press('Enter');
  await expect(boton).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Escape');
  await expect(boton).toBeFocused();
});

test('H1: la cabecera con sesión entra en 320, 390 y 1440 px y el menú de usuario se maneja con el teclado', async ({ page }, info) => {
  const persona = Persona.nueva(page, 'cabecera');
  await persona.darseDeAlta();
  for (const ancho of [320, 390, 1440]) {
    await page.setViewportSize({ width: ancho, height: 800 });
    await page.goto('/');
    await page.waitForLoadState('networkidle');
    expect(await anchoDelDocumento(page), `documento a ${ancho} px`).toBeLessThanOrEqual(ancho);
    const menu = page.getByRole('button', { name: 'Menú de usuario' });
    await menu.focus();
    await page.keyboard.press('Enter');
    await expect(menu).toHaveAttribute('aria-expanded', 'true');
    const items = page.getByRole('menuitem');
    await expect(items.first()).toBeFocused();
    // El desplegable no se sale de la pantalla.
    const caja = await page.getByRole('menu').first().boundingBox();
    expect(caja && caja.x >= 0 && caja.x + caja.width <= ancho + 0.5, `menú dentro de ${ancho} px: ${JSON.stringify(caja)}`).toBeTruthy();
    await page.keyboard.press('ArrowDown');
    await expect(items.nth(1)).toBeFocused();
    await page.keyboard.press('End');
    await expect(items.last()).toBeFocused();
    await page.keyboard.press('Home');
    await expect(items.first()).toBeFocused();
    await page.screenshot({ path: info.outputPath(`cabecera-${ancho}.png`) });
    await page.keyboard.press('Escape');
    await expect(menu).toHaveAttribute('aria-expanded', 'false');
    await expect(menu).toBeFocused();
  }
});

test('H16: una publicación en revisión la ve sólo quien la publicó; otra persona y quien no entró reciben «no encontrado»', async ({ page, otraPersona, browser }) => {
  const cliente = Persona.nueva(page, 'revision');
  await cliente.darseDeAlta();
  const otra = await otraPersona();
  const curioso = Persona.nueva(otra, 'curioso');
  await curioso.darseDeAlta();
  const clienteId = await idDe(cliente.correo);

  for (const estado of ['draft', 'pending_payment', 'pending_approval']) {
    const jobId = await trabajo(clienteId, `[PRUEBA] En ${estado} ${Date.now()}`, 60 * 48, estado);
    const delDueno = await page.request.get(`/api/jobs/${jobId}`);
    expect(delDueno.status(), `el dueño ve su publicación en ${estado}`).toBe(200);
    const deOtro = await otra.request.get(`/api/jobs/${jobId}`);
    expect(deOtro.status(), `otra persona, ${estado}`).toBe(404);
    expect((await deOtro.json()).code).toBe('TRABAJO_NO_PUBLICADO');
    const anonimo = await browser.newContext({ ignoreHTTPSErrors: true, baseURL: page.url().replace(/(https:\/\/[^/]+).*/, '$1') });
    expect((await anonimo.request.get(`/api/jobs/${jobId}`)).status(), `sin sesión, ${estado}`).toBe(404);
    await anonimo.close();
    // En pantalla, la otra persona ve «no encontrado», no el contenido.
    await otra.goto(`/jobs/${jobId}`);
    await expect(otra.getByText(/no encontrad/i).first()).toBeVisible({ timeout: 20_000 });
    await expect(otra.getByText('Descripción de un trabajo de prueba.')).toHaveCount(0);
  }
});

test('H17: postularse a un trabajo cuya hora de inicio ya pasó responde 409 y la ficha no ofrece postularse', async ({ page, otraPersona }) => {
  const cliente = Persona.nueva(page, 'tarde');
  await cliente.darseDeAlta();
  const otra = await otraPersona();
  const trabaja = Persona.nueva(otra, 'llegatarde');
  await trabaja.darseDeAlta();
  const jobId = await trabajo(await idDe(cliente.correo), `[PRUEBA] Ya empezó ${Date.now()}`, -30);

  const r = await otra.request.post('/api/proposals', { data: { job: jobId, coverLetter: 'Puedo hacerlo.', proposedPrice: 20000, estimatedDuration: 1 } });
  expect(r.status(), await r.text()).toBe(409);
  expect((await r.json()).code).toBe('HORA_DE_INICIO_PASADA');
  expect((await consulta('SELECT id FROM proposals WHERE job_id = $1', [jobId])).length).toBe(0);

  await otra.goto(`/jobs/${jobId}`);
  await otra.waitForLoadState('networkidle');
  await expect(otra.getByRole('button', { name: 'Postularme al trabajo' })).toHaveCount(0);
});

test('H22: admin → Publicaciones no desborda a 320 ni a 390 px', async ({ page }, info) => {
  await administradorEn(page, 'admin');
  for (const ancho of [320, 390]) {
    await page.setViewportSize({ width: ancho, height: 800 });
    await page.goto('/admin/jobs');
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(500);
    await page.screenshot({ path: info.outputPath(`admin-publicaciones-${ancho}.png`) });
    expect(await anchoDelDocumento(page), `documento a ${ancho} px`).toBeLessThanOrEqual(ancho);
  }
});
