/**
 * Experiencia laboral y currículum del perfil (pedido del dueño, 2026-12-08: «poder añadir experiencia y currículum descargable para el caso de IT u otros
 * profesionales. Esta opción puede configurarse desde un engranaje o algo así»).
 *
 * Una sola regla para el servidor (lo que se guarda y lo que se muestra) y la pantalla (lo que se valida antes de mandar):
 *  - La sección es OPCIONAL y nace apagada: la persona la enciende desde el engranaje de su perfil («Mostrar experiencia y currículum»). Apagada, el perfil
 *    público no manda ni la experiencia ni el currículum.
 *  - Cada puesto: qué hacía (obligatorio), dónde (opcional), desde (mes y año, obligatorio), hasta (mes y año) o «actualidad», y una descripción corta.
 *  - El currículum es UN PDF de hasta 5 MB. Lo descarga cualquier persona con cuenta en DOAPP que mire el perfil (sin sesión no: así no se recorre con un
 *    programa). Se guarda en una carpeta privada y se entrega como descarga.
 * Política de privacidad 1.7.
 */

export interface PuestoDeExperiencia {
  id: string;
  /** Qué hacía: «Desarrollador backend», «Electricista matriculado». */
  puesto: string;
  /** Dónde: empresa, estudio, por cuenta propia. Opcional. */
  lugar: string;
  /** Mes y año de inicio, `AAAA-MM`. */
  desde: string;
  /** Mes y año de fin, `AAAA-MM`; vacío si sigue. */
  hasta: string | null;
  actual: boolean;
  descripcion: string;
}

export const MAXIMO_DE_PUESTOS = 15;
export const LARGOS_MAXIMOS = { puesto: 80, lugar: 80, descripcion: 600 } as const;
export const CV_BYTES_MAXIMOS = 5 * 1024 * 1024;
export const CV_MEGAS_MAXIMOS = CV_BYTES_MAXIMOS / (1024 * 1024);
/** El año más viejo que se acepta en una fecha de experiencia. */
export const PRIMER_ANIO_DE_EXPERIENCIA = 1950;

export const AVISO_DEL_CURRICULUM =
  'Tu currículum lo puede descargar cualquier persona con cuenta en DOAPP que mire tu perfil. Antes de subirlo, sacale lo que no quieras mostrar (DNI, dirección, teléfono).';

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const MES_VALIDO = /^(\d{4})-(0[1-9]|1[0-2])$/;

/** Texto plano de una línea (o con saltos, si `lineas`): sin etiquetas, sin caracteres de control y con el largo máximo. */
function textoPlano(valor: unknown, largo: number, lineas = false): string {
  let t = String(valor ?? '').replace(/<[^>]*>/g, '');
  // eslint-disable-next-line no-control-regex -- a propósito: los caracteres de control se cambian por espacios.
  t = lineas ? t.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').replace(/\n{3,}/g, '\n\n') : t.replace(/[\u0000-\u001f\u007f]/g, ' ');
  return t.replace(/[ \t]{2,}/g, ' ').trim().slice(0, largo);
}

/** `AAAA-MM` del mes de hoy (en la zona que pase quien llama; el servidor corre en hora argentina). */
export const mesDeHoy = (ahora = new Date()): string => `${ahora.getFullYear()}-${String(ahora.getMonth() + 1).padStart(2, '0')}`;

function mesValido(valor: unknown, hoy: string): string | null {
  const m = MES_VALIDO.exec(String(valor ?? '').trim());
  if (!m) return null;
  const anio = Number(m[1]);
  if (anio < PRIMER_ANIO_DE_EXPERIENCIA) return null;
  const mes = `${m[1]}-${m[2]}`;
  return mes > hoy ? null : mes;
}

/**
 * Lo que se guarda: los puestos válidos, ordenados (los actuales primero, después del más nuevo al más viejo), y por qué se descartó cada uno que no.
 * Un puesto sin «qué hacía» o sin fecha de inicio no se guarda; una fecha futura o un «hasta» anterior al «desde» tampoco.
 */
export function sanearExperiencia(valor: unknown, hoy = mesDeHoy()): { experiencia: PuestoDeExperiencia[]; errores: string[] } {
  const lista = Array.isArray(valor) ? valor : [];
  const errores: string[] = [];
  if (lista.length > MAXIMO_DE_PUESTOS) errores.push(`Se pueden cargar hasta ${MAXIMO_DE_PUESTOS} puestos.`);
  const experiencia: PuestoDeExperiencia[] = [];
  lista.slice(0, MAXIMO_DE_PUESTOS).forEach((crudo, i) => {
    const p = (crudo && typeof crudo === 'object' ? crudo : {}) as Record<string, unknown>;
    const numero = `Puesto ${i + 1}`;
    const puesto = textoPlano(p.puesto, LARGOS_MAXIMOS.puesto);
    if (!puesto) {
      errores.push(`${numero}: falta qué hacías.`);
      return;
    }
    const desde = mesValido(p.desde, hoy);
    if (!desde) {
      errores.push(`${numero} («${puesto}»): la fecha de inicio tiene que ser un mes entre ${PRIMER_ANIO_DE_EXPERIENCIA} y hoy.`);
      return;
    }
    const actual = p.actual === true;
    let hasta: string | null = null;
    if (!actual) {
      hasta = mesValido(p.hasta, hoy);
      if (!hasta) {
        errores.push(`${numero} («${puesto}»): falta hasta cuándo (o marcá «Trabajo acá actualmente»).`);
        return;
      }
      if (hasta < desde) {
        errores.push(`${numero} («${puesto}»): la fecha de fin es anterior a la de inicio.`);
        return;
      }
    }
    const id = typeof p.id === 'string' && /^[A-Za-z0-9-]{1,40}$/.test(p.id) ? p.id : `p${i + 1}-${desde}`;
    experiencia.push({ id, puesto, lugar: textoPlano(p.lugar, LARGOS_MAXIMOS.lugar), desde, hasta, actual, descripcion: textoPlano(p.descripcion, LARGOS_MAXIMOS.descripcion, true) });
  });
  experiencia.sort((a, b) => (a.actual !== b.actual ? (a.actual ? -1 : 1) : (b.hasta ?? b.desde).localeCompare(a.hasta ?? a.desde) || b.desde.localeCompare(a.desde)));
  // Ids repetidos (dos puestos copiados): el segundo recibe uno propio.
  const vistos = new Set<string>();
  for (const [i, p] of experiencia.entries()) {
    if (vistos.has(p.id)) p.id = `${p.id}-${i + 1}`;
    vistos.add(p.id);
  }
  return { experiencia, errores };
}

/** «marzo 2021». */
export function textoDelMes(mes: string | null): string {
  const m = MES_VALIDO.exec(String(mes ?? ''));
  return m ? `${MESES[Number(m[2]) - 1]} ${m[1]}` : '';
}

/** Cuántos meses van de `desde` a `hasta` (incluidos los dos). */
export function mesesEntre(desde: string, hasta: string): number {
  const [a1, m1] = desde.split('-').map(Number);
  const [a2, m2] = hasta.split('-').map(Number);
  return Math.max(1, (a2 - a1) * 12 + (m2 - m1) + 1);
}

/** «3 años y 2 meses», «8 meses», «1 año». */
export function textoDeLaDuracion(meses: number): string {
  const anios = Math.floor(meses / 12);
  const resto = meses % 12;
  const a = anios === 1 ? '1 año' : anios > 1 ? `${anios} años` : '';
  const m = resto === 1 ? '1 mes' : resto > 1 ? `${resto} meses` : '';
  return a && m ? `${a} y ${m}` : a || m;
}

/** «marzo 2021 – actualidad · 3 años y 9 meses». */
export function textoDelPeriodo(p: Pick<PuestoDeExperiencia, 'desde' | 'hasta' | 'actual'>, hoy = mesDeHoy()): string {
  const fin = p.actual || !p.hasta ? hoy : p.hasta;
  const rango = `${textoDelMes(p.desde)} – ${p.actual || !p.hasta ? 'actualidad' : textoDelMes(p.hasta)}`;
  return `${rango} · ${textoDeLaDuracion(mesesEntre(p.desde, fin))}`;
}

/** Lo que el perfil PÚBLICO manda de esta sección: nada si está apagada. */
export function experienciaParaElPerfilPublico(u: { showExperience?: boolean | null; profileExperience?: unknown; cvFile?: string | null }): {
  experiencia?: PuestoDeExperiencia[];
  tieneCurriculum?: boolean;
} {
  if (u.showExperience !== true) return {};
  return { experiencia: sanearExperiencia(u.profileExperience).experiencia, tieneCurriculum: !!u.cvFile };
}
