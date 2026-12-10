import { describe, it, expect } from '@jest/globals';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Portada (pedido del dueño, 2026-11-15): sin los tres sellos, sin «Scroll», «Cómo funciona», subtítulo nuevo, sin las frases de «por escrito» y «control», teléfono que
 * avanza solo, y los textos legales abren arriba. Se mira en un navegador; esto evita que vuelvan sin querer.
 */
const leer = (ruta: string) => readFileSync(join(process.cwd(), ruta), 'utf8');
const es = JSON.parse(leer('client/i18n/locales/es.json')).home as Record<string, string>;
const en = JSON.parse(leer('client/i18n/locales/en.json')).home as Record<string, string>;
const index = leer('client/pages/Index.tsx');

const hero = leer('client/components/home/portada/HeroDeLaPortada.tsx');
const mensajes = leer('client/components/home/portada/mensajesDeLaPortada.ts');

/**
 * Portada nueva (informe de marketing del dueño, 2026-12-09, con la captura aprobada): necesidad antes que mecanismo, dos caminos, la protección en
 * sellos, el eslogan al final del primer pantallazo y la oferta de lanzamiento después de explicar el producto. Reemplaza el subtítulo del 2026-11-15.
 */
describe('primer pantallazo de la portada', () => {
  it('el mensaje principal es el de la captura aprobada', () => {
    expect(mensajes).toContain("linea1: 'Resolvé lo que necesitás.'");
    expect(mensajes).toContain("linea2: 'Ganá haciendo lo que sabés.'");
    expect(mensajes).toContain("bajada: 'Encontrá soluciones y oportunidades. Con acuerdos claros, pagos protegidos y sin vueltas.'");
    expect(mensajes).toMatch(/MENSAJE_PRINCIPAL: ClaveDeMensaje = 'a'/);
  });

  it('dos caminos (contratar y trabajar) que no piden crear la cuenta, tres sellos y el eslogan', () => {
    expect(hero).toContain("'Necesito contratar'");
    expect(hero).toContain("'Busco trabajo'");
    expect(hero).not.toMatch(/to=["']\/register/);
    for (const sello of ["'Pagos protegidos'", "'Acuerdos claros'", "'Sin vueltas'"]) expect(hero).toContain(sello);
    expect(hero).toContain("'Lo que se acuerda,'");
    expect(hero).toContain("'se cumple.'");
  });

  it('no promete un resultado que DOAPP no garantiza («el trabajo se termina y el pago llega», «pagos asegurados»)', () => {
    for (const textos of [es, en]) expect(textos.subtitleSecond).toBeUndefined();
    for (const f of [hero, mensajes, index]) {
      expect(f).not.toMatch(/el pago llega/i);
      expect(f).not.toMatch(/[Pp]agos asegurados/);
    }
  });

  it('la oferta de lanzamiento no está en la portada: se cuenta SOLO en el aviso «Estás en la beta de DOAPP» (pedido del dueño, 2026-12-10)', () => {
    for (const f of [hero, index]) {
      expect(f).not.toContain('home.oferta');
      expect(f).not.toContain('VentajaDeLanzamiento');
      expect(f).not.toContain('oferta-de-lanzamiento');
    }
    expect(es.oferta).toBeUndefined();
    expect(en.oferta).toBeUndefined();
    expect(existsSync(join(process.cwd(), 'client/components/home/portada/VentajaDeLanzamiento.tsx'))).toBe(false);
  });

  /**
   * Pedido del dueño, 2026-12-10: «dejar section 1 y 2, lo demás dejar como antes» y después «sacar "Tu tranquilidad…", "¿Por qué no arreglarlo por
   * WhatsApp?", "Tu próxima solución o tu próxima oportunidad puede empezar acá"; lo demás sigue estando». Quedan el primer pantallazo, «¿Qué necesitás
   * resolver hoy?», lo de antes (manchas de fondo, cómo funciona con colores por paso, ejemplos, pagos, trabajos) y, al final, las preguntas frecuentes. Esas tres secciones no vuelven sin querer, ni la oferta de
   * lanzamiento (después pidió: «mostrarlo solo en "Estás en la beta de DOAPP"»).
   */
  it('la portada tiene los dos primeros bloques nuevos, lo de antes y al final las preguntas; sin las tres secciones sacadas ni la oferta', () => {
    expect(index).toContain('<HeroDeLaPortada');
    expect(index).toContain('<QueNecesitasResolver');
    expect(index.indexOf('<HeroDeLaPortada')).toBeLessThan(index.indexOf('<QueNecesitasResolver'));
    for (const seccion of ['TranquilidadDelAcuerdo', 'ComparacionInformal', 'CierreDeLaPortada']) {
      expect(index).not.toContain(seccion);
    }
    for (const archivo of ['TranquilidadDelAcuerdo', 'ComparacionInformal', 'CierreDeLaPortada']) {
      expect(existsSync(join(process.cwd(), `client/components/home/portada/${archivo}.tsx`))).toBe(false);
    }
    expect(index).toContain('<PreguntasFrecuentes');
    expect(index.indexOf('<PreguntasFrecuentes')).toBeGreaterThan(index.indexOf('<QueNecesitasResolver'));
    // Lo de antes sigue: las manchas animadas y cómo funciona con un color distinto por paso.
    expect(index).toContain('blobFloat1');
    expect(index).toContain('from-sky-500 to-sky-600');
    expect(index).not.toMatch(/Pestanas/);
  });

  /**
   * Pedido del dueño, 2026-12-10: «habilitar modo oscuro o claro para el home». La portada ya no fuerza el fondo oscuro: sigue el modo de la persona
   * (preferencia del sistema la primera vez) y quien visita puede cambiarlo desde la cabecera.
   */
  it('la portada sigue el modo claro u oscuro y no fuerza el oscuro', () => {
    expect(index).not.toContain("background: '#070d1a'");
    expect(index).toMatch(/bg-marca-fondo dark:bg-\[#070d1a\]/);
    expect(index).not.toMatch(/className="[^"]*\bdark\b[^:"]/);
    const cabecera = leer('client/components/app/Header.tsx');
    expect(cabecera).toContain('data-testid="modo-claro-oscuro"');
    expect(cabecera).toContain('aria-pressed={isDark}');
    expect(cabecera).not.toContain('isVisitorHome');
    expect(leer('client/components/app/Footer.tsx')).not.toMatch(/useLocation|isVisitorHome/);
  });

  it('los bloques nuevos de la portada tienen versión clara y oscura', () => {
    for (const ruta of [
      'client/components/home/portada/HeroDeLaPortada.tsx',
      'client/components/home/portada/QueNecesitasResolver.tsx',
      'client/components/home/portada/PreguntasFrecuentes.tsx',
      'client/components/home/TrabajosDeEjemplo.tsx',
    ]) {
      expect(leer(ruta)).toMatch(/dark:/);
    }
  });

  it('el botón naranja lleva texto oscuro (el blanco sobre naranja no llega a 4.5:1)', () => {
    expect(hero).toMatch(/bg-marca-accion[^'"]*text-marca-noche/);
  });
});

describe('textos de la portada', () => {
  it('«Cómo funciona», no «Así funciona»', () => {
    expect(es.howItWorks).toBe('Cómo funciona');
    expect(hero).toContain("'Cómo funciona DOAPP'");
  });

  it('se sacaron los sellos y las frases viejas (en español y en inglés)', () => {
    for (const textos of [es, en]) {
      for (const clave of ['sello1', 'sello2', 'sello3', 'howItWorksSubtitle', 'needServiceDesc', 'offerServicesDesc', 'showcaseTitle']) {
        expect(textos[clave]).toBeUndefined();
      }
    }
    // «resolver» (pedido del dueño, 2026-12-08: «Publicá lo que necesitás» → «Publicá lo que necesitás resolver»).
    expect(es.showcaseSubtitle).toBe('Publicá lo que necesitás resolver, elegí con quién trabajar.');
  });

  it('la página no dibuja los sellos ni el indicador «Scroll»', () => {
    expect(index).not.toMatch(/sellos-de-la-portada|home\.sello|>Scroll</);
    expect(index).not.toMatch(/showcaseTitle|howItWorksSubtitle|needServiceDesc/);
  });
});

describe('teléfono de la portada', () => {
  it('las tres etapas se llaman como pidió el dueño', () => {
    expect(es.movilPaso1).toBe('Te postulaste al trabajo');
    expect(es.movilPaso2).toBe('Trabajando');
    expect(es.movilPaso3).toBe('Pago terminado');
    expect(es.movilPagoPorLiberarTexto).toMatch(/acreditarán/);
  });
});

describe('textos legales', () => {
  it('abren desde el principio, con desplazamiento suave (salvo ancla o volver atrás): toda pantalla nueva abre arriba', () => {
    const layout = leer('client/components/app/Layout.tsx');
    expect(layout).toMatch(/useNavigationType/);
    expect(layout).toMatch(/location\.hash \|\| tipoDeNavegacion === "POP"/);
    expect(layout).toMatch(/desplazarSuave\(0\)/);
  });
});
