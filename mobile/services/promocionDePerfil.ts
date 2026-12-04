import { get } from './api';
import { rendimientoDe, type Lectura, type Rendimiento } from '../../shared/promocion/rendimiento';

/**
 * «Cómo te va» de la promoción del perfil, en la app (pedido del dueño, 2026-12-02: estadísticas de las promociones; la web ya lo tenía en Configuración → Promoción). Es de SOLO LECTURA:
 * `GET /api/profile-promotion/mine` trae los días de promoción de la persona y un `resumen` que calcula el servidor con `shared/promocion/rendimiento.ts` (fuente única de las fórmulas y de la
 * lectura). Los números se miden SIN personas (Política de Privacidad 1.5). Mirar o tocar la propia tarjeta no suma. Contratar días se hace desde la web.
 */
export interface DiaDePromocion {
  id: string;
  startDate: string;
  endDate: string;
  status: string;
  paymentStatus: string;
  totalPrice: number;
  impressions: number;
  clicks: number;
  ctr: number | null;
  visits: number;
  bounces: number;
  visitSeconds: number;
  contacts: number;
}

export interface ResumenDePromocion {
  total: Rendimiento;
  referencia: Rendimiento | null;
  lectura: Lectura[];
  diasContados: number;
}

export interface MisPromociones {
  dias: DiaDePromocion[];
  /** Null si todavía no hay días ya empezados (no hay nada que resumir). */
  resumen: ResumenDePromocion | null;
}

const numero = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

export function normalizarDia(p: any): DiaDePromocion | null {
  if (!p || !p.id) return null;
  const ctr = p.ctr === null || p.ctr === undefined ? null : Number(p.ctr);
  return {
    id: String(p.id),
    startDate: String(p.startDate ?? ''),
    endDate: String(p.endDate ?? ''),
    status: String(p.status ?? ''),
    paymentStatus: String(p.paymentStatus ?? ''),
    totalPrice: numero(p.totalPrice),
    impressions: numero(p.impressions),
    clicks: numero(p.clicks),
    ctr: ctr !== null && Number.isFinite(ctr) ? ctr : null,
    visits: numero(p.visits),
    bounces: numero(p.bounces),
    visitSeconds: numero(p.visitSeconds),
    contacts: numero(p.contacts),
  };
}

/** Lo que contesta `/mine`, o null si no es una respuesta buena (falla de red o de permisos: se dice que no se pudo cargar). */
export function interpretarMisPromociones(res: any): MisPromociones | null {
  if (res?.success !== true || !Array.isArray(res?.data)) return null;
  const r = res.resumen;
  const resumen: ResumenDePromocion | null =
    r && typeof r === 'object' && r.total && typeof r.total === 'object'
      ? { total: r.total as Rendimiento, referencia: (r.referencia as Rendimiento | null) ?? null, lectura: Array.isArray(r.lectura) ? (r.lectura as Lectura[]) : [], diasContados: numero(r.diasContados) }
      : null;
  return { dias: res.data.map(normalizarDia).filter((d: DiaDePromocion | null): d is DiaDePromocion => !!d), resumen };
}

export const traerMisPromociones = async (): Promise<MisPromociones | null> => interpretarMisPromociones(await get<any>('/profile-promotion/mine'));

export const porcentaje = (n: number | null | undefined): string => (n === null || n === undefined ? '—' : `${String(n).replace('.', ',')}%`);
export const pesos = (n: number): string => 'ARS $' + Math.round(n).toLocaleString('es-AR');

export interface DatoDelResumen {
  clave: string;
  titulo: string;
  valor: string;
  /** Debajo del número: qué significa, o QUÉ FALTA si no se pudo calcular (nunca un cero inventado). */
  detalle?: string;
}

/** Los ocho números de «Cómo te va», en el mismo orden y con las mismas palabras que la web. */
export function datosDelResumen(resumen: ResumenDePromocion): DatoDelResumen[] {
  const r = resumen.total;
  const ref = resumen.referencia;
  const o = (valor: string, detalle: string | undefined, falta: string | undefined): string | undefined => (valor === '—' ? falta : detalle);
  const tiempo = r.segundosPromedio === null ? '—' : `${r.segundosPromedio} s`;
  const rebote = porcentaje(r.tasaDeRebote);
  const clic = r.costoPorClic === null ? '—' : pesos(r.costoPorClic);
  const mensaje = r.costoPorContacto === null ? '—' : pesos(r.costoPorContacto);
  return [
    { clave: 'vistas', titulo: 'Veces que se mostró', valor: String(r.vistas), detalle: 'en el inicio' },
    {
      clave: 'clics',
      titulo: 'Veces que la tocaron',
      valor: String(r.clics),
      detalle: r.ctr !== null ? `${porcentaje(r.ctr)} de las vistas${ref?.ctr != null ? ` · promedio ${porcentaje(ref.ctr)}` : ''}` : undefined,
    },
    { clave: 'visitas', titulo: 'Entraron a tu perfil', valor: String(r.visitas), detalle: 'visitas medidas' },
    { clave: 'tiempo', titulo: 'Tiempo que se quedan', valor: tiempo, detalle: o(tiempo, 'en promedio', r.falta.segundosPromedio) },
    { clave: 'rebote', titulo: 'Se van enseguida', valor: rebote, detalle: o(rebote, `${r.rebotes} de ${r.visitas}, en menos de 10 s`, r.falta.tasaDeRebote) },
    {
      clave: 'contactos',
      titulo: 'Te escribieron',
      valor: String(r.contactos),
      detalle: r.tasaDeContacto !== null ? `${porcentaje(r.tasaDeContacto)} de las visitas` : undefined,
    },
    { clave: 'costoPorClic', titulo: 'Costo por clic', valor: clic, detalle: o(clic, 'con IVA', r.falta.costoPorClic) },
    { clave: 'costoPorMensaje', titulo: 'Costo por mensaje', valor: mensaje, detalle: o(mensaje, 'con IVA', r.falta.costoPorContacto) },
  ];
}

/** El renglón de un día de promoción: lo que pasó después del clic, solo si se midió alguna visita. */
export function detalleDelDia(d: DiaDePromocion): string | null {
  const r = rendimientoDe({ impressions: d.impressions, clicks: d.clicks, visits: d.visits, bounces: d.bounces, visitSeconds: d.visitSeconds, contacts: d.contacts });
  if (r.visitas <= 0) return null;
  return `${r.visitas} ${r.visitas === 1 ? 'visita' : 'visitas'} · ${porcentaje(r.tasaDeRebote)} se fue enseguida · ${r.segundosPromedio ?? '—'} s · ${r.contactos} ${r.contactos === 1 ? 'mensaje' : 'mensajes'}`;
}

/** Lo que se dice del pago de un día: «falta pagar» o su estado. */
export const estadoDelDia = (d: DiaDePromocion): string => (d.paymentStatus === 'paid' ? d.status : 'falta pagar');

export const NOTA_DE_MEDICION =
  'Todo se mide sin saber quién es cada persona. «Se van enseguida» cuenta a quien entra a tu perfil y sale en menos de 10 segundos sin escribirte. Mirar o tocar tu propia tarjeta no suma.';

export const NOTA_PARA_CONTRATAR = 'Para promocionar tu perfil o reservar más días, entrá a doapparg.com desde el navegador (Configuración → Promoción).';
