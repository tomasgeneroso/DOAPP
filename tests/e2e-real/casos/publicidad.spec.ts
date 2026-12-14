import type { Page } from '@playwright/test';
import { test, expect } from '../ayudas/base';
import { consulta } from '../ayudas/base-de-datos';
import { administradorEn } from '../ayudas/flujos';
import { Persona } from '../ayudas/personas';
import { TARJETA_REAL, pagarConTarjeta, totalEnMercadoPago } from '../ayudas/mercado-pago';
import { importeDe } from '../ayudas/trabajos';

/**
 * Publicidad de punta a punta (2026-11-29), con las dos partes en un navegador real: quien anuncia carga el aviso, el dueño lo aprueba, quien anuncia lo ve
 * cambiar sin recargar, lo paga en Mercado Pago, se publica y se ve en el inicio; el dueño lo saca de la web.
 */
const IMAGEN = '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600"><rect width="600" height="600" fill="#f59e0b"/><text x="300" y="320" font-size="56" text-anchor="middle" fill="#111827" font-family="sans-serif">Ferretería</text></svg>';
const URL_DE_LA_IMAGEN = 'https://imagenes.example.com/ferreteria.svg';
const conImagen = (page: Page) => page.route('https://imagenes.example.com/**', (r) => r.fulfill({ status: 200, contentType: 'image/svg+xml', body: IMAGEN }));
const capturar = async (page: Page, ruta: string) => {
  await page.waitForTimeout(700); // que terminen las transiciones
  await page.screenshot({ path: ruta, fullPage: true });
};

test('publicidad: cargar, aprobar, pagar, publicar y sacar de la web', async ({ page, otraPersona }, info) => {
  const sello = Date.now();
  const titulo = `Ferretería del barrio ${sello}`;
  await conImagen(page);

  // ── Sin sesión: precios y cómo entrar; el teléfono del pie sale del .env ──
  const visitante = await otraPersona();
  await visitante.goto('/publicidad');
  await expect(visitante.getByRole('heading', { name: 'Publicitá en DOAPP' })).toBeVisible();
  // El precio dice por cuánto tiempo es (pedido del dueño, 2026-12-11): por mes, por semana y por día, y el mes es lo más barato por día.
  await expect(visitante.getByTestId('precio-por-mes-model3')).toContainText('por mes (30 días)');
  await expect(visitante.getByTestId('precio-por-semana-model3')).toContainText('por semana (7 días)');
  await expect(visitante.getByTestId('precio-por-dia-model3')).toContainText('por día');
  await expect(visitante.getByText('+ IVA y costo de procesamiento').first()).toBeVisible();
  const cifra = async (id: string) => importeDe((await visitante.getByTestId(id).innerText()).split(' ')[0]);
  const [mes, semana, dia] = [await cifra('precio-por-mes-model3'), await cifra('precio-por-semana-model3'), await cifra('precio-por-dia-model3')];
  expect(mes / 30).toBeLessThan(semana / 7);
  expect(semana / 7).toBeLessThan(dia);
  await expect(visitante.getByRole('link', { name: 'Ingresar' }).first()).toBeVisible();
  await expect(visitante.getByTestId('telefono-de-contacto')).toHaveAttribute('href', 'tel:+541140000000');
  await expect(visitante.getByTestId('telefono-de-contacto')).toHaveText('+54 11 4000 0000');
  await capturar(visitante, info.outputPath('1-publicidad-sin-sesion.png'));

  // ── Quien anuncia llega desde el pie y carga su aviso ──
  const anunciante = Persona.nueva(page, 'anunciante');
  await anunciante.darseDeAlta();
  await page.goto('/');
  await page.locator('footer').getByRole('link', { name: 'Publicitá en DOAPP' }).click();
  await expect(page).toHaveURL(/\/publicidad$/);
  await page.getByRole('button', { name: 'Cargar un aviso' }).click();
  const formulario = page.getByTestId('formulario-de-aviso');
  await formulario.getByLabel('Título').fill(titulo);
  await formulario.getByRole('textbox', { name: 'Texto' }).fill('Todo para tu obra, envíos en el día.');
  await formulario.getByLabel('Dirección de la imagen (https)').fill(URL_DE_LA_IMAGEN);
  await formulario.getByLabel('A dónde lleva el aviso (https)').fill('https://example.com/ofertas');
  // Se puede pagar por día (hasta 4), por semana (hasta 3) o por mes (hasta 12); al cambiar de unidad se vuelve a 1.
  const unidad = formulario.getByTestId('unidad-del-aviso');
  const cuanto = formulario.getByLabel('Por cuánto tiempo');
  await unidad.selectOption('dia');
  await expect(cuanto.locator('option')).toHaveCount(4);
  await cuanto.selectOption('3');
  await expect(formulario.getByTestId('aclaracion-de-la-duracion')).toContainText('Elegiste 3 días.');
  await unidad.selectOption('semana');
  await expect(cuanto.locator('option')).toHaveCount(3);
  await expect(formulario.getByTestId('aclaracion-de-la-duracion')).toContainText('Elegiste 1 semana (7 días de aviso)');
  await unidad.selectOption('mes');
  await expect(cuanto.locator('option')).toHaveCount(12);
  await cuanto.selectOption('2');
  await expect(formulario.getByTestId('aclaracion-de-la-duracion')).toContainText('Elegiste 2 meses (60 días de aviso)');
  await expect(formulario.getByTestId('desglose-del-aviso')).toContainText('Costo de procesamiento');
  await capturar(page, info.outputPath('2-formulario.png'));
  await formulario.getByRole('button', { name: 'Enviar a revisión' }).click();
  const mio = page.getByTestId('mi-aviso').filter({ hasText: titulo });
  await expect(mio.getByTestId('estado-del-aviso')).toHaveText('En revisión');
  await expect(mio.getByRole('button', { name: 'Pagar' })).toHaveCount(0);

  // ── El dueño lo aprueba ──
  const delDueno = await otraPersona();
  await conImagen(delDueno);
  await administradorEn(delDueno, 'owner');
  await delDueno.goto('/admin/publicidad');
  const enElPanel = delDueno.getByTestId('aviso-publicitario').filter({ hasText: titulo });
  await expect(enElPanel.getByTestId('estado-del-aviso')).toHaveText('En revisión');
  await enElPanel.getByRole('button', { name: 'Aprobar' }).click();
  await expect(enElPanel.getByTestId('estado-del-aviso')).toHaveText('Aprobado, falta pagar');
  await capturar(delDueno, info.outputPath('3-panel-aprobado.png'));

  // ── Quien anuncia lo ve cambiar SIN recargar y paga ──
  await expect(mio.getByTestId('estado-del-aviso')).toHaveText('Aprobado, falta pagar', { timeout: 15_000 });
  await mio.getByRole('button', { name: 'Pagar' }).click();
  const desglose = mio.getByTestId('desglose-del-aviso');
  await expect(desglose).toContainText('Total');
  const total = importeDe((await desglose.locator('div').last().locator('dd').innerText()).trim());
  await capturar(page, info.outputPath('4-antes-de-pagar.png'));
  await mio.getByRole('button', { name: 'Ir a pagar con Mercado Pago' }).click();
  expect(await totalEnMercadoPago(page)).toBeCloseTo(total, 2);
  await pagarConTarjeta(page, TARJETA_REAL);
  await expect(page.getByTestId('pago-de-publicidad')).toBeVisible({ timeout: 30_000 });
  await capturar(page, info.outputPath('5-pago-recibido.png'));

  const [fila] = await consulta<{ status: string; payment_status: string; estado_del_pago: string; monto: string }>(
    'SELECT a.status, a.payment_status, p.status AS estado_del_pago, p.amount AS monto FROM advertisements a JOIN payments p ON p.id = a.payment_id WHERE a.title = $1',
    [titulo],
  );
  expect([fila.status, fila.payment_status, fila.estado_del_pago]).toEqual(['active', 'paid', 'completed']);
  expect(Number(fila.monto)).toBeCloseTo(total, 2);

  await page.getByTestId('pago-de-publicidad').getByRole('link', { name: 'Publicidad' }).click();
  await expect(mio.getByTestId('estado-del-aviso')).toHaveText('Publicado');
  await expect(mio.getByRole('button', { name: 'Pausar' })).toBeVisible();
  await expect(mio.getByRole('button', { name: 'Eliminar' })).toHaveCount(0);
  await capturar(page, info.outputPath('6-publicado.png'));

  // ── Se ve en el inicio (con pocos o muchos trabajos) ──
  await page.goto('/');
  const enElInicio = page.getByRole('button', { name: new RegExp(titulo) });
  await expect(enElInicio).toBeVisible({ timeout: 15_000 });
  // El inicio vuelve a pedir la lista y dibuja las tarjetas de nuevo: la tarjeta puede reemplazarse justo mientras se la usa, así que se reintenta.
  await expect(async () => { await enElInicio.scrollIntoViewIfNeeded({ timeout: 2_000 }); }).toPass({ timeout: 20_000 });
  await page.waitForTimeout(3_000);
  await expect(enElInicio).toBeVisible(); // sigue ahí cuando la lista termina de cargar
  await capturar(page, info.outputPath('7-en-el-inicio.png'));
  // Una visita es UNA vista, aunque la tarjeta se haya dibujado varias veces.
  const vistas = async () => Number((await consulta<{ impressions: number }>('SELECT impressions FROM advertisements WHERE title = $1', [titulo]))[0].impressions);
  expect(await vistas()).toBe(1);

  // ── El dueño lo saca de la web: la plata no se toca y el panel lo recuerda ──
  await delDueno.goto('/admin/publicidad');
  await expect(enElPanel.getByTestId('estado-del-aviso')).toHaveText('Publicado');
  await expect(enElPanel.getByRole('button', { name: 'Eliminar' })).toHaveCount(0);
  await enElPanel.getByRole('button', { name: 'Sacar de la web' }).click();
  await enElPanel.getByLabel('Motivo del rechazo').fill('La oferta ya no existe');
  await enElPanel.getByRole('button', { name: 'Confirmar rechazo' }).click();
  await expect(enElPanel.getByTestId('pago-sin-devolver')).toContainText('su pago sigue cobrado');
  await capturar(delDueno, info.outputPath('8-panel-fuera-de-la-web.png'));

  await page.goto('/publicidad');
  await expect(mio.getByTestId('estado-del-aviso')).toHaveText('Rechazado');
  await expect(mio).toContainText('La oferta ya no existe');
  await page.setViewportSize({ width: 390, height: 844 });
  await capturar(page, info.outputPath('9-celular.png'));
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await page.evaluate(() => document.documentElement.classList.add('dark'));
  await capturar(page, info.outputPath('10-celular-oscuro.png'));
});

test('promoción de perfil reservada sin pagar: no se aprueba en el panel y quien reservó ve qué le falta', async ({ page, otraPersona }, info) => {
  // Pedido del dueño (2026-12-07): «puedo aceptar una publicidad a pesar de que no esté el pago realizado» y «no veo la publicidad de perfiles en el feed».
  const reserva = Persona.nueva(page, 'reserva');
  await reserva.darseDeAlta();
  const [{ id }] = await consulta<{ id: string }>('SELECT id FROM users WHERE lower(email) = lower($1)', [reserva.correo]);
  // Lo mismo que deja «Reservar» (routes/profilePromotion.ts): un día pendiente, sin pagar y sin aprobar.
  await consulta(
    `INSERT INTO advertisements (id, advertiser_id, ad_type, title, description, status, payment_status, is_approved, price_per_day, total_price, start_date, end_date, impressions, clicks, created_at, updated_at)
     VALUES (gen_random_uuid(), $1, 'profile', $2, 'Promoción de perfil', 'pending', 'pending', false, 1000, 1000, now() + interval '1 day', now() + interval '2 days', 0, 0, now(), now())`,
    [id, reserva.datos.nombre],
  );

  // ── Quien reservó: el inicio le dice que falta pagar y adónde ir ──
  await page.goto('/');
  const aviso = page.getByTestId('promocion-sin-pagar');
  await expect(aviso).toBeVisible({ timeout: 30_000 });
  await expect(aviso).toContainText('Reservaste 1 día de promoción de tu perfil');
  await expect(page.getByTestId('mi-promocion-en-el-muro')).toHaveCount(0);
  await aviso.getByRole('link', { name: 'Pagar mis días' }).click();
  await expect(page).toHaveURL(/\/settings\?tab=promotion/);
  await capturar(page, info.outputPath('11-promocion-sin-pagar.png'));

  // ── El dueño: «Reservado, falta pagar», sin «Aprobar» ──
  const delDueno = await otraPersona();
  await administradorEn(delDueno, 'owner');
  await delDueno.goto('/admin/publicidad');
  const fila = delDueno.getByTestId('aviso-publicitario').filter({ hasText: reserva.datos.nombre });
  await expect(fila.getByTestId('estado-del-aviso')).toHaveText('Reservado, falta pagar', { timeout: 30_000 });
  await expect(fila.getByRole('button', { name: 'Aprobar' })).toHaveCount(0);
  await capturar(delDueno, info.outputPath('12-panel-reservado-sin-pagar.png'));
});
