import { Op, fn, col } from 'sequelize';
import { SurveyResponse } from '../models/sql/SurveyResponse.model.js';
import { SurveyGift } from '../models/sql/SurveyGift.model.js';
import { celdaCsv } from '../utils/csvSeguro.js';
import { VERSION_DE_LA_ENCUESTA, type Respuestas } from '../../shared/encuesta/preguntas.js';
import { PREGUNTAS_EN_ORDEN, resumirRespuestas, textoDeLaRespuesta, type RegalosDeLaEncuesta, type ResultadosDeLaEncuesta } from '../../shared/encuesta/resumen.js';

/**
 * Los resultados de la encuesta de mercado para el panel de marketing y para el script del servidor (pedido del dueño, 2026-12-05: «los resultados de la encuesta debo
 * poder verlos en el admin panel»). UNA sola cuenta: la pantalla y `server/scripts/resumenDeEncuesta.ts` leen de acá, así no se separan.
 *
 * Solo TOTALES: las respuestas se guardan sin correo, nombre, dirección de internet ni hora (Política de privacidad 1.6) y los regalos se cuentan sin mostrar ningún correo.
 * Lo que la gente escribió (localidad, precio máximo, comentarios) NO viaja salvo que se pida (`conTextos`): puede traer algún dato que la persona decidió contar.
 */

/** Cuántos regalos hay en cada situación: números sueltos, nunca correos. */
export async function contarRegalos(ahora: Date = new Date()): Promise<RegalosDeLaEncuesta> {
  const [pedidos, enviados, sinEnviar, canjeados, vencidos] = await Promise.all([
    SurveyGift.count(),
    SurveyGift.count({ where: { sentAt: { [Op.ne]: null } } as never }),
    SurveyGift.count({ where: { sentAt: null } as never }),
    SurveyGift.count({ where: { redeemedAt: { [Op.ne]: null } } as never }),
    SurveyGift.count({ where: { redeemedAt: null, expiresAt: { [Op.lte]: ahora } } as never }),
  ]);
  return { pedidos, enviados, sinEnviar, canjeados, vencidos };
}

/** Las versiones de la encuesta que tienen respuestas, más la vigente aunque todavía no tenga ninguna. */
async function versionesGuardadas(): Promise<string[]> {
  const filas = (await SurveyResponse.findAll({ attributes: [[fn('DISTINCT', col('survey_version')), 'version']], raw: true })) as unknown as Array<{ version: string }>;
  const todas = new Set<string>(filas.map((f) => f.version));
  todas.add(VERSION_DE_LA_ENCUESTA);
  return [...todas].sort().reverse();
}

export async function resultadosDeLaEncuesta(opciones: { version?: string; conTextos?: boolean } = {}): Promise<ResultadosDeLaEncuesta> {
  const version = opciones.version || VERSION_DE_LA_ENCUESTA;
  const filas = (await SurveyResponse.findAll({ where: { surveyVersion: version }, attributes: ['answers'], raw: true })) as unknown as Array<{ answers: Respuestas }>;
  const resumen = resumirRespuestas(filas.map((f) => f.answers ?? {}));
  if (!opciones.conTextos) {
    // Lo escrito no sale: queda solo el total de quienes lo escribieron (`contestaron`).
    for (const p of resumen.preguntas) delete p.textos;
  }
  const porDia = (await SurveyResponse.findAll({
    where: { surveyVersion: version },
    attributes: ['day', [fn('COUNT', col('id')), 'cantidad']],
    group: ['day'],
    order: [['day', 'DESC']],
    limit: 30,
    raw: true,
  })) as unknown as Array<{ day: string; cantidad: string | number }>;
  return {
    version,
    versionVigente: VERSION_DE_LA_ENCUESTA,
    versiones: await versionesGuardadas(),
    resumen,
    porDia: porDia.map((d) => ({ dia: String(d.day), cantidad: Number(d.cantidad) })),
    regalos: await contarRegalos(),
  };
}

/** Una fila por respuesta (día y lo contestado), para planilla; las celdas van a salvo de fórmulas (`celdaCsv`). */
export async function csvDeLaEncuesta(version: string = VERSION_DE_LA_ENCUESTA): Promise<string> {
  const filas = (await SurveyResponse.findAll({ where: { surveyVersion: version }, order: [['day', 'ASC']], raw: true })) as unknown as Array<{ day: string; surveyVersion: string; answers: Respuestas }>;
  const lineas = [['dia', 'version', ...PREGUNTAS_EN_ORDEN.map((p) => p.id)].map(celdaCsv).join(',')];
  for (const f of filas) lineas.push([f.day, f.surveyVersion, ...PREGUNTAS_EN_ORDEN.map((p) => textoDeLaRespuesta(f.answers?.[p.id]))].map(celdaCsv).join(','));
  return lineas.join('\n');
}
