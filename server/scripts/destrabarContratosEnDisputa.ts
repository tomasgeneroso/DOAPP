/**
 * Destraba los contratos que siguen «en disputa» aunque el reclamo se cerró sin medidas. Por defecto solo muestra qué haría.
 *
 * Uso (en el servidor, desde la carpeta de la app):
 *   npx tsx server/scripts/destrabarContratosEnDisputa.ts [--aplicar]
 */
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import { initDatabase } from '../config/database.js';
import { conSistema } from '../db/contextoRls.js';
import { esPermisoDenegado, explicarPermisoDenegado } from '../services/permisosDeLaBase.js';
import { destrabarContratosEnDisputa } from '../services/disputeResolution.js';

const carpeta = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.join(carpeta, '../../.env') });

initDatabase()
  .then(() => conSistema(() => destrabarContratosEnDisputa(process.argv.includes('--aplicar'))))
  .catch(async (e) => {
    console.error('Error:', esPermisoDenegado(e) ? await explicarPermisoDenegado(e) : e?.message || e);
    process.exitCode = 1;
  })
  .finally(() => setTimeout(() => process.exit(), 500));
