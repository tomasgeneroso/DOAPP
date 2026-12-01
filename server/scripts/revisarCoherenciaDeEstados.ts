/**
 * Revisa que cada trabajo coincida con sus contratos y postulaciones, y arregla los que no. Por defecto NO cambia nada.
 *
 * Uso (en el servidor, desde la carpeta de la app):
 *   npx tsx server/scripts/revisarCoherenciaDeEstados.ts                       lista los que no coinciden
 *   npx tsx server/scripts/revisarCoherenciaDeEstados.ts --publicacion=<id>    muestra ese trabajo y las dos formas de arreglarlo
 *   ... --publicacion=<id> --accion=contratar|reabrir [--persona=<id>]         vista previa de la acción
 *   ... --aplicar                                                              hace el cambio
 */
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import { initDatabase } from '../config/database.js';
import { esPermisoDenegado, explicarPermisoDenegado } from '../services/permisosDeLaBase.js';
import { idCompletoDePublicacion } from '../services/vinculosDeId.js';
import { listarIncoherencias, corregirLoSeguro, repararTrabajo, type Accion } from '../services/reparacionDeEstados.js';

const carpeta = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.join(carpeta, '../../.env') });

const arg = (nombre: string) => process.argv.find((a) => a.startsWith(`--${nombre}=`))?.slice(nombre.length + 3);
const aplicar = process.argv.includes('--aplicar');

initDatabase()
  .then(async () => {
    const publicacion = arg('publicacion');
    const accion = arg('accion');
    if (accion && accion !== 'contratar' && accion !== 'reabrir') throw new Error('--accion tiene que ser «contratar» o «reabrir».');
    if (!publicacion) {
      if ((await listarIncoherencias()) > 0) await corregirLoSeguro(aplicar);
      return;
    }
    await repararTrabajo({ jobId: await idCompletoDePublicacion(publicacion), accion: accion as Accion | undefined, persona: arg('persona'), aplicar });
  })
  .catch(async (e) => {
    console.error('Error:', esPermisoDenegado(e) ? await explicarPermisoDenegado(e) : e?.message || e);
    process.exitCode = 1;
  })
  .finally(() => setTimeout(() => process.exit(), 500));
