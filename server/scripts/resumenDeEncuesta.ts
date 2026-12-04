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
import { contarRegalos, csvDeLaEncuesta, resultadosDeLaEncuesta } from '../services/resultadosDeEncuesta.js';
import { VERSION_DE_LA_ENCUESTA } from '../../shared/encuesta/preguntas.js';

const argumento = (nombre: string): string | undefined => process.argv.find((a) => a.startsWith(`--${nombre}=`))?.slice(nombre.length + 3);

async function main(): Promise<void> {
  await initDatabase();
  const version = argumento('version') ?? VERSION_DE_LA_ENCUESTA;

  if (process.argv.includes('--csv')) {
    console.log(await csvDeLaEncuesta(version));
    await sequelize.close();
    process.exit(0);
  }

  const conTextos = process.argv.includes('--textos');
  const { resumen } = await resultadosDeLaEncuesta({ version, conTextos });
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

  const r = await contarRegalos();
  console.log(`\n=== Regalos ===\n  pedidos: ${r.pedidos} · enviados: ${r.enviados} · sin enviar: ${r.sinEnviar} · canjeados: ${r.canjeados} · vencidos sin canjear: ${r.vencidos}`);
  await sequelize.close();
  process.exit(0);
}

main().catch((e) => {
  console.error('No se pudo:', e?.message);
  process.exit(1);
});
