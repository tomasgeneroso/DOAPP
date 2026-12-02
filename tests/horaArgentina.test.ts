import { describe, it, expect } from '@jest/globals';
import { execFileSync } from 'child_process';
import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';

/**
 * DOAPP funciona en hora argentina corra donde corra (pedido del dueño, 2026-12-01). El dueño programa desde Europa, el servidor corre en hora
 * universal y las pruebas en otra: acá se corre lo mismo en procesos con la máquina puesta en cada una y tiene que dar igual.
 */
const raiz = process.cwd();
const correr = (zona: string, modo = ''): any =>
  JSON.parse(
    execFileSync(process.execPath, [join(raiz, 'node_modules/tsx/dist/cli.mjs'), 'tests/fechas/correrEnOtraZona.mts', modo], {
      cwd: raiz,
      env: { ...process.env, TZ: zona, NODE_OPTIONS: '' },
      encoding: 'utf8',
    }),
  );

const IGUAL_EN_TODAS = {
  dia: '2026-11-29',
  hora: '22:30',
  inicioDelDia: '2026-11-29T03:00:00.000Z',
  filtroDesde: '2026-11-30T03:00:00.000Z',
  filtroHasta: '2026-12-01T02:59:59.999Z',
  conHoraSinZona: '2026-11-30T17:00:00.000Z',
  reloj: [29, 22, 30],
  vuelta: '2026-11-30T01:30:00.000Z',
  elegidoEnElCalendario: '2026-11-30T12:15:00.000Z',
  formulario: { fecha: '2026-11-29', hora: '22:30' },
  loEscrito: '2026-11-30T17:00:00.000Z',
  mostrado: '29/11, 22:30',
  soloDia: '29/11/2026',
  otraZonaPedida: '30/11/2026',
  diaSinHora: '30/11/2026',
};

/* ── Guardas: que lo de arriba se siga usando en todo el código ── */

const archivos = (carpeta: string): string[] =>
  readdirSync(join(raiz, carpeta), { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? (['node_modules', '__tests__', 'scripts', 'dist'].includes(e.name) ? [] : archivos(`${carpeta}/${e.name}`)) : /\.tsx?$/.test(e.name) ? [`${carpeta}/${e.name}`] : [],
  );
const leer = (ruta: string) => readFileSync(join(raiz, ruta), 'utf8');
const codigo = [...archivos('server'), ...archivos('shared'), ...archivos('client'), ...['app', 'components', 'services', 'hooks', 'context'].flatMap((d) => archivos(`mobile/${d}`))];
const lineasQue = (lista: string[], patron: RegExp): string[] =>
  lista.flatMap((f) => leer(f).split(/\r?\n/).filter((l) => patron.test(l) && !/^\s*(\/\/|\*|\/\*)/.test(l)).map((l) => `${f} :: ${l.trim()}`));

describe('guardas de la hora argentina', () => {
  const primerImport = (ruta: string) => leer(ruta).split(/\r?\n/).find((l) => l.startsWith('import '));

  it('lo primero que carga cada entrada es la hora argentina', () => {
    expect(primerImport('server/index.ts')).toContain('./config/horaArgentina.js');
    expect(primerImport('server/config/database.ts')).toContain('./horaArgentina.js');
    expect(primerImport('client/main.tsx')).toContain('./utils/horaArgentina');
    expect(primerImport('mobile/app/_layout.tsx')).toContain('../utils/horaArgentina');
    for (const pm2 of ['ecosystem.config.cjs', 'ecosystem.staging.config.cjs']) expect(leer(pm2)).toContain("TZ: 'America/Argentina/Buenos_Aires'");
    expect(leer('server/config/database.ts')).toContain("timezone: 'America/Argentina/Buenos_Aires'");
  });

  it('«qué día es» no se saca recortando la hora universal (a las 21:00 ya dice mañana)', () => {
    // Cada excepción es una línea exacta con su motivo.
    const PERMITIDAS = [
      // El módulo mismo: corre el instante tres horas y recién ahí recorta.
      'shared/fechas/zonaArgentina.ts :: export const diaArgentino = (instante: Instante = new Date()): string => corrida(instante).toISOString().slice(0, 10);',
      'shared/fechas/zonaArgentina.ts :: export const horaArgentina = (instante: Instante): string => corrida(instante).toISOString().slice(11, 16);',
      // El inicio de un día promocionado (ver el comentario de la función).
      'server/services/preciosDePromocion.ts :: export const claveDelDiaPromocionado = (inicio: Date | string): string => new Date(inicio).toISOString().slice(0, 10);',
      // Cuentas puras de calendario (año y mes, sin instante).
      'server/services/historialUsuario.ts :: return new Date(Date.UTC(anio, mes - 1 - atras, 15)).toISOString().substring(0, 7);',
      'client/components/profile/CalendarioDeDias.tsx :: const clave = (d: Date) => d.toISOString().slice(0, 10);',
    ];
    const halladas = lineasQue(codigo, /toISOString\(\)\.(slice\((0|11), ?(7|10|16)\)|split\(['"]T['"]\)|substring\(0, ?(7|10|16)\))/);
    expect(halladas.filter((l) => !PERMITIDAS.includes(l))).toEqual([]);
    expect(PERMITIDAS.filter((l) => !halladas.includes(l))).toEqual([]);
  });

  it('las pruebas tampoco calculan «hoy» con la hora universal (entre las 21:00 y la medianoche argentinas ya es mañana y fallan solas)', () => {
    // Son los mismos recortes de arriba; esta guarda mira las pruebas, que también los usaban para «hoy», «ayer» y «mañana».
    const patron = new RegExp('toISOString\\(\\)\\.(slice\\((0|11), ?(7|10|16)\\)|split\\([\'"]T[\'"]\\)|substring\\(0, ?(7|10|16)\\))');
    const propias = new Set(['tests/horaArgentina.test.ts']);
    const halladas = archivos('tests')
      .filter((f) => !propias.has(f) && !f.startsWith('tests/fechas/'))
      .flatMap((f) => leer(f).split(/\r?\n/).filter((l) => patron.test(l) && !/^\s*(\/\/|\*|\/\*)/.test(l)).map((l) => `${f} :: ${l.trim().slice(0, 140)}`));
    expect(halladas).toEqual([]);
  });

  it('tampoco recortando el texto de una fecha que llega del servidor', () => {
    const halladas = lineasQue(codigo, /(At|Date|date|Until|until|hasta|desde|fecha|Fecha)\??\.(slice\(0, ?10\)|substring\(0, ?10\)|split\(['"]T['"]\)\[0\])/);
    expect(halladas).toEqual([]);
  });

  it('en el servidor, una fecha que llega en un pedido se lee con fechaDelPedido', () => {
    const malas: string[] = [];
    for (const ruta of [...archivos('server/routes'), ...archivos('server/services')]) {
      const s = leer(ruta);
      const nombres = new Set<string>();
      for (const m of s.matchAll(/\{([^{}]*)\}\s*=\s*req\.(?:body|query)/g)) {
        for (const parte of m[1].split(',')) {
          const n = parte.split(':').pop()!.split('=')[0].trim();
          if (/^[A-Za-z_]\w*$/.test(n)) nombres.add(n);
        }
      }
      for (const m of s.matchAll(/(?:const|let)\s+(\w+)\s*=\s*(?:String\()?req\.(?:body|query)/g)) nombres.add(m[1]);
      s.split(/\r?\n/).forEach((l) => {
        if (/\.isISO8601\(\)[^;]*\.toDate\(\)/.test(l)) malas.push(`${ruta} :: ${l.trim()}`);
        for (const m of l.matchAll(/new Date\(([^()]*(?:\([^()]*\))?[^()]*)\)/g)) {
          const dentro = m[1].trim();
          if (!dentro) continue;
          if (/req\.(body|query)\b/.test(dentro) || [...nombres].some((n) => new RegExp(`^(${n})(\\s+as\\s+\\w+)?(\\s*\\+.*|\\s*\\|\\|.*)?$`).test(dentro))) malas.push(`${ruta} :: ${l.trim()}`);
        }
      });
    }
    // La única excepción es una marca de hora completa que genera la propia app para saber si alguien guardó en el medio.
    expect(malas).toEqual(['server/routes/admin/businessPlan.ts :: base = new Date(req.body.baseUpdatedAt).getTime();']);
  });
});

describe('web y app: lo mismo con el aparato en cualquier zona', () => {
  it.each(['UTC', 'Europe/Berlin', 'Asia/Tokyo', 'America/Argentina/Buenos_Aires', 'America/Los_Angeles'])('%s', (zona) => {
    const r = correr(zona);
    expect(r).toMatchObject(IGUAL_EN_TODAS);
  }, 60_000);
});

describe('servidor: al arrancar queda en hora argentina, esté donde esté la máquina', () => {
  it.each(['UTC', 'Europe/Berlin'])('máquina en %s', (zona) => {
    const r = correr(zona, 'servidor');
    // «30 de noviembre a las 0:00» según el reloj del proceso es la medianoche ARGENTINA.
    expect(r.delReloj).toBe('2026-11-30T03:00:00.000Z');
    expect(r.sinParche).toContain('22:30');
  }, 60_000);

  it('la comprobación es real: sin cargarlo, una máquina en hora universal cuenta otra cosa', () => {
    expect(correr('UTC').delReloj).toBe('2026-11-30T00:00:00.000Z');
  }, 60_000);
});
