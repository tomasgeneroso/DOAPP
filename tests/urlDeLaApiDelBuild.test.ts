import { describe, it, expect } from '@jest/globals';
import { readFileSync } from 'fs';
import { execFileSync } from 'child_process';
import { join } from 'path';

/**
 * El build de la web llama siempre a su propio sitio (`/api`), no a lo que diga `VITE_API_URL` en el `.env` del servidor.
 *
 * Informe del dueño (2026-11-13): en staging, confirmar un pago, abrir un expediente y aceptar/rechazar un pago daban «Failed to fetch» y
 * `Access to fetch at 'https://doapparg.com/api/...' from origin 'https://staging.doapparg.com' has been blocked by CORS`. El servidor recompila la web con su
 * `.env`, el de staging era una copia del de producción y la web de staging hablaba con la API de producción.
 */
const config = readFileSync(join(process.cwd(), 'vite.config.ts'), 'utf8').replace(/\r\n/g, '\n');

describe('vite.config.ts fija la dirección de la API del build', () => {
  it("en el build `import.meta.env.VITE_API_URL` es '/api' pase lo que pase con el .env", () => {
    expect(config).toMatch(/command === 'build' \? \{ 'import\.meta\.env\.VITE_API_URL': JSON\.stringify\('\/api'\) \}/);
  });

  it('usa la forma de función de defineConfig para conocer el comando', () => {
    expect(config).toMatch(/defineConfig\(\(\{ command, mode \}\) => \(\{/);
  });
});

describe('ninguna clave secreta del .env puede llegar a la web', () => {
  it('por prefijo entran solo las variables VITE_', () => {
    expect(config).toMatch(/envPrefix: \['VITE_'\],/);
    expect(config.match(/envPrefix:/g)).toHaveLength(1);
  });

  it('sin ese prefijo pasa únicamente el identificador público de Facebook, nombrado entero', () => {
    const pasadas = [...config.matchAll(/'import\.meta\.env\.([A-Z0-9_]+)':/g)].map((m) => m[1]).sort();
    expect(pasadas).toEqual(['FACEBOOK_APP_ID', 'VITE_API_URL']);
    expect([...config.matchAll(/loadEnv\(mode, process\.cwd\(\), '([^']*)'\)/g)].map((m) => m[1])).toEqual(['FACEBOOK_APP_ID']);
  });

  it('la web nunca pide la lista completa de variables (con eso Vite las publica todas)', () => {
    let salida = '';
    try {
      salida = execFileSync('git', ['grep', '-nE', 'import\\.meta\\.env([^.]|$)', '--', 'client', 'shared', 'index.html'], { encoding: 'utf8' });
    } catch (e: any) {
      if (e.status !== 1) throw e; // 1 = no encontró nada
    }
    expect(salida).toBe('');
  });
});
