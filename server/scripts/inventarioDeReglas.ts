/**
 * Imprime el inventario de reglas de negocio (qué regla, quién la decidió, dónde está escrita, qué puertas y pantallas la tocan, qué prueba la vigila)
 * y la lista de archivos que escriben contratos. Solo LEE: no toca la base ni ningún archivo.
 *
 *   npx tsx server/scripts/inventarioDeReglas.ts            # todo
 *   npx tsx server/scripts/inventarioDeReglas.ts --pendientes   # solo lo que todavía no se cumple en todas las puertas
 */
import { INVENTARIO_DE_REGLAS, inventarioComoTexto, reglasConPendientes } from '../../shared/reglas/inventarioDeReglas.js';
import { PUERTAS_QUE_ESCRIBEN_EL_CONTRATO } from '../../shared/reglas/puertasDelContrato.js';

const soloPendientes = process.argv.includes('--pendientes');
const reglas = soloPendientes ? reglasConPendientes() : INVENTARIO_DE_REGLAS;

console.log(`Reglas de negocio anotadas: ${INVENTARIO_DE_REGLAS.length} (con algo pendiente: ${reglasConPendientes().length})\n`);
console.log(reglas.length ? inventarioComoTexto(reglas) : 'No hay reglas con pendientes.');

if (!soloPendientes) {
  console.log(`\nArchivos del servidor que escriben contratos: ${PUERTAS_QUE_ESCRIBEN_EL_CONTRATO.length}\n`);
  for (const p of PUERTAS_QUE_ESCRIBEN_EL_CONTRATO) console.log(`- ${p.archivo} [${p.quien.join(', ')}]: ${p.que}`);
}
