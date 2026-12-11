/**
 * Genera las imágenes de los trabajos, una por rubro (shared/constants/categories.ts):
 *
 *   1. Predeterminadas: las que se muestran cuando quien publica no sube ninguna foto. No se guardan en el trabajo: la web y la app las eligen
 *      al mostrarlo (shared/jobs/imagenDelTrabajo.ts).
 *        public/ilustraciones/trabajos/<rubro>.svg   → web (las sirve nginx desde dist/spa, sin pasar por la API)
 *        mobile/assets/trabajos/<rubro>.png          → app (React Native no muestra SVG con <Image>)
 *   2. De ejemplo para staging (16:9): escenas con el fondo de un ambiente, que hacen de "foto subida" en los trabajos de prueba. Llevan el rótulo
 *      «EJEMPLO» para que nadie las confunda con una foto real. Las carga server/scripts/fotosDeEjemploEnStaging.ts.
 *        server/assets/trabajosDeEjemplo/<rubro>.jpg
 *
 *   node scripts/ilustraciones/generar.mjs
 *
 * Son dibujos propios, no fotos de banco: no dependen de un CDN ni de una licencia ajena, y siguen el estilo de los ejemplos de la portada
 * (client/components/home/TrabajosDeEjemplo.tsx). Para cambiar un dibujo se edita scripts/ilustraciones/motivos.mjs y se vuelve a correr esto.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import sharp from 'sharp';
import { MOTIVOS, chispa } from './motivos.mjs';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

/** Acento, acento claro y acento oscuro de cada rubro. */
export const PALETAS = {
  plomeria: { a: '#1590BB', l: '#7ACBEA', d: '#073A50' },
  construccion: { a: '#D97706', l: '#FCD34D', d: '#451A03' },
  limpieza: { a: '#10B981', l: '#6EE7B7', d: '#064E3B' },
  electricidad: { a: '#CA8A04', l: '#FDE047', d: '#422006' },
  pintura: { a: '#E11D48', l: '#FDA4AF', d: '#4C0519' },
  carpinteria: { a: '#B45309', l: '#FBBF24', d: '#3B1D06' },
  jardineria: { a: '#16A34A', l: '#86EFAC', d: '#052E16' },
  armado_muebles: { a: '#7C3AED', l: '#C4B5FD', d: '#2E1065' },
  mudanzas: { a: '#EA580C', l: '#FDBA74', d: '#431407' },
  tecnologia: { a: '#0891B2', l: '#67E8F9', d: '#083344' },
  reparaciones: { a: '#F77B19', l: '#FDBA74', d: '#1E293B' },
  climatizacion: { a: '#0EA5E9', l: '#BAE6FD', d: '#082F49' },
  seguridad: { a: '#475569', l: '#CBD5E1', d: '#0F172A' },
  decoracion: { a: '#C026D3', l: '#F0ABFC', d: '#4A044E' },
  mascotas: { a: '#0D9488', l: '#99F6E4', d: '#042F2E' },
  automotriz: { a: '#DC2626', l: '#FCA5A5', d: '#450A0A' },
  otros: { a: '#1590BB', l: '#A9DDF2', d: '#0B2433' },
};

/** Mezcla un color con blanco (t > 0) o con negro (t < 0). */
function mezclar(hex, t) {
  const n = parseInt(hex.slice(1), 16);
  const c = [n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.round(t >= 0 ? v + (255 - v) * t : v * (1 + t)));
  return `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

/** Predeterminada, 16:9: el dibujo sobre el degradé oscuro de la marca. Se recorta bien en franjas más bajas (object-cover). */
function predeterminada(rubro) {
  const p = PALETAS[rubro];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360" width="640" height="360" role="img" aria-hidden="true">
  <defs>
    <linearGradient id="f" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${mezclar(p.d, -0.1)}"/>
      <stop offset="1" stop-color="#0B1423"/>
    </linearGradient>
    <radialGradient id="h" cx="0.5" cy="0.5" r="0.5">
      <stop offset="0" stop-color="${p.a}" stop-opacity="0.35"/>
      <stop offset="1" stop-color="${p.a}" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="640" height="360" fill="url(#f)"/>
  <circle cx="540" cy="40" r="150" fill="${p.a}" opacity="0.12"/>
  <circle cx="70" cy="330" r="110" fill="${p.l}" opacity="0.07"/>
  <circle cx="320" cy="180" r="170" fill="url(#h)"/>
  ${chispa(110, 90, 12, p.l, 0.55)}
  ${chispa(540, 270, 9, p.l, 0.45)}
  ${chispa(500, 110, 6, '#F8FAFC', 0.5)}
  <g transform="translate(200 60) scale(1.2)">${MOTIVOS[rubro](p)}</g>
</svg>
`;
}

/**
 * De ejemplo, 16:9: el dibujo dentro de un ambiente (pared, ventana, piso), como si fuera una foto. El rótulo «EJEMPLO» va abajo a la
 * izquierda, lejos de los bordes: las tarjetas recortan arriba y abajo (franjas de 2.5:1) y el carrusel del detalle los costados (4:3),
 * y en ninguno de los dos puede quedar afuera.
 */
function deEjemplo(rubro) {
  const p = PALETAS[rubro];
  const pared = mezclar(p.l, 0.72);
  const piso = mezclar(p.a, -0.35);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 450" width="1200" height="675">
  <defs>
    <linearGradient id="pared" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${mezclar(pared, 0.3)}"/><stop offset="1" stop-color="${pared}"/>
    </linearGradient>
    <linearGradient id="piso" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${mezclar(piso, 0.15)}"/><stop offset="1" stop-color="${mezclar(piso, -0.25)}"/>
    </linearGradient>
    <linearGradient id="cielo" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#7ACBEA"/><stop offset="1" stop-color="#D3EEF9"/>
    </linearGradient>
    <linearGradient id="luz" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#FFFFFF" stop-opacity="0.45"/><stop offset="1" stop-color="#FFFFFF" stop-opacity="0"/>
    </linearGradient>
    <!-- Sombra corta: las piezas blancas y de metal se perdían contra la pared clara. -->
    <filter id="sombra" x="-20%" y="-20%" width="140%" height="140%">
      <feDropShadow dx="0" dy="3" stdDeviation="2.5" flood-color="#0B1423" flood-opacity="0.35"/>
    </filter>
  </defs>
  <rect width="800" height="450" fill="url(#pared)"/>
  <rect x="56" y="70" width="150" height="180" rx="6" fill="#F8FAFC"/>
  <rect x="68" y="82" width="126" height="156" fill="url(#cielo)"/>
  <circle cx="160" cy="118" r="18" fill="#FEF9C3" opacity="0.9"/>
  <path d="M68 208 q32 -24 64 -5 t62 -8 v43 h-126 z" fill="#86EFAC" opacity="0.8"/>
  <rect x="127" y="82" width="8" height="156" fill="#F8FAFC"/>
  <rect x="68" y="156" width="126" height="8" fill="#F8FAFC"/>
  <rect x="46" y="250" width="170" height="12" fill="#E2E8F0"/>
  <path d="M206 70 L390 450 H270 L68 250 Z" fill="url(#luz)" opacity="0.5"/>
  <rect x="610" y="130" width="130" height="10" rx="3" fill="${mezclar(p.a, -0.2)}" opacity="0.6"/>
  <rect x="622" y="94" width="22" height="36" rx="3" fill="${p.a}" opacity="0.7"/>
  <rect x="650" y="104" width="18" height="26" rx="3" fill="${p.l}"/>
  <circle cx="700" cy="114" r="15" fill="#16A34A" opacity="0.75"/>
  <rect x="692" y="114" width="16" height="16" rx="3" fill="#C2410C" opacity="0.8"/>
  <rect y="322" width="800" height="128" fill="url(#piso)"/>
  <rect y="316" width="800" height="10" fill="${mezclar(pared, -0.18)}"/>
  <g stroke="#000000" stroke-opacity="0.08" stroke-width="2">
    <line x1="0" y1="372" x2="800" y2="372"/><line x1="0" y1="420" x2="800" y2="420"/>
  </g>
  <ellipse cx="410" cy="352" rx="190" ry="20" fill="#000000" opacity="0.18"/>
  <g transform="translate(260 62) scale(1.45)" filter="url(#sombra)">${MOTIVOS[rubro](p)}</g>
  <rect x="116" y="336" width="120" height="30" rx="15" fill="#0B1423" opacity="0.75"/>
  <text x="176" y="356" text-anchor="middle" font-family="Inter, DejaVu Sans, sans-serif" font-size="14" font-weight="700" letter-spacing="2" fill="#F8FAFC">EJEMPLO</text>
</svg>
`;
}

async function main() {
  const dirWeb = path.join(RAIZ, 'public/ilustraciones/trabajos');
  const dirApp = path.join(RAIZ, 'mobile/assets/trabajos');
  const dirEjemplo = path.join(RAIZ, 'server/assets/trabajosDeEjemplo');
  for (const d of [dirWeb, dirApp, dirEjemplo]) fs.mkdirSync(d, { recursive: true });

  for (const rubro of Object.keys(PALETAS)) {
    if (!MOTIVOS[rubro]) throw new Error(`Falta el dibujo del rubro «${rubro}» en motivos.mjs`);
    const svg = predeterminada(rubro);
    fs.writeFileSync(path.join(dirWeb, `${rubro}.svg`), svg);
    await sharp(Buffer.from(svg), { density: 144 }).resize(800, 450).png({ palette: true, quality: 90, compressionLevel: 9 }).toFile(path.join(dirApp, `${rubro}.png`));
    await sharp(Buffer.from(deEjemplo(rubro))).jpeg({ quality: 82, mozjpeg: true }).toFile(path.join(dirEjemplo, `${rubro}.jpg`));
  }
  console.log(`Listo: ${Object.keys(PALETAS).length} rubros en ${path.relative(RAIZ, dirWeb)}, ${path.relative(RAIZ, dirApp)} y ${path.relative(RAIZ, dirEjemplo)}.`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
