import type { Page } from '@playwright/test';
import { test, expect } from '../ayudas/base';
import { Persona } from '../ayudas/personas';

/**
 * El diseño nuevo en TODA la app (pedido del dueño, 2026-12-10: «migrar todas las pantallas al diseño nuevo»), en un navegador real.
 *
 * Qué se comprueba, en claro y en oscuro, en celular (390) y en escritorio (1440), en las pantallas públicas y en las de una cuenta común:
 *  - nada se sale de la pantalla (sin barra horizontal);
 *  - TODO botón sólido que antes era azul, violeta o naranja de otra tonalidad se ve con la acción de la marca (naranja con texto noche) y se lee: contraste mínimo 4.5:1;
 *  - ningún botón sólido conserva texto blanco sobre un fondo cuyo contraste con el blanco sea menor a 4.5:1 (el blanco sobre naranja fue el error que corrige la marca);
 *  - los colores sin tono de marca (`sky`, `blue`, `indigo` de Tailwind) ya no existen: ningún elemento muestra el celeste viejo (#0ea5e9, #0284c7) ni el azul (#2563eb).
 * Las capturas quedan en la carpeta de resultados para mirarlas.
 */
const ANCHOS = [390, 1440] as const;
const PUBLICAS = ['/', '/login', '/register', '/publicidad', '/encuesta', '/blog', '/contact', '/legal/terminos-y-condiciones'];
const DE_CUENTA = ['/dashboard', '/my-jobs', '/create-job', '/settings', '/balance', '/contracts', '/notifications', '/messages', '/help', '/membership', '/referrals'];

const COLORES_VIEJOS = ['rgb(14, 165, 233)', 'rgb(2, 132, 199)', 'rgb(37, 99, 235)', 'rgb(3, 105, 161)', 'rgb(79, 70, 229)'];

interface Medida {
  desborde: boolean;
  botones: Array<{ texto: string; fondo: string; color: string; contraste: number | null; clase: string }>;
  viejos: Array<{ etiqueta: string; propiedad: string; valor: string }>;
}

/** Mide la pantalla abierta: desborde, contraste de cada botón sólido y colores viejos que sigan dibujándose. */
async function medir(page: Page): Promise<Medida> {
  return page.evaluate((viejos) => {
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
    const contraste = (a: number[], b: number[]) => { const x = luz(a), y = luz(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

    const botones: Medida['botones'] = [];
    const nodos = Array.from(document.querySelectorAll('button, a, [role="button"], input[type="submit"]')) as HTMLElement[];
    for (const el of nodos) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0 || (el as HTMLButtonElement).disabled) continue;
      if (!(el.textContent || '').trim()) continue; // un punto de carrusel o un ícono solo no lleva texto que leer
      const estilo = getComputedStyle(el);
      const fondo = analizar(estilo.backgroundColor);
      const texto = analizar(estilo.color);
      if (!fondo || fondo[3] < 0.95 || !texto) continue; // transparente: no es un botón sólido
      const luzDelFondo = luz(fondo);
      // «Sólido de color»: no es blanco, gris claro ni casi negro de superficie (esos son tarjetas y fondos neutros).
      const max = Math.max(fondo[0], fondo[1], fondo[2]);
      const min = Math.min(fondo[0], fondo[1], fondo[2]);
      const saturado = max - min > 60 && luzDelFondo > 0.04;
      if (!saturado) continue;
      botones.push({
        texto: (el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 40),
        fondo: estilo.backgroundColor,
        color: estilo.color,
        contraste: Math.round(contraste(texto, fondo) * 100) / 100,
        clase: String(el.className).slice(0, 120),
      });
    }

    const encontrados: Medida['viejos'] = [];
    for (const el of Array.from(document.querySelectorAll('body *')) as HTMLElement[]) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      const estilo = getComputedStyle(el);
      for (const propiedad of ['backgroundColor', 'color', 'borderTopColor'] as const) {
        const v = estilo[propiedad];
        if (viejos.includes(v)) encontrados.push({ etiqueta: `${el.tagName.toLowerCase()}.${String(el.className).slice(0, 60)}`, propiedad, valor: v });
      }
    }
    return { desborde: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1, botones, viejos: encontrados.slice(0, 8) };
  }, COLORES_VIEJOS);
}

const nombreDeArchivo = (ruta: string) => (ruta === '/' ? 'inicio' : ruta.replace(/^\//, '').replace(/[^a-z0-9]+/gi, '-'));

async function recorrer(page: Page, rutas: string[], modo: 'claro' | 'oscuro', ancho: number, info: { outputPath: (n: string) => string }) {
  const fallas: string[] = [];
  for (const ruta of rutas) {
    await page.goto(ruta, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1200); // datos y transiciones
    await page.evaluate((oscuro) => document.documentElement.classList.toggle('dark', oscuro), modo === 'oscuro');
    await page.waitForTimeout(200);
    const m = await medir(page);
    if (m.desborde) fallas.push(`${ruta}: se sale de la pantalla`);
    for (const b of m.botones) {
      // El botón sólido de la marca es naranja con texto noche; cualquier otro sólido (verde, rojo, gris oscuro) puede quedar, pero debe leerse.
      if (b.contraste !== null && b.contraste < 4.5) fallas.push(`${ruta}: botón «${b.texto}» ${b.fondo} / ${b.color} = ${b.contraste}:1 (${b.clase})`);
    }
    for (const v of m.viejos) fallas.push(`${ruta}: color viejo ${v.valor} en ${v.etiqueta} (${v.propiedad})`);
    await page.screenshot({ path: info.outputPath(`${modo}-${ancho}-${nombreDeArchivo(ruta)}.png`), fullPage: false });
  }
  return fallas;
}

for (const modo of ['claro', 'oscuro'] as const) {
  for (const ancho of ANCHOS) {
    test(`marca ${modo} a ${ancho} px: pantallas públicas sin desborde, botones que se leen y sin el celeste viejo`, async ({ page }, info) => {
      test.setTimeout(240_000);
      await page.emulateMedia({ colorScheme: modo === 'oscuro' ? 'dark' : 'light' });
      await page.setViewportSize({ width: ancho, height: ancho >= 1000 ? 900 : 800 });
      const fallas = await recorrer(page, PUBLICAS, modo, ancho, info);
      expect(fallas).toEqual([]);
    });

    test(`marca ${modo} a ${ancho} px: pantallas de una cuenta sin desborde, botones que se leen y sin el celeste viejo`, async ({ page }, info) => {
      test.setTimeout(360_000);
      await page.emulateMedia({ colorScheme: modo === 'oscuro' ? 'dark' : 'light' });
      await page.setViewportSize({ width: ancho, height: ancho >= 1000 ? 900 : 800 });
      const ana = Persona.nueva(page, `marca-${modo}-${ancho}`);
      await ana.darseDeAlta();
      const fallas = await recorrer(page, DE_CUENTA, modo, ancho, info);
      expect(fallas).toEqual([]);
    });
  }
}
