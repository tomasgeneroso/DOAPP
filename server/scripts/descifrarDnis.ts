/**
 * Vuelta atrás de spec 001, H2: deja en claro los DNI cifrados, para poder correr el `down` de la migración 20261216100000.
 * Necesita la MISMA `ENCRYPTION_KEY` con la que se cifraron. Uso: npx tsx server/scripts/descifrarDnis.ts
 */
import { sequelize } from '../config/database.js';
import { descifrarDnis } from '../services/dniExistentes.js';

const n = await descifrarDnis();
console.log(`Descifrados: ${n}. Ahora se puede correr el down de la migración 20261216100000.`);
await sequelize.close();
process.exit(0);
