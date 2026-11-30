#!/usr/bin/env node
/**
 * La puerta rápida: se corre después de CADA tanda de cambios, no recién al final, para encontrar el error cuando recién se cometió.
 * Elige qué correr según lo que cambió respecto del último commit y muestra SOLO lo que falla.
 *
 *   npm run puerta                 tipos + guardas + pruebas relacionadas con lo cambiado
 *   npm run puerta -- --sin-base   sin las pruebas que usan la base de datos
 *
 * No reemplaza la corrida completa antes de subir (npm test, las tandas de integración y los recorridos en el navegador).
 */
import { spawnSync, execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';

const sinBase = process.argv.includes('--sin-base');
// Sin la salida de errores de git: en Windows avisa por cada archivo del fin de línea y tapa lo que importa.
const git = (...a) => execFileSync('git', a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).split('\n').map((s) => s.trim()).filter(Boolean);
const cambiados = [...new Set([...git('diff', '--name-only', 'HEAD'), ...git('ls-files', '--others', '--exclude-standard')])].filter((f) => existsSync(f));

/** Cada una existe por una clase de error que ya pasó. Se corren siempre: son rápidas. */
const GUARDAS = [
  'columnasFantasma', 'tiposDePagoEnTodasLasPuertas', 'modelosConMigracion', 'entornoEsquema', 'urlDeLaApiDelBuild', 'nadaEnSilencio',
  'administracionEnVivo', 'destinosDeLaWeb', 'datosPersonalesAfuera', 'promesasDeVerificacion', 'legal/terminosSincronizados', 'legal/correosDelDominio',
].map((n) => `tests/${n}.test.ts`).filter((f) => existsSync(f));
const GUARDAS_CON_BASE = ['tests/integration/sqlConColumnasReales.test.ts'].filter((f) => existsSync(f));
const TOPE_CON_BASE = 15;

const fuentes = cambiados.filter((f) => /^(client|server|shared)\/.*\.(ts|tsx|mjs)$/.test(f));
const listar = (dir) => (existsSync(dir) ? readdirSync(dir).filter((n) => n.endsWith('.test.ts')).map((n) => `${dir}/${n}`) : []);
/** Las pruebas que nombran un archivo cambiado: porque lo importan o porque leen su texto. */
const relacionadas = (pruebas) =>
  pruebas.filter((p) => {
    if (cambiados.includes(p)) return true;
    const codigo = readFileSync(p, 'utf8');
    return fuentes.some((f) => {
      const base = f.split('/').pop().replace(/\.(tsx?|mjs)$/, '');
      return codigo.includes(f) || new RegExp(`/${base.replace(/\./g, '\\.')}(\\.js)?['"]`).test(codigo);
    });
  });

const fallas = [];
function paso(nombre, comando, { cwd, env } = {}) {
  const desde = Date.now();
  const r = spawnSync(comando, { shell: true, cwd, encoding: 'utf8', env: { ...process.env, ...env }, maxBuffer: 64 * 1024 * 1024 });
  const segundos = Math.round((Date.now() - desde) / 1000);
  const salida = `${r.stdout || ''}\n${r.stderr || ''}`.replace(/\x1b\[[0-9;]*m/g, '');
  const resumen = salida.match(/^Tests:.*$/m)?.[0] || '';
  console.log(`${r.status === 0 ? '✓' : '✗'} ${nombre} (${segundos} s) ${resumen}`);
  if (r.status !== 0) {
    fallas.push(nombre);
    const utiles = salida.split('\n').filter((l) => /error TS|● (?!Console|Validation)|Expected|Received|^\s+[-+] {2}|Cannot |SyntaxError/.test(l));
    console.log((utiles.length ? utiles : salida.split('\n').slice(-20)).slice(0, 25).map((l) => `    ${l.slice(0, 220)}`).join('\n'));
  }
}

console.log(`Archivos cambiados: ${cambiados.length}`);
paso('tipos web y pruebas', 'npx tsc --noEmit');
paso('tipos servidor', 'npx tsc --noEmit --project tsconfig.server.json');
if (cambiados.some((f) => f.startsWith('mobile/') || f.startsWith('shared/'))) paso('tipos app', 'npx tsc --noEmit', { cwd: 'mobile' });

const rapidas = [...new Set([...GUARDAS, ...relacionadas([...listar('tests'), ...listar('tests/legal')])])];
paso(`guardas y pruebas rápidas (${rapidas.length})`, `npx jest --selectProjects esm ${rapidas.join(' ')}`, { env: { NODE_OPTIONS: '--experimental-vm-modules' } });

if (cambiados.some((f) => f.startsWith('mobile/'))) paso('pruebas de la app', 'npx jest --silent', { cwd: 'mobile' });

if (!sinBase) {
  // Las pruebas que cambiaron van SIEMPRE (el tope es solo para las relacionadas): por orden alfabético, una prueba nueva podía quedar afuera.
  const relacionadasConBase = relacionadas(listar('tests/integration'));
  const obligatorias = [...new Set([...GUARDAS_CON_BASE, ...relacionadasConBase.filter((p) => cambiados.includes(p))])];
  const conBase = [...new Set([...obligatorias, ...relacionadasConBase])];
  const ahora = conBase.slice(0, Math.max(TOPE_CON_BASE, obligatorias.length));
  if (ahora.length) paso(`con base de datos (${ahora.length})`, `npx jest --selectProjects integration --runInBand --forceExit --silent ${ahora.join(' ')}`, { env: { NODE_OPTIONS: '--experimental-vm-modules --max-old-space-size=4096' } });
  if (conBase.length > ahora.length) console.log(`  (quedan ${conBase.length - ahora.length} pruebas con base relacionadas: se cubren en las tandas completas)`);
}

console.log(fallas.length ? `\nFALLÓ: ${fallas.join(', ')}` : '\nPUERTA EN VERDE');
process.exit(fallas.length ? 1 : 0);
