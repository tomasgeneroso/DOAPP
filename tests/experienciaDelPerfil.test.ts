import { describe, it, expect } from '@jest/globals';
import { readFileSync } from 'fs';
import { join } from 'path';
import {
  CV_BYTES_MAXIMOS,
  MAXIMO_DE_PUESTOS,
  experienciaParaElPerfilPublico,
  sanearExperiencia,
  textoDeLaDuracion,
  textoDelPeriodo,
} from '../shared/perfil/experiencia';
import { privacyEs as es } from '../shared/legal/privacy.es';
import { privacyEn as en } from '../shared/legal/privacy.en';
import { PRIVACY_KEYS as CLAVES_DE_PRIVACIDAD } from '../shared/legal/privacy.structure';
import { AYUDAS, LARGO_MAXIMO_DE_AYUDA } from '../client/content/ayudas';

/**
 * Experiencia y currículum del perfil + reacomodo del perfil (pedidos del dueño, 2026-12-08). Regla única: shared/perfil/experiencia.ts.
 */
const leer = (ruta: string) => readFileSync(join(process.cwd(), ruta), 'utf8');
const HOY = '2026-12';

describe('sanearExperiencia', () => {
  it('guarda los puestos válidos, los actuales primero y después del más nuevo al más viejo', () => {
    const { experiencia, errores } = sanearExperiencia(
      [
        { id: 'a', puesto: 'Soporte técnico', lugar: 'Estudio X', desde: '2015-03', hasta: '2018-02', actual: false, descripcion: 'Redes' },
        { id: 'b', puesto: 'Desarrollador backend', lugar: '', desde: '2021-03', hasta: null, actual: true, descripcion: '' },
        { id: 'c', puesto: 'Analista', lugar: 'Banco', desde: '2018-03', hasta: '2021-02', actual: false, descripcion: '' },
      ],
      HOY,
    );
    expect(errores).toEqual([]);
    expect(experiencia.map((p) => p.id)).toEqual(['b', 'c', 'a']);
    expect(experiencia[0]).toMatchObject({ actual: true, hasta: null });
  });

  it('dice por qué descarta cada puesto: sin «qué hacías», sin inicio, fecha futura, fin antes del inicio o sin fin', () => {
    const { experiencia, errores } = sanearExperiencia(
      [
        { puesto: '', desde: '2020-01', actual: true },
        { puesto: 'Sin inicio', desde: '', actual: true },
        { puesto: 'Futuro', desde: '2027-01', actual: true },
        { puesto: 'Al revés', desde: '2022-05', hasta: '2021-01' },
        { puesto: 'Sin fin', desde: '2020-01', hasta: '' },
        { puesto: 'Muy viejo', desde: '1900-01', actual: true },
      ],
      HOY,
    );
    expect(experiencia).toEqual([]);
    expect(errores).toHaveLength(6);
    expect(errores[0]).toMatch(/falta qué hacías/);
    expect(errores[3]).toMatch(/anterior a la de inicio/);
    expect(errores[4]).toMatch(/hasta cuándo/);
  });

  it('limpia el texto (sin etiquetas ni caracteres de control), respeta los largos y el tope de puestos', () => {
    const { experiencia } = sanearExperiencia([{ puesto: '<b>Electricista</b>\u0007 matriculado', lugar: 'x'.repeat(200), desde: '2020-01', actual: true, descripcion: 'línea 1\n\n\n\nlínea 2' }], HOY);
    expect(experiencia[0].puesto).toBe('Electricista matriculado');
    expect(experiencia[0].lugar).toHaveLength(80);
    expect(experiencia[0].descripcion).toBe('línea 1\n\nlínea 2');
    const muchos = Array.from({ length: MAXIMO_DE_PUESTOS + 3 }, (_, i) => ({ puesto: `P${i}`, desde: '2020-01', actual: true }));
    const r = sanearExperiencia(muchos, HOY);
    expect(r.experiencia).toHaveLength(MAXIMO_DE_PUESTOS);
    expect(r.errores[0]).toMatch(/hasta 15 puestos/);
  });

  it('no deja ids repetidos ni ids raros', () => {
    const { experiencia } = sanearExperiencia(
      [
        { id: 'mismo', puesto: 'Uno', desde: '2020-01', actual: true },
        { id: 'mismo', puesto: 'Dos', desde: '2019-01', hasta: '2019-12' },
        { id: '<script>', puesto: 'Tres', desde: '2018-01', hasta: '2018-12' },
      ],
      HOY,
    );
    const ids = experiencia.map((p) => p.id);
    expect(new Set(ids).size).toBe(3);
    expect(ids.every((id) => /^[A-Za-z0-9-]+$/.test(id))).toBe(true);
  });

  it('algo que no es una lista no rompe: se guarda vacío', () => {
    for (const raro of [null, undefined, 'hola', 42, { puesto: 'x' }]) expect(sanearExperiencia(raro, HOY)).toEqual({ experiencia: [], errores: [] });
  });
});

describe('cómo se lee un período', () => {
  it('con meses y años, y «actualidad» para el puesto actual', () => {
    expect(textoDelPeriodo({ desde: '2021-03', hasta: '2024-12', actual: false }, HOY)).toBe('marzo 2021 – diciembre 2024 · 3 años y 10 meses');
    expect(textoDelPeriodo({ desde: '2026-05', hasta: null, actual: true }, HOY)).toBe('mayo 2026 – actualidad · 8 meses');
    expect(textoDeLaDuracion(12)).toBe('1 año');
    expect(textoDeLaDuracion(1)).toBe('1 mes');
  });
});

describe('qué manda el perfil público', () => {
  it('nada si la sección está apagada (aunque haya experiencia y currículum guardados)', () => {
    expect(experienciaParaElPerfilPublico({ showExperience: false, profileExperience: [{ puesto: 'X', desde: '2020-01', actual: true }], cvFile: 'cv-abc.pdf' })).toEqual({});
    expect(experienciaParaElPerfilPublico({})).toEqual({});
  });

  it('encendida: la experiencia saneada y solo SI hay currículum (nunca el nombre del archivo)', () => {
    const r = experienciaParaElPerfilPublico({ showExperience: true, profileExperience: [{ id: 'a', puesto: 'Dev', desde: '2020-01', actual: true }], cvFile: 'cv-0123.pdf' });
    expect(r.experiencia).toHaveLength(1);
    expect(r.tieneCurriculum).toBe(true);
    expect(JSON.stringify(r)).not.toContain('cv-0123');
  });

  it('el currículum pesa hasta 5 MB', () => {
    expect(CV_BYTES_MAXIMOS).toBe(5 * 1024 * 1024);
  });
});

describe('la política de privacidad lo dice antes de guardar el dato (1.7)', () => {
  it('en español, en inglés, en la estructura (la app) y en la página web', () => {
    for (const clave of ['s1_7Title', 's1_7li1', 's1_7li2', 's1_7li3']) {
      expect((es as Record<string, string>)[clave]).toBeTruthy();
      expect((en as Record<string, string>)[clave]).toBeTruthy();
      expect(CLAVES_DE_PRIVACIDAD).toContain(clave);
      expect(leer('client/pages/legal/PrivacyPolicy.tsx')).toContain(`privacy.${clave}`);
    }
    expect((es as Record<string, string>).s1_7li2).toMatch(/cuenta en DOAPP/);
  });
});

describe('las pantallas del perfil', () => {
  const perfil = leer('client/pages/ProfilePage.tsx');
  const componente = leer('client/components/profile/ExperienciaDelPerfil.tsx');

  it('el editor de experiencia no se manda con Enter y el engranaje abre la configuración', () => {
    expect(componente).toMatch(/onKeyDown=\{sinEnviarConEnter\}/);
    expect(componente).toMatch(/role="switch"/);
    expect(perfil).toMatch(/data-testid="engranaje-del-perfil"/);
    expect(perfil).toMatch(/aria-haspopup="dialog"/);
  });

  // Pedido del dueño, 2026-12-11: configurar el perfil y editar o agregar experiencia y currículum abren una ventana, y la experiencia va debajo de las puntuaciones.
  it('configurar el perfil y la experiencia se abren en una ventana, y la experiencia va debajo de las puntuaciones', () => {
    expect(perfil).toMatch(/<Modal[^>]*open=\{ajustesAbiertos\}/);
    expect(componente).toMatch(/<Modal[\s\S]{0,200}title="Experiencia y currículum"/);
    const puntuaciones = perfil.indexOf("t('profile.ratings.title')");
    const experiencia = perfil.indexOf('<ExperienciaDelPerfil');
    const porCategoria = perfil.indexOf('data-testid="tarjeta-por-categoria"');
    expect(puntuaciones).toBeGreaterThan(-1);
    expect(experiencia).toBeGreaterThan(puntuaciones);
    expect(porCategoria).toBeGreaterThan(experiencia);
  });

  it('«Publicaciones» pide las publicaciones sin las de trabajos realizados', () => {
    expect(perfil).toMatch(/&sinTrabajos=1/);
  });

  it('«Ofrezco mis servicios» es un botón con su «i» (sin el párrafo debajo)', () => {
    const interruptor = leer('client/components/profile/WorkerModeToggle.tsx');
    expect(interruptor).toMatch(/<InfoIcono ayuda="Ofrezco mis servicios" \/>/);
    expect(interruptor).not.toMatch(/profile\.offeringDesc/);
    expect(AYUDAS['Ofrezco mis servicios'].length).toBeLessThanOrEqual(LARGO_MAXIMO_DE_AYUDA);
  });

  it('el código de invitación va debajo de «Trabajos completados por categoría», y el resumen del año va en esa tarjeta', () => {
    const categorias = perfil.indexOf('data-testid="tarjeta-por-categoria"');
    const resumen = perfil.indexOf('data-testid="enlace-mi-resumen"');
    const invitacion = perfil.indexOf('data-testid="tarjeta-codigo-de-invitacion"');
    expect(categorias).toBeGreaterThan(-1);
    expect(resumen).toBeGreaterThan(categorias);
    expect(invitacion).toBeGreaterThan(resumen);
    expect(perfil.match(/to="\/mi-resumen"/g)).toHaveLength(1);
  });

  it('el horario es desplegable y el aviso de «otro horario» aparece al pasar por encima', () => {
    const horario = leer('client/components/profile/HorarioDisponible.tsx');
    expect(horario).toMatch(/aria-expanded=\{abierto\}/);
    expect(horario).toMatch(/group-hover:opacity-100/);
    expect(horario).toMatch(/group-focus-within:opacity-100/);
  });
});
