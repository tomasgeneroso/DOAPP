import { Op } from 'sequelize';
import { Advertisement } from '../models/sql/Advertisement.model.js';
import { conSistema } from '../db/contextoRls.js';
import { diaArgentino } from '../../shared/fechas/zonaArgentina.js';
import {
  MINIMO_PARA_LA_REFERENCIA,
  leerElRendimiento,
  leerParaElEquipo,
  rendimientoDe,
  sumarContadores,
  type ContadoresDePromocion,
  type Lectura,
  type Rendimiento,
} from '../../shared/promocion/rendimiento.js';

/**
 * Rendimiento de las promociones de perfil (pedido del dueño, 2026-12-02). Qué mide cada número y cómo se lee: `shared/promocion/rendimiento.ts`.
 * Cuentan los días ya pagos y YA EMPEZADOS (un día que todavía no corrió no tiene vistas, pero sí precio: contarlo haría parecer carísimo cada clic).
 */
const ATRIBUTOS = ['id', 'advertiserId', 'startDate', 'impressions', 'clicks', 'visits', 'bounces', 'visitSeconds', 'contacts', 'totalPrice'] as const;

const comoContadores = (a: any): ContadoresDePromocion => ({
  impressions: Number(a.impressions) || 0,
  clicks: Number(a.clicks) || 0,
  visits: Number(a.visits) || 0,
  bounces: Number(a.bounces) || 0,
  visitSeconds: Number(a.visitSeconds) || 0,
  contacts: Number(a.contacts) || 0,
  totalPrice: Number(a.totalPrice) || 0,
});

const diasPagosYEmpezados = (extra: Record<string, unknown> = {}) =>
  ({ adType: 'profile', paymentStatus: 'paid', status: { [Op.ne]: 'rejected' }, startDate: { [Op.lte]: new Date() }, ...extra }) as any;

/** El rendimiento del conjunto de las demás promociones, para comparar. null si todavía no hay vistas suficientes (no se compara contra casi nada). */
export async function referenciaDeLaPlataforma(excluirUsuarioId?: string): Promise<Rendimiento | null> {
  const filas = await conSistema(() =>
    Advertisement.findAll({
      where: diasPagosYEmpezados(excluirUsuarioId ? { advertiserId: { [Op.ne]: excluirUsuarioId } } : {}),
      attributes: [...ATRIBUTOS],
    }),
  );
  const r = rendimientoDe(sumarContadores(filas.map(comoContadores)));
  return r.vistas >= MINIMO_PARA_LA_REFERENCIA ? r : null;
}

export interface ResumenDeMisPromociones {
  total: Rendimiento;
  referencia: Rendimiento | null;
  lectura: Lectura[];
  /** Los días ya empezados que entran en la cuenta. */
  diasContados: number;
}

/** Lo que ve QUIEN PAGÓ: el total de sus días, contra el promedio de las demás promociones, y qué dicen los números. */
export async function resumenDeMisPromociones(usuarioId: string): Promise<ResumenDeMisPromociones> {
  const mias = await conSistema(() => Advertisement.findAll({ where: diasPagosYEmpezados({ advertiserId: usuarioId }), attributes: [...ATRIBUTOS] }));
  const total = rendimientoDe(sumarContadores(mias.map(comoContadores)));
  const referencia = await referenciaDeLaPlataforma(usuarioId);
  return { total, referencia, lectura: leerElRendimiento(total, referencia), diasContados: mias.length };
}

export interface FilaDelPanel {
  clave: string;
  etiqueta: string;
  dias: number;
  pagado: number;
  rendimiento: Rendimiento;
}

export interface PanelDelEquipo {
  desde: string;
  hasta: string;
  totales: Rendimiento & { pagado: number; promociones: number };
  porDia: FilaDelPanel[];
  porPersona: FilaDelPanel[];
  lectura: Lectura[];
  /** Cuántos días de promoción tienen visitas medidas: los anteriores a esta medición solo traen vistas y clics. */
  cobertura: { promociones: number; conVisitasMedidas: number };
}

/** Lo que ve EL EQUIPO: el total del período, por día y por persona, y qué dicen los números sobre el producto. */
export async function panelDelEquipo(dias = 30): Promise<PanelDelEquipo> {
  const tope = Math.min(365, Math.max(1, Math.round(dias) || 30));
  const desde = new Date(Date.now() - tope * 86_400_000);
  const filas: any[] = await conSistema(() =>
    Advertisement.findAll({
      where: diasPagosYEmpezados({ startDate: { [Op.gte]: desde, [Op.lte]: new Date() } }),
      attributes: [...ATRIBUTOS],
      include: [{ association: 'advertiser', attributes: ['id', 'name', 'username'], required: false }],
      order: [['startDate', 'DESC']],
    }),
  );

  const agrupar = (clave: (f: any) => string, etiqueta: (f: any) => string): FilaDelPanel[] => {
    const grupos = new Map<string, { etiqueta: string; filas: any[] }>();
    for (const f of filas) {
      const k = clave(f);
      const g = grupos.get(k) ?? { etiqueta: etiqueta(f), filas: [] };
      g.filas.push(f);
      grupos.set(k, g);
    }
    return [...grupos.entries()].map(([k, g]) => {
      const sumados = sumarContadores(g.filas.map(comoContadores));
      return { clave: k, etiqueta: g.etiqueta, dias: g.filas.length, pagado: sumados.totalPrice ?? 0, rendimiento: rendimientoDe(sumados) };
    });
  };

  const sumaTotal = sumarContadores(filas.map(comoContadores));
  const totales = rendimientoDe(sumaTotal);
  return {
    desde: diaArgentino(desde),
    hasta: diaArgentino(new Date()),
    totales: { ...totales, pagado: sumaTotal.totalPrice ?? 0, promociones: filas.length },
    porDia: agrupar((f) => diaArgentino(f.startDate), (f) => diaArgentino(f.startDate)).sort((a, b) => b.clave.localeCompare(a.clave)),
    porPersona: agrupar(
      (f) => String(f.advertiserId),
      (f) => f.advertiser?.name || 'Sin nombre',
    )
      .sort((a, b) => b.rendimiento.vistas - a.rendimiento.vistas)
      .slice(0, 30),
    lectura: leerParaElEquipo(totales),
    cobertura: { promociones: filas.length, conVisitasMedidas: filas.filter((f) => Number(f.visits) > 0).length },
  };
}
