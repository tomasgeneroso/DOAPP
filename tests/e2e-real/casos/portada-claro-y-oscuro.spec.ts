import type { Page } from '@playwright/test';
import { test, expect } from '../ayudas/base';

/**
 * La portada con modo claro y oscuro (pedido del dueño, 2026-12-10: «habilitar modo oscuro o claro para el home» y «mantener ese nuevo diseño
 * consistentemente en toda la app»), en un navegador real y sin sesión:
 *  - la primera visita sigue la preferencia del sistema (no se fuerza el oscuro) y el botón de la cabecera cambia el modo;
 *  - el modo elegido se recuerda al recargar;
 *  - se sacaron «Tu tranquilidad…», «¿Por qué no arreglarlo por WhatsApp?» y «Tu próxima solución…»; siguen la ventaja de lanzamiento y las preguntas;
 *  - en cada modo y en cada ancho (320, 390 y 1440) nada se sale de la pantalla y los textos principales se leen (contraste mínimo 4.5:1).
 */
const ANCHOS = [320, 390, 1440] as const;

const capturar = async (page: Page, ruta: string) => {
  await page.waitForTimeout(700); // que terminen las transiciones
  await page.screenshot({ path: ruta, fullPage: true });
};

/** Contraste (WCAG) entre el texto de un elemento y el primer fondo opaco que lo cubre; null si no se pudo medir (fondo con degradado o imagen). */
async function contrasteDe(page: Page, selector: string): Promise<number | null> {
  return page.locator(selector).first().evaluate((el) => {
    const analizar = (c: string): [number, number, number, number] | null => {
      const m = c.match(/rgba?\(([^)]+)\)/);
      if (!m) return null;
      const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
      return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1];
    };
    const luz = ([r, g, b]: number[]) => {
      const f = (v: number) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4); };
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    const texto = analizar(getComputedStyle(el).color);
    let nodo: Element | null = el;
    let fondo: [number, number, number, number] | null = null;
    while (nodo) {
      const estilo = getComputedStyle(nodo);
      if (estilo.backgroundImage !== 'none') return null;
      const c = analizar(estilo.backgroundColor);
      if (c && c[3] >= 0.95) { fondo = c; break; }
      nodo = nodo.parentElement;
    }
    if (!texto || !fondo) return null;
    const a = luz(texto);
    const b = luz(fondo);
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  });
}

async function sinDesborde(page: Page): Promise<boolean> {
  return page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
}

const esOscuro = (page: Page) => page.evaluate(() => document.documentElement.classList.contains('dark'));

test('portada: primera visita según el sistema, botón de modo, modo recordado y sin las tres secciones sacadas', async ({ page }, info) => {
  test.setTimeout(120_000);
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible({ timeout: 20_000 });

  // Sistema claro → portada clara (no se fuerza el oscuro).
  expect(await esOscuro(page)).toBe(false);
  const boton = page.getByTestId('modo-claro-oscuro');
  await expect(boton).toBeVisible();
  await expect(boton).toHaveAttribute('aria-pressed', 'false');

  // Lo que se sacó no está; lo que sigue, sí.
  for (const frase of ['Tu tranquilidad', '¿Por qué no arreglarlo por WhatsApp?', 'Tu próxima solución o tu próxima oportunidad puede empezar acá']) {
    await expect(page.getByText(frase, { exact: false })).toHaveCount(0);
  }
  await expect(page.getByRole('heading', { name: 'Empezá con una ventaja.' })).toBeVisible();
  await expect(page.getByTestId('oferta-de-lanzamiento')).toContainText('a partir del fin de la beta');
  await expect(page.getByRole('heading', { name: /preguntas frecuentes/i }).first()).toBeVisible();

  // Un toque y pasa a oscuro; recargar lo recuerda; otro toque y vuelve.
  await boton.click();
  await expect(boton).toHaveAttribute('aria-pressed', 'true');
  expect(await esOscuro(page)).toBe(true);
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible({ timeout: 20_000 });
  expect(await esOscuro(page)).toBe(true);
  await page.getByTestId('modo-claro-oscuro').click();
  expect(await esOscuro(page)).toBe(false);
  await capturar(page, info.outputPath('00-portada-vuelve-a-claro.png'));
});

test('portada: un sistema oscuro abre la portada oscura', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible({ timeout: 20_000 });
  expect(await esOscuro(page)).toBe(true);
  await expect(page.getByTestId('modo-claro-oscuro')).toHaveAttribute('aria-pressed', 'true');
});

for (const modo of ['claro', 'oscuro'] as const) {
  for (const ancho of ANCHOS) {
    test(`portada ${modo} a ${ancho} px: nada se sale de la pantalla y los textos principales se leen`, async ({ page }, info) => {
      test.setTimeout(120_000);
      await page.emulateMedia({ colorScheme: modo === 'oscuro' ? 'dark' : 'light' });
      await page.setViewportSize({ width: ancho, height: ancho >= 1000 ? 900 : 800 });
      await page.goto('/');
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible({ timeout: 20_000 });
      expect(await esOscuro(page)).toBe(modo === 'oscuro');

      expect(await sinDesborde(page)).toBe(true);

      // Texto principal de cada bloque: contraste mínimo de lectura (si el fondo es un degradado no se puede medir y se mira en la captura).
      for (const selector of ['h1', '#titulo-ventaja', 'main h2', 'footer a', 'p:has-text("Transferencia bancaria")', 'p:has-text("CVU o CBU")', 'p:has-text("Primeras 2.000")', 'summary']) {
        const contraste = await contrasteDe(page, selector);
        if (contraste !== null) expect([selector, contraste >= 4.5]).toEqual([selector, true]);
        else info.annotations.push({ type: 'sin-medir', description: selector });
      }

      // El botón principal de la ventaja lleva texto oscuro sobre naranja en los dos modos.
      const boton = page.getByRole('link', { name: 'Crear cuenta gratis' }).last();
      await boton.scrollIntoViewIfNeeded();
      const colores = await boton.evaluate((el) => ({ fondo: getComputedStyle(el).backgroundColor, texto: getComputedStyle(el).color }));
      expect(colores.fondo).toBe('rgb(247, 123, 25)');
      expect(colores.texto).toBe('rgb(11, 20, 35)');

      await capturar(page, info.outputPath(`01-portada-${modo}-${ancho}.png`));
    });
  }
}
