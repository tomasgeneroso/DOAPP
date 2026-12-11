/**
 * Pone una imagen de ejemplo de su rubro a los trabajos de staging que no tienen ninguna foto (ver server/utils/fotosDeEjemplo.ts).
 *
 *   npx tsx server/scripts/fotosDeEjemploEnStaging.ts            → vista previa (no toca nada)
 *   npx tsx server/scripts/fotosDeEjemploEnStaging.ts --aplicar  → copia las imágenes a uploads/job-images y las guarda en los trabajos
 *   npx tsx server/scripts/fotosDeEjemploEnStaging.ts --quitar --aplicar → las saca (deja las fotos que alguien haya subido)
 *
 * Solo corre en staging o en una base local de desarrollo o de pruebas; contra la base de producción se niega. Seguro de repetir: un
 * trabajo que ya tiene fotos (de ejemplo o reales) no se vuelve a tocar. Las imágenes salen de server/assets/trabajosDeEjemplo/
 * (se generan con `node scripts/ilustraciones/generar.mjs`).
 */
import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const carpeta = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.join(carpeta, '../../.env') });

const aplicar = process.argv.includes('--aplicar');
const quitar = process.argv.includes('--quitar');
const ORIGEN = path.join(carpeta, '../assets/trabajosDeEjemplo');

async function main(): Promise<void> {
  const { puedeCorrer, planParaPoner, planParaQuitar, CARPETA_DE_FOTOS, PREFIJO_DE_EJEMPLO } = await import('../utils/fotosDeEjemplo.js');
  const permiso = puedeCorrer(process.env);
  if (!permiso.ok) {
    console.error(`No se corre: ${permiso.motivo}`);
    process.exit(1);
  }

  const { initDatabase, sequelize } = await import('../config/database.js');
  const { Job } = await import('../models/sql/Job.model.js');
  const { conSistema } = await import('../db/contextoRls.js');
  await initDatabase();

  await conSistema(async () => {
    const trabajos = await Job.findAll({ attributes: ['id', 'title', 'category', 'images', 'imageCaptions'] });
    const plan = quitar ? planParaQuitar(trabajos.map((t) => t.toJSON() as any)) : planParaPoner(trabajos.map((t) => t.toJSON() as any));
    const porRubro = new Map<string, number>();
    for (const c of plan) porRubro.set(c.rubro, (porRubro.get(c.rubro) || 0) + 1);

    console.log(`Base: ${permiso.base} · ${trabajos.length} trabajos · ${plan.length} ${quitar ? 'con imágenes de ejemplo para sacar' : 'sin fotos'}.`);
    for (const [rubro, n] of [...porRubro].sort((a, b) => b[1] - a[1])) console.log(`  ${rubro}: ${n}`);
    if (!aplicar) {
      console.log(`Vista previa: no se cambió nada. Con --aplicar se ${quitar ? 'sacan' : 'ponen'}.`);
      return;
    }

    if (!quitar) {
      const destino = path.join(process.cwd(), 'uploads', CARPETA_DE_FOTOS);
      fs.mkdirSync(destino, { recursive: true });
      for (const rubro of porRubro.keys()) {
        const desde = path.join(ORIGEN, `${rubro}.jpg`);
        if (!fs.existsSync(desde)) throw new Error(`Falta ${desde}: corré node scripts/ilustraciones/generar.mjs`);
        fs.copyFileSync(desde, path.join(destino, `${PREFIJO_DE_EJEMPLO}${rubro}.jpg`));
      }
    }
    // Sin hooks: las validaciones del trabajo (fechas, presupuesto) rechazan trabajos de prueba viejos, y acá solo cambian las fotos.
    for (const c of plan) {
      await Job.update({ images: c.images, imageCaptions: c.imageCaptions } as any, { where: { id: c.id }, hooks: false, validate: false } as any);
    }
    console.log(`Listo: ${plan.length} trabajos ${quitar ? 'sin las imágenes de ejemplo' : 'con imagen de ejemplo'}.`);
  });
  await sequelize.close();
}

// process.exit: al importar los modelos quedan temporizadores vivos y el script no terminaba solo.
main().then(() => process.exit(0)).catch((e) => {
  console.error(e);
  process.exit(1);
});
