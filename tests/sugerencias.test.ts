import { describe, it, expect } from '@jest/globals';
import {
  BONUS_PRO_EN_ESCALONES, COMUNES_ENTRE_PRO, ESCALON_DESCONOCIDO, ESCALON_LEJOS, KM_MINIMO_SI_SOLO_HAY_ZONA, PRO_AL_PRINCIPIO, RADIO_DE_OTROS_RUBROS_KM, TOPE_DE_ESCALONES,
  avisoDeLaInvitacion, bloqueDeUnTrabajo, coincidenciaDeRubro, compararTrabajadoresSugeridos, compararTrabajosSugeridos, escalonConPro, escalonDeCercania,
  etiquetasDeUnTrabajadorSugerido, etiquetasDeUnTrabajoSugerido, estaCerca, intercalarPro, kmAlTrabajo, kmDeLaPersonaAlPunto, motivoParaNoInvitar,
  leerPaginaDeTrabajadores, leerPaginaDeTrabajos, leerRespuestaDeInvitar, MENSAJE_SIN_SUGERENCIAS,
  type TrabajadorParaOrdenar, type TrabajoParaOrdenar,
} from '../shared/sugerencias/sugerencias';
import { AVISO_DE_CERCANIA_CON_LA_DIRECCION_DEL_PERFIL, avisoDeCercaniaDeTrabajos, puntoQueSeUsa } from '../shared/busqueda/enLaPantalla';

/**
 * Sugerencias de trabajadores para un trabajo y de trabajos para quien busca (pedido del dueño, 2026-12-10). Reglas puras: las usan el servidor
 * (`services/sugerencias.ts`), la web y la app. Con base real: `tests/integration/sugerencias.test.ts`.
 */

const JOB = { lat: -34.6, lng: -58.4 };
const trabajador = (o: Partial<TrabajadorParaOrdenar> & { id: string }): TrabajadorParaOrdenar => ({ rubro: 'coincide', escalon: 5, pro: false, rating: 4, completedJobs: 3, ...o });
const ids = (xs: Array<{ id: string }>) => xs.map((x) => x.id).join(',');

describe('cercanía en escalones de 1 km', () => {
  it('menos de 1 km es el escalón 1; 1,2 km es el 2; y así', () => {
    expect(escalonDeCercania(0)).toBe(1);
    expect(escalonDeCercania(0.4)).toBe(1);
    expect(escalonDeCercania(1)).toBe(1);
    expect(escalonDeCercania(1.2)).toBe(2);
    expect(escalonDeCercania(2.9)).toBe(3);
    expect(escalonDeCercania(50)).toBe(TOPE_DE_ESCALONES);
  });

  it('más de 50 km es «lejos» y lo que no se sabe va después de todo', () => {
    expect(escalonDeCercania(50.1)).toBe(ESCALON_LEJOS);
    expect(escalonDeCercania(900)).toBe(ESCALON_LEJOS);
    expect(escalonDeCercania(null)).toBe(ESCALON_DESCONOCIDO);
    expect(escalonDeCercania(undefined)).toBe(ESCALON_DESCONOCIDO);
    expect(escalonDeCercania(Number.NaN)).toBe(ESCALON_DESCONOCIDO);
    expect(escalonDeCercania(-3)).toBe(ESCALON_DESCONOCIDO);
    expect(ESCALON_DESCONOCIDO).toBeGreaterThan(ESCALON_LEJOS);
  });

  it('ser PRO acerca unos escalones, nunca baja de 1 y no acerca a quien está lejos o sin ubicación', () => {
    expect(escalonConPro(5, true)).toBe(5 - BONUS_PRO_EN_ESCALONES);
    expect(escalonConPro(5, false)).toBe(5);
    expect(escalonConPro(1, true)).toBe(1);
    expect(escalonConPro(2, true)).toBe(1);
    expect(escalonConPro(ESCALON_LEJOS, true)).toBe(ESCALON_LEJOS);
    expect(escalonConPro(ESCALON_DESCONOCIDO, true)).toBe(ESCALON_DESCONOCIDO);
  });

  it('«cerca» es hasta 10 km y sin dato no es cerca', () => {
    expect(estaCerca(3)).toBe(true);
    expect(estaCerca(10)).toBe(true);
    expect(estaCerca(10.5)).toBe(false);
    expect(estaCerca(null)).toBe(false);
  });
});

describe('dónde está una persona respecto de un punto', () => {
  it('su punto base manda sobre las zonas', () => {
    const km = kmDeLaPersonaAlPunto(JOB, { workLatitude: -34.61, workLongitude: -58.4, workZones: [{ name: 'x', area: { tipo: 'radio', lat: -34.6, lng: -58.4, radiusKm: 30 } }] });
    expect(km).not.toBeNull();
    expect(km as number).toBeGreaterThan(0.9);
    expect(km as number).toBeLessThan(1.4);
  });

  it('sin punto base usa la zona del mapa, pero nunca la cuenta más cerca de lo que corresponde', () => {
    const km = kmDeLaPersonaAlPunto(JOB, { workZones: [{ name: 'x', area: { tipo: 'radio', lat: -34.6, lng: -58.4, radiusKm: 30 } }] });
    expect(km).toBe(KM_MINIMO_SI_SOLO_HAY_ZONA);
  });

  it('sin punto base ni zona en el mapa no se sabe (y las coordenadas en texto de la base sirven)', () => {
    expect(kmDeLaPersonaAlPunto(JOB, {})).toBeNull();
    expect(kmDeLaPersonaAlPunto(JOB, { workZones: [{ name: 'Palermo' }] })).toBeNull();
    expect(kmDeLaPersonaAlPunto(JOB, { workLatitude: '-34.60', workLongitude: '-58.40' })).toBeCloseTo(0, 1);
    expect(kmDeLaPersonaAlPunto(JOB, { workLatitude: null, workLongitude: null })).toBeNull();
  });

  it('el trabajo sin ubicación en el mapa no tiene distancia', () => {
    expect(kmAlTrabajo(JOB, { latitude: null, longitude: null })).toBeNull();
    expect(kmAlTrabajo(JOB, {})).toBeNull();
    expect(kmAlTrabajo(JOB, { latitude: '-34.60000000', longitude: '-58.40000000' })).toBeCloseTo(0, 3);
  });
});

describe('rubro', () => {
  it('coincide, no coincide o no se sabe', () => {
    expect(coincidenciaDeRubro('plomeria', { workCategories: ['plomeria', 'gas'] })).toBe('coincide');
    expect(coincidenciaDeRubro('plomeria', { workCategories: ['electricidad'] })).toBe('no-coincide');
    expect(coincidenciaDeRubro('plomeria', { workCategories: [], workAnyCategory: false })).toBe('sin-dato');
    expect(coincidenciaDeRubro('plomeria', {})).toBe('sin-dato');
    expect(coincidenciaDeRubro('plomeria', { workCategories: ['electricidad'], workAnyCategory: true })).toBe('coincide');
    expect(coincidenciaDeRubro(null, { workCategories: ['electricidad'] })).toBe('sin-dato');
  });
});

describe('trabajadores sugeridos: orden', () => {
  it('lo más cerca primero, en escalones de 1 km', () => {
    const lista = [trabajador({ id: 'c', escalon: 3 }), trabajador({ id: 'a', escalon: 1 }), trabajador({ id: 'b', escalon: 2 })];
    expect(ids(lista.sort(compararTrabajadoresSugeridos))).toBe('a,b,c');
  });

  it('PRO pesa: un PRO a 3 escalones queda como uno a 1 y pasa a uno común a 2', () => {
    const lista = [trabajador({ id: 'comun-2', escalon: 2 }), trabajador({ id: 'pro-3', escalon: 3, pro: true })];
    expect(ids(lista.sort(compararTrabajadoresSugeridos))).toBe('pro-3,comun-2');
  });

  it('pero no es un salto infinito: un PRO muy lejos no pasa a uno común cerquita', () => {
    const lista = [trabajador({ id: 'pro-9', escalon: 9, pro: true }), trabajador({ id: 'comun-1', escalon: 1 })];
    expect(ids(lista.sort(compararTrabajadoresSugeridos))).toBe('comun-1,pro-9');
  });

  it('a igual cercanía efectiva, PRO primero; después puntuación y trabajos hechos', () => {
    const lista = [
      trabajador({ id: 'comun-1', escalon: 1, rating: 5 }),
      trabajador({ id: 'pro-3', escalon: 3, pro: true, rating: 3 }),
      trabajador({ id: 'otro-1', escalon: 1, rating: 4.5, completedJobs: 40 }),
      trabajador({ id: 'otro-1b', escalon: 1, rating: 4.5, completedJobs: 10 }),
    ];
    expect(ids(lista.sort(compararTrabajadoresSugeridos))).toBe('pro-3,comun-1,otro-1,otro-1b');
  });

  it('el rubro que coincide va antes que el que no se sabe, aunque el otro esté más cerca', () => {
    const lista = [trabajador({ id: 'sin-dato-cerca', rubro: 'sin-dato', escalon: 1 }), trabajador({ id: 'coincide-lejos', rubro: 'coincide', escalon: 30 })];
    expect(ids(lista.sort(compararTrabajadoresSugeridos))).toBe('coincide-lejos,sin-dato-cerca');
  });

  it('sin ubicación conocida va después de todos los que sí se saben, y un PRO sin ubicación no se acerca', () => {
    const lista = [trabajador({ id: 'pro-sin', escalon: ESCALON_DESCONOCIDO, pro: true }), trabajador({ id: 'comun-lejos', escalon: ESCALON_LEJOS }), trabajador({ id: 'comun-4', escalon: 4 })];
    expect(ids(lista.sort(compararTrabajadoresSugeridos))).toBe('comun-4,comun-lejos,pro-sin');
  });

  it('el orden es estable: dos iguales siempre salen en el mismo orden (el carrusel no se mezcla entre vueltas)', () => {
    const lista = [trabajador({ id: 'b' }), trabajador({ id: 'a' }), trabajador({ id: 'c' })];
    expect(ids(lista.sort(compararTrabajadoresSugeridos))).toBe('a,b,c');
    expect(ids(lista.reverse().sort(compararTrabajadoresSugeridos))).toBe('a,b,c');
  });
});

describe('trabajos sugeridos: orden y PRO intercalados', () => {
  const trabajo = (o: Partial<TrabajoParaOrdenar> & { id: string }): TrabajoParaOrdenar => ({ bloque: 0, escalon: 5, ratingDeQuienPublica: 4, creadoEn: 1000, ...o });

  it('primero lo que va con los intereses, dentro de eso lo más cercano; después los de otros rubros cercanos', () => {
    const lista = [
      trabajo({ id: 'otro-rubro-1', bloque: 1, escalon: 1 }),
      trabajo({ id: 'mio-9', escalon: 9 }),
      trabajo({ id: 'mio-2', escalon: 2 }),
      trabajo({ id: 'mio-sin-lugar', escalon: ESCALON_DESCONOCIDO }),
    ];
    expect(ids(lista.sort(compararTrabajosSugeridos))).toBe('mio-2,mio-9,mio-sin-lugar,otro-rubro-1');
  });

  it('a igual cercanía, mejor puntuación de quien publica y después el más nuevo', () => {
    const lista = [trabajo({ id: 'viejo', creadoEn: 1 }), trabajo({ id: 'nuevo', creadoEn: 9 }), trabajo({ id: 'bien-puntuado', ratingDeQuienPublica: 5, creadoEn: 0 })];
    expect(ids(lista.sort(compararTrabajosSugeridos))).toBe('bien-puntuado,nuevo,viejo');
  });

  it('un trabajo de otro rubro solo se sugiere si se sabe que está cerca', () => {
    expect(bloqueDeUnTrabajo('coincide', null)).toBe(0);
    expect(bloqueDeUnTrabajo('sin-dato', null)).toBe(0);
    expect(bloqueDeUnTrabajo('no-coincide', 3)).toBe(1);
    expect(bloqueDeUnTrabajo('no-coincide', RADIO_DE_OTROS_RUBROS_KM)).toBe(1);
    expect(bloqueDeUnTrabajo('no-coincide', RADIO_DE_OTROS_RUBROS_KM + 1)).toBeNull();
    expect(bloqueDeUnTrabajo('no-coincide', null)).toBeNull();
  });

  it('1 o 2 PRO al principio, después los comunes, después otro PRO, y así', () => {
    const lista = [
      ...Array.from({ length: 3 }, (_, i) => ({ id: `P${i + 1}`, pro: true })),
      ...Array.from({ length: 12 }, (_, i) => ({ id: `c${i + 1}`, pro: false })),
    ];
    const salida = intercalarPro(lista, (x) => x.pro).map((x) => x.id);
    expect(salida.slice(0, PRO_AL_PRINCIPIO)).toEqual(['P1', 'P2']);
    expect(salida.slice(PRO_AL_PRINCIPIO, PRO_AL_PRINCIPIO + COMUNES_ENTRE_PRO)).toEqual(['c1', 'c2', 'c3', 'c4', 'c5']);
    expect(salida[PRO_AL_PRINCIPIO + COMUNES_ENTRE_PRO]).toBe('P3');
    expect(salida).toHaveLength(15);
    expect(new Set(salida).size).toBe(15);
  });

  it('sin PRO queda igual; sin comunes quedan los PRO; no inventa ni pierde nada', () => {
    const solo = [{ id: 'a', pro: false }, { id: 'b', pro: false }];
    expect(intercalarPro(solo, (x) => x.pro)).toEqual(solo);
    const soloPro = [{ id: 'a', pro: true }, { id: 'b', pro: true }, { id: 'c', pro: true }];
    expect(intercalarPro(soloPro, (x) => x.pro).map((x) => x.id)).toEqual(['a', 'b', 'c']);
    expect(intercalarPro([], () => true)).toEqual([]);
    const unPro = [{ id: 'p', pro: true }, { id: 'a', pro: false }];
    expect(intercalarPro(unPro, (x) => x.pro).map((x) => x.id)).toEqual(['p', 'a']);
  });

  it('cada grupo conserva su orden (el mejor PRO sale primero)', () => {
    const lista = [{ id: 'P1', pro: true }, { id: 'c1', pro: false }, { id: 'P2', pro: true }, { id: 'c2', pro: false }];
    expect(intercalarPro(lista, (x) => x.pro).map((x) => x.id)).toEqual(['P1', 'P2', 'c1', 'c2']);
  });
});

describe('invitar a postularse: estados × acción', () => {
  const abierto = { estado: 'open', lugaresLibres: 1, horaDeInicioPasada: false, enLaPapelera: false };

  it('solo se invita a un trabajo abierto, con lugar, antes de su hora de inicio y fuera de la papelera', () => {
    expect(motivoParaNoInvitar(abierto)).toBeNull();
  });

  it('cada estado que no es «abierto» dice por qué no', () => {
    for (const estado of ['draft', 'pending_payment', 'pending_approval', 'paused', 'in_progress', 'completed', 'cancelled', 'rejected', 'raro']) {
      const r = motivoParaNoInvitar({ ...abierto, estado });
      expect(r).not.toBeNull();
      expect(r!.motivo.length).toBeGreaterThan(10);
    }
    expect(motivoParaNoInvitar({ ...abierto, estado: 'draft' })!.codigo).toBe('SIN_PUBLICAR');
    expect(motivoParaNoInvitar({ ...abierto, estado: 'cancelled' })!.codigo).toBe('TRABAJO_NO_ABIERTO');
  });

  it('sin lugar, con la hora de inicio pasada o en la papelera tampoco', () => {
    expect(motivoParaNoInvitar({ ...abierto, lugaresLibres: 0 })!.codigo).toBe('SIN_LUGAR');
    expect(motivoParaNoInvitar({ ...abierto, horaDeInicioPasada: true })!.codigo).toBe('HORA_DE_INICIO_PASADA');
    expect(motivoParaNoInvitar({ ...abierto, enLaPapelera: true })!.codigo).toBe('TRABAJO_NO_ABIERTO');
  });
});

describe('textos', () => {
  it('el aviso de la invitación dice quién, a qué, y que no obliga a nada', () => {
    const a = avisoDeLaInvitacion('Ana  Pérez', 'Arreglo de cañería');
    expect(a.titulo).toBe('Te invitaron a postularte');
    expect(a.mensaje).toContain('Ana Pérez');
    expect(a.mensaje).toContain('«Arreglo de cañería»');
    expect(a.mensaje).toContain('no te obliga');
  });

  it('un nombre vacío no deja un aviso roto y un título larguísimo se corta', () => {
    expect(avisoDeLaInvitacion('   ', 'x').mensaje.startsWith('Alguien te invitó')).toBe(true);
    expect(avisoDeLaInvitacion('A', 'x'.repeat(500)).mensaje.length).toBeLessThan(300);
  });

  it('las etiquetas dicen solo lo que se cumple', () => {
    expect(etiquetasDeUnTrabajadorSugerido({ pro: true, cercaDelTrabajo: true, coincideElRubro: true })).toEqual(['Cerca del trabajo', 'Hace este rubro']);
    expect(etiquetasDeUnTrabajadorSugerido({ pro: true })).toEqual([]);
    expect(etiquetasDeUnTrabajadorSugerido(undefined)).toEqual([]);
    // Quien todavía no cargó rubros entra detrás de los que sí, y la tarjeta lo dice (no puede parecer del rubro).
    expect(etiquetasDeUnTrabajadorSugerido({ cercaDelTrabajo: true, coincideElRubro: false })).toEqual(['Cerca del trabajo', 'Todavía no cargó sus rubros']);
    expect(etiquetasDeUnTrabajadorSugerido({ coincideElRubro: true })).not.toContain('Todavía no cargó sus rubros');
    expect(etiquetasDeUnTrabajoSugerido({ coincideConTusIntereses: true, cercaDeVos: true })).toEqual(['Va con tus intereses', 'Cerca de vos']);
    expect(etiquetasDeUnTrabajoSugerido(null)).toEqual([]);
  });
});

describe('desde dónde se mide cuando no hay ubicación (la dirección del perfil)', () => {
  const perfil = { workLatitude: -27.4712, workLongitude: -58.8306 };

  it('con la ubicación del teléfono se usa esa y no se toca el perfil', () => {
    const r = puntoQueSeUsa({ lat: -34.6, lng: -58.38 }, 'lista', perfil);
    expect(r).toEqual({ punto: { lat: -34.6, lng: -58.38 }, delPerfil: false });
  });

  it('si el permiso se negó o el teléfono no la da, se usa la dirección del perfil redondeada a ~1 km (nunca la exacta)', () => {
    for (const estado of ['negada', 'no-disponible'] as const) {
      const r = puntoQueSeUsa(null, estado, perfil);
      expect(r.delPerfil).toBe(true);
      expect(r.punto).toEqual({ lat: -27.47, lng: -58.83 });
    }
  });

  it('mientras la ubicación todavía no se pidió o se está buscando NO se salta al perfil (la persona puede estar por darla)', () => {
    expect(puntoQueSeUsa(null, 'sin-pedir', perfil)).toEqual({ punto: null, delPerfil: false });
    expect(puntoQueSeUsa(null, 'buscando', perfil)).toEqual({ punto: null, delPerfil: false });
  });

  it('un perfil sin dirección en el mapa, con valores rotos o fuera de rango no inventa un punto', () => {
    expect(puntoQueSeUsa(null, 'negada', null)).toEqual({ punto: null, delPerfil: false });
    expect(puntoQueSeUsa(null, 'negada', {})).toEqual({ punto: null, delPerfil: false });
    expect(puntoQueSeUsa(null, 'negada', { workLatitude: null, workLongitude: null })).toEqual({ punto: null, delPerfil: false });
    expect(puntoQueSeUsa(null, 'negada', { workLatitude: 'abc', workLongitude: -58 })).toEqual({ punto: null, delPerfil: false });
    expect(puntoQueSeUsa(null, 'negada', { workLatitude: 95, workLongitude: -58 })).toEqual({ punto: null, delPerfil: false });
    expect(puntoQueSeUsa(null, 'negada', { workLatitude: -27, workLongitude: 190 })).toEqual({ punto: null, delPerfil: false });
  });

  it('el aviso de la lista de trabajos dice por qué se mide desde el perfil y conserva el motivo de la ubicación', () => {
    const conPerfil = avisoDeCercaniaDeTrabajos('negada', true, 'app', true);
    expect(conPerfil).toContain('dirección de tu perfil');
    expect(conPerfil).toContain(AVISO_DE_CERCANIA_CON_LA_DIRECCION_DEL_PERFIL);
    // Sin perfil de por medio sigue diciendo lo de siempre.
    expect(avisoDeCercaniaDeTrabajos('lista', true, 'app', false)).toContain('tu ubicación aproximada');
    expect(avisoDeCercaniaDeTrabajos('lista', true, 'app')).not.toContain('perfil');
    expect(avisoDeCercaniaDeTrabajos('buscando', false, 'app', true)).toBe('Buscando tu ubicación…');
  });
});

describe('lectura de las respuestas del servidor (la misma en la web y la app)', () => {
  it('una página de trabajadores: lista, si hay más, si se puede invitar y si el trabajo no tiene mapa', () => {
    const r = leerPaginaDeTrabajadores(true, { success: true, sugeridos: [{ id: 'a' }, { id: 'b' }], hayMas: true, puedeInvitar: true, sinUbicacion: false });
    expect(r).toMatchObject({ ok: true, hayMas: true, extra: { puedeInvitar: true, sinUbicacion: false } });
    expect('items' in r && r.items.map((x) => x.id)).toEqual(['a', 'b']);
  });

  it('«puedeInvitar» solo es falso cuando el servidor lo dice (un campo que falta no apaga el carrusel)', () => {
    const sinCampo = leerPaginaDeTrabajadores(true, { success: true, sugeridos: [], hayMas: false });
    expect(sinCampo).toMatchObject({ ok: true, extra: { puedeInvitar: true, sinUbicacion: false } });
    const cerrado = leerPaginaDeTrabajadores(true, { success: true, sugeridos: [], hayMas: false, puedeInvitar: false });
    expect(cerrado).toMatchObject({ ok: true, extra: { puedeInvitar: false } });
  });

  it('una falla dice qué pasó: el mensaje del servidor si lo hay, si no uno genérico; nunca una lista vacía que parezca «no hay nadie»', () => {
    expect(leerPaginaDeTrabajadores(false, { success: false, message: ' El trabajo no existe. ' })).toEqual({ ok: false, mensaje: 'El trabajo no existe.' });
    expect(leerPaginaDeTrabajadores(true, { success: false })).toEqual({ ok: false, mensaje: MENSAJE_SIN_SUGERENCIAS });
    expect(leerPaginaDeTrabajadores(false, null)).toEqual({ ok: false, mensaje: MENSAJE_SIN_SUGERENCIAS });
    expect(leerPaginaDeTrabajos(false, undefined)).toEqual({ ok: false, mensaje: MENSAJE_SIN_SUGERENCIAS });
    expect(leerPaginaDeTrabajos(true, { success: false, message: '' })).toEqual({ ok: false, mensaje: MENSAJE_SIN_SUGERENCIAS });
  });

  it('una página de trabajos trae de dónde se midió (elegida, perfil o ninguno) y un valor raro cuenta como «ninguno»', () => {
    const base = { success: true, trabajos: [{ id: 'j1' }], hayMas: false };
    expect(leerPaginaDeTrabajos(true, { ...base, origen: 'elegida' })).toMatchObject({ ok: true, extra: 'elegida', hayMas: false });
    expect(leerPaginaDeTrabajos(true, { ...base, origen: 'perfil' })).toMatchObject({ ok: true, extra: 'perfil' });
    expect(leerPaginaDeTrabajos(true, { ...base, origen: 'ninguno' })).toMatchObject({ ok: true, extra: 'ninguno' });
    expect(leerPaginaDeTrabajos(true, { ...base, origen: 'la-luna' })).toMatchObject({ ok: true, extra: 'ninguno' });
    expect(leerPaginaDeTrabajos(true, { success: true, hayMas: true })).toMatchObject({ ok: true, items: [], hayMas: true, extra: 'ninguno' });
  });

  it('invitar: «ya estaba invitada» cuenta como invitada; cualquier otra cosa dice por qué no', () => {
    expect(leerRespuestaDeInvitar(true, { success: true })).toEqual({ ok: true });
    expect(leerRespuestaDeInvitar(false, { success: false, code: 'YA_INVITADO', message: 'Ya la invitaste.' })).toEqual({ ok: true });
    expect(leerRespuestaDeInvitar(false, { success: false, code: 'TOPE_DE_INVITACIONES', message: 'Llegaste al tope de hoy.' })).toEqual({ ok: false, mensaje: 'Llegaste al tope de hoy.' });
    const sinTexto = leerRespuestaDeInvitar(false, null);
    expect(sinTexto.ok).toBe(false);
    expect('mensaje' in sinTexto && sinTexto.mensaje.length).toBeGreaterThan(10);
  });
});
