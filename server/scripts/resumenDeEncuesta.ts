/**
 * Lee los resultados de la encuesta de mercado. Solo LEE (no escribe nada) y muestra totales: las respuestas se guardan sin correo, nombre, dirección de internet ni hora.
 * Se corre en el servidor, desde la carpeta de la app:
 *
 *   npx tsx server/scripts/resumenDeEncuesta.ts                 # totales por pregunta, de la versión vigente de la encuesta
 *   npx tsx server/scripts/resumenDeEncuesta.ts --textos        # además, lo que la gente escribió (localidad, precio máximo, comentarios)
 *   npx tsx server/scripts/resumenDeEncuesta.ts --version=3.0   # otra versión de la encuesta
 *   npx tsx server/scripts/resumenDeEncuesta.ts --csv > encuesta.csv   # una fila por respuesta (para planilla), con las celdas a salvo de fórmulas
 *
 * También cuenta los regalos (enviados, sin enviar, canjeados, vencidos): números sueltos, nunca correos.
 */
import { initDatabase, sequelize } from '../config/database.js';
import { SurveyResponse } from '../models/sql/SurveyResponse.model.js';
import { SurveyGift } from '../models/sql/SurveyGift.model.js';
import { celdaCsv } from '../utils/csvSeguro.js';
import { VERSION_DE_LA_ENCUESTA, type Respuestas } from '../../shared/encuesta/preguntas.js';
import { PREGUNTAS_EN_ORDEN, resumirRespuestas, textoDeLaRespuesta } from '../../shared/encuesta/resumen.js';
import { Op } from 'sequelize';

const argumento = (nombre: string): string | undefined => process.argv.find((a) => a.startsWith(`--${nombre}=`))?.slice(nombre.length + 3);

async function main(): Promise<void> {
  await initDatabase();
  const version = argumento('version') ?? VERSION_DE_LA_ENCUESTA;
  const filas = await SurveyResponse.findAll({ where: { surveyVersion: version }, order: [['day', 'ASC']], raw: true });
  const respuestas = filas.map((f: any) => f.answers as Respuestas);

  if (process.argv.includes('--csv')) {
    console.log(['dia', 'version', ...PREGUNTAS_EN_ORDEN.map((p) => p.id)].map(celdaCsv).join(','));
    for (const f of filas as any[]) console.log([f.day, f.surveyVersion, ...PREGUNTAS_EN_ORDEN.map((p) => textoDeLaRespuesta(f.answers?.[p.id]))].map(celdaCsv).join(','));
    await sequelize.close();
    process.exit(0);
  }

  const resumen = resumirRespuestas(respuestas);
  const conTextos = process.argv.includes('--textos');
  console.log(`Encuesta versión ${version}: ${resumen.total} respuestas.`);
  if (resumen.aviso) console.log(`⚠ ${resumen.aviso}`);
  let seccion = '';
  for (const p of resumen.preguntas) {
    if (p.seccion !== seccion) {
      seccion = p.seccion;
      console.log(`\n=== ${seccion} ===`);
    }
    console.log(`\n${p.titulo}  (contestaron ${p.contestaron})`);
    if (p.contestaron === 0) {
      console.log('  Sin datos: nadie la contestó.');
      continue;
    }
    for (const o of p.opciones ?? []) console.log(`  ${String(o.porcentaje).padStart(5)} %  ${String(o.cantidad).padStart(4)}  ${o.opcion}`);
    if (!p.opciones) {
      if (conTextos) for (const t of p.textos ?? []) console.log(`  - ${t.replace(/\s+/g, ' ')}`);
      else console.log('  (texto libre: agregá --textos para leerlo)');
    }
  }

  const ahora = new Date();
  const [enviados, sinEnviar, canjeados, vencidos, total] = await Promise.all([
    SurveyGift.count({ where: { sentAt: { [Op.ne]: null } } as never }),
    SurveyGift.count({ where: { sentAt: null } as never }),
    SurveyGift.count({ where: { redeemedAt: { [Op.ne]: null } } as never }),
    SurveyGift.count({ where: { redeemedAt: null, expiresAt: { [Op.lte]: ahora } } as never }),
    SurveyGift.count(),
  ]);
  console.log(`\n=== Regalos ===\n  pedidos: ${total} · enviados: ${enviados} · sin enviar: ${sinEnviar} · canjeados: ${canjeados} · vencidos sin canjear: ${vencidos}`);
  await sequelize.close();
  process.exit(0);
}

main().catch((e) => {
  console.error('No se pudo:', e?.message);
  process.exit(1);
});
