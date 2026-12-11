/**
 * Los dibujos de cada rubro, en una caja de 200 × 200.
 *
 * Los usan las dos composiciones de `generar.mjs`: la imagen predeterminada (cuando quien publica no sube ninguna foto) y la imagen de ejemplo
 * de staging. Cada motivo recibe la paleta del rubro: `a` (acento), `l` (acento claro) y `d` (acento oscuro). Los grises de metal y el azul
 * noche son los mismos en todos para que el juego se vea como uno solo.
 */

const METAL = '#E2E8F0';
const METAL_OSCURO = '#94A3B8';
const NOCHE = '#0B1423';
const BLANCO = '#F8FAFC';

/** Una chispa de cuatro puntas centrada en (x, y). */
export const chispa = (x, y, r, color, opacidad = 1) =>
  `<path d="M${x} ${y - r} Q${x + r * 0.18} ${y - r * 0.18} ${x + r} ${y} Q${x + r * 0.18} ${y + r * 0.18} ${x} ${y + r} Q${x - r * 0.18} ${y + r * 0.18} ${x - r} ${y} Q${x - r * 0.18} ${y - r * 0.18} ${x} ${y - r} Z" fill="${color}" opacity="${opacidad}"/>`;

export const MOTIVOS = {
  plomeria: ({ a, l }) => `
    <path d="M18 150 H112 a22 22 0 0 0 22 -22 V44" stroke="${a}" stroke-width="18" fill="none" stroke-linecap="round"/>
    <path d="M18 150 H112 a22 22 0 0 0 22 -22 V44" stroke="${l}" stroke-width="6" fill="none" stroke-linecap="round" opacity="0.45" transform="translate(-3 -3)"/>
    <rect x="118" y="96" width="32" height="20" rx="4" fill="${l}"/>
    <rect x="44" y="136" width="20" height="28" rx="4" fill="${l}"/>
    <rect x="122" y="30" width="24" height="16" rx="4" fill="${METAL}"/>
    <path d="M150 172 c0 9 -6 14 -13 14 s-13 -5 -13 -14 c0 -8 13 -22 13 -22 s13 14 13 22 z" fill="${l}"/>
    <g transform="rotate(-38 150 70)">
      <rect x="118" y="62" width="88" height="17" rx="8" fill="${METAL}"/>
      <path d="M112 52 h24 v36 h-24 a18 18 0 0 1 0 -36 z" fill="${BLANCO}"/>
      <rect x="120" y="62" width="11" height="16" rx="2" fill="${NOCHE}" opacity="0.6"/>
    </g>`,

  construccion: ({ a, l, d }) => {
    let ladrillos = '';
    const filas = [[20, 128], [20, 102], [20, 76]];
    filas.forEach(([x0, y], i) => {
      const corrimiento = i % 2 ? 20 : 0;
      for (let k = 0; k < 4; k++) {
        const x = x0 + corrimiento + k * 40;
        if (x + 36 > 190) continue;
        ladrillos += `<rect x="${x}" y="${y}" width="36" height="22" rx="3" fill="${k % 2 ? a : l}" opacity="${k % 2 ? 1 : 0.9}"/>`;
      }
    });
    return `
    ${ladrillos}
    <rect x="16" y="152" width="172" height="10" rx="3" fill="${d}" opacity="0.5"/>
    <path d="M100 58 a40 34 0 0 1 80 0 z" fill="#FACC15"/>
    <rect x="94" y="54" width="92" height="10" rx="5" fill="#EAB308"/>
    <rect x="134" y="26" width="12" height="30" rx="4" fill="#FDE047"/>
    <g transform="rotate(28 50 40)">
      <path d="M22 50 L70 50 L46 78 Z" fill="${METAL}"/>
      <rect x="42" y="20" width="8" height="32" rx="3" fill="${METAL_OSCURO}"/>
      <rect x="38" y="8" width="16" height="18" rx="5" fill="${a}"/>
    </g>`;
  },

  limpieza: ({ a, l }) => `
    <path d="M36 92 h92 l-12 86 h-68 z" fill="${a}"/>
    <path d="M36 92 h92 l-2 14 h-88 z" fill="${l}" opacity="0.8"/>
    <path d="M44 92 a38 38 0 0 1 76 0" stroke="${l}" stroke-width="7" fill="none"/>
    <circle cx="66" cy="84" r="14" fill="${BLANCO}" opacity="0.85"/>
    <circle cx="90" cy="78" r="10" fill="${BLANCO}" opacity="0.7"/>
    <circle cx="106" cy="86" r="6" fill="${BLANCO}" opacity="0.6"/>
    <rect x="142" y="100" width="40" height="78" rx="10" fill="${l}"/>
    <rect x="150" y="122" width="24" height="16" rx="4" fill="${BLANCO}" opacity="0.8"/>
    <rect x="152" y="80" width="20" height="22" rx="3" fill="${l}"/>
    <path d="M152 84 h-16 l-10 -10" stroke="${l}" stroke-width="7" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
    ${chispa(176, 46, 14, BLANCO, 0.9)}
    ${chispa(30, 50, 9, BLANCO, 0.6)}`,

  electricidad: ({ a, l }) => `
    <circle cx="100" cy="76" r="48" fill="${l}" opacity="0.25"/>
    <path d="M100 30 a40 40 0 0 1 24 72 v14 h-48 v-14 a40 40 0 0 1 24 -72 z" fill="#FEF9C3"/>
    <path d="M104 52 l-16 28 h16 l-10 24" stroke="${a}" stroke-width="6" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
    <rect x="76" y="118" width="48" height="10" rx="4" fill="${METAL}"/>
    <rect x="80" y="130" width="40" height="10" rx="4" fill="${METAL_OSCURO}"/>
    <rect x="88" y="142" width="24" height="10" rx="5" fill="${METAL}"/>
    <g stroke="${l}" stroke-width="6" stroke-linecap="round">
      <line x1="100" y1="6" x2="100" y2="18"/><line x1="44" y1="30" x2="54" y2="40"/><line x1="156" y1="30" x2="146" y2="40"/>
      <line x1="28" y1="78" x2="42" y2="78"/><line x1="172" y1="78" x2="158" y2="78"/>
    </g>
    <path d="M160 120 l-18 30 h14 l-8 30 l26 -38 h-14 l10 -22 z" fill="${a}"/>
    <path d="M30 170 c14 0 18 -26 34 -26" stroke="${METAL_OSCURO}" stroke-width="5" fill="none" stroke-linecap="round"/>
    <rect x="58" y="134" width="18" height="20" rx="4" fill="${METAL}"/>`,

  pintura: ({ a, l, d }) => `
    <path d="M10 160 C40 120 70 176 104 140 S160 120 190 150" stroke="${a}" stroke-width="22" fill="none" stroke-linecap="round" opacity="0.85"/>
    <rect x="30" y="28" width="100" height="36" rx="12" fill="${a}"/>
    <rect x="30" y="28" width="100" height="12" rx="6" fill="${l}" opacity="0.6"/>
    <path d="M130 46 h14 v34 h-58 v18" stroke="${METAL}" stroke-width="7" fill="none" stroke-linejoin="round"/>
    <rect x="78" y="96" width="16" height="50" rx="6" fill="${d}"/>
    <rect x="132" y="88" width="56" height="62" rx="6" fill="${METAL}"/>
    <rect x="128" y="82" width="64" height="12" rx="4" fill="${METAL_OSCURO}"/>
    <path d="M132 100 h56 v14 c-6 0 -6 10 -12 10 s-6 -10 -12 -10 s-6 16 -12 16 s-6 -16 -12 -16 s-4 8 -8 8 z" fill="${a}"/>`,

  carpinteria: ({ a, l, d }) => `
    <rect x="16" y="120" width="172" height="34" rx="5" fill="${a}"/>
    <path d="M24 130 C60 126 90 138 130 130 S170 134 182 130" stroke="${d}" stroke-width="2.5" fill="none" opacity="0.6"/>
    <path d="M24 144 C64 140 110 150 150 142 S176 146 182 144" stroke="${d}" stroke-width="2.5" fill="none" opacity="0.5"/>
    <ellipse cx="70" cy="137" rx="8" ry="4" fill="${d}" opacity="0.5"/>
    <g transform="rotate(-16 100 70)">
      <path d="M40 60 L160 60 L160 92 L54 92 Z" fill="${METAL}"/>
      <path d="M54 92 ${Array.from({ length: 13 }, (_, i) => `L${60 + i * 8} 100 L${64 + i * 8} 92`).join(' ')}" fill="${METAL}" stroke="${METAL}" stroke-width="1"/>
      <path d="M158 54 h22 a10 10 0 0 1 10 10 v26 a10 10 0 0 1 -10 10 h-22 z" fill="${l}"/>
      <rect x="166" y="66" width="14" height="20" rx="5" fill="${d}" opacity="0.6"/>
    </g>
    <g transform="rotate(30 40 40)">
      <rect x="34" y="20" width="10" height="56" rx="4" fill="${l}"/>
      <rect x="20" y="10" width="38" height="16" rx="4" fill="${METAL_OSCURO}"/>
    </g>`,

  jardineria: ({ a, l, d }) => `
    <path d="M100 120 C100 90 98 70 100 40" stroke="${d}" stroke-width="6" fill="none" stroke-linecap="round"/>
    <ellipse cx="74" cy="72" rx="28" ry="13" fill="${a}" transform="rotate(-30 74 72)"/>
    <ellipse cx="128" cy="62" rx="30" ry="13" fill="${l}" transform="rotate(28 128 62)"/>
    <ellipse cx="80" cy="102" rx="24" ry="11" fill="${l}" transform="rotate(-18 80 102)"/>
    <ellipse cx="124" cy="96" rx="22" ry="10" fill="${a}" transform="rotate(22 124 96)"/>
    <ellipse cx="100" cy="34" rx="10" ry="18" fill="${a}"/>
    <path d="M60 120 h80 l-10 58 h-60 z" fill="#C2410C"/>
    <rect x="54" y="114" width="92" height="14" rx="4" fill="#EA580C"/>
    <g transform="translate(130 128)">
      <path d="M8 18 h40 v28 a6 6 0 0 1 -6 6 h-28 a6 6 0 0 1 -6 -6 z" fill="${METAL}"/>
      <path d="M48 24 l22 -16" stroke="${METAL}" stroke-width="7" stroke-linecap="round"/>
      <path d="M14 18 a14 14 0 0 1 28 0" stroke="${METAL_OSCURO}" stroke-width="5" fill="none"/>
    </g>
    <g fill="${l}" opacity="0.8"><circle cx="186" cy="132" r="3"/><circle cx="192" cy="142" r="2.5"/><circle cx="184" cy="146" r="2"/></g>`,

  armado_muebles: ({ a, l, d }) => `
    <rect x="28" y="24" width="96" height="152" rx="5" fill="${a}"/>
    <rect x="38" y="34" width="76" height="132" rx="3" fill="${d}" opacity="0.55"/>
    <rect x="34" y="70" width="84" height="8" rx="2" fill="${l}"/>
    <rect x="34" y="112" width="84" height="8" rx="2" fill="${l}"/>
    <rect x="46" y="44" width="12" height="26" rx="2" fill="${BLANCO}" opacity="0.8"/>
    <rect x="60" y="48" width="10" height="22" rx="2" fill="${l}" opacity="0.9"/>
    <rect x="72" y="40" width="14" height="30" rx="2" fill="${BLANCO}" opacity="0.6"/>
    <circle cx="90" cy="100" r="9" fill="${l}" opacity="0.9"/>
    <path d="M140 60 v70 h34" stroke="${METAL}" stroke-width="10" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
    <g fill="${METAL}">
      <circle cx="150" cy="164" r="8"/><circle cx="174" cy="164" r="8"/>
    </g>
    <g stroke="${METAL_OSCURO}" stroke-width="3"><line x1="145" y1="164" x2="155" y2="164"/><line x1="169" y1="164" x2="179" y2="164"/></g>
    <rect x="170" y="40" width="8" height="40" rx="3" fill="${METAL_OSCURO}" transform="rotate(20 174 60)"/>`,

  mudanzas: ({ a, l, d }) => `
    <rect x="14" y="98" width="82" height="70" rx="4" fill="${a}"/>
    <rect x="48" y="98" width="14" height="70" fill="${l}" opacity="0.7"/>
    <rect x="96" y="112" width="70" height="56" rx="4" fill="${l}"/>
    <rect x="124" y="112" width="12" height="56" fill="${a}" opacity="0.6"/>
    <rect x="34" y="40" width="72" height="58" rx="4" fill="${l}"/>
    <rect x="64" y="40" width="12" height="58" fill="${a}" opacity="0.6"/>
    <path d="M34 40 l14 -14 h72 l-14 14 z" fill="${a}" opacity="0.85"/>
    <g stroke="${d}" stroke-width="2.5" opacity="0.6" stroke-linecap="round">
      <line x1="22" y1="112" x2="40" y2="112"/><line x1="104" y1="124" x2="118" y2="124"/>
    </g>
    <path d="M176 60 v108 h18" stroke="${METAL}" stroke-width="7" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
    <circle cx="180" cy="176" r="9" fill="${METAL_OSCURO}"/>
    <rect x="10" y="168" width="170" height="8" rx="3" fill="${d}" opacity="0.45"/>`,

  tecnologia: ({ a, l, d }) => `
    <rect x="34" y="40" width="132" height="90" rx="8" fill="${METAL}"/>
    <rect x="42" y="48" width="116" height="74" rx="4" fill="${NOCHE}"/>
    <g stroke-linecap="round" stroke-width="5">
      <line x1="54" y1="64" x2="96" y2="64" stroke="${a}"/>
      <line x1="64" y1="78" x2="122" y2="78" stroke="${l}"/>
      <line x1="64" y1="92" x2="104" y2="92" stroke="${METAL_OSCURO}"/>
      <line x1="54" y1="106" x2="84" y2="106" stroke="${a}"/>
    </g>
    <path d="M16 136 h168 l-12 16 h-144 z" fill="${METAL_OSCURO}"/>
    <rect x="84" y="136" width="32" height="5" rx="2" fill="${d}" opacity="0.5"/>
    <g stroke="${l}" stroke-width="6" fill="none" stroke-linecap="round" transform="translate(150 6)">
      <path d="M4 22 a30 30 0 0 1 40 0"/><path d="M12 31 a18 18 0 0 1 24 0"/>
    </g>
    <circle cx="174" cy="44" r="4.5" fill="${l}"/>
    <rect x="26" y="158" width="26" height="40" rx="6" fill="${a}" transform="rotate(-12 39 178)"/>
    <rect x="31" y="164" width="16" height="24" rx="2" fill="${NOCHE}" transform="rotate(-12 39 178)"/>`,

  reparaciones: ({ a, l, d }) => `
    <g transform="rotate(-40 100 100)">
      <rect x="92" y="58" width="16" height="116" rx="6" fill="${a}"/>
      <rect x="64" y="34" width="72" height="30" rx="6" fill="${METAL}"/>
      <rect x="64" y="34" width="20" height="30" rx="4" fill="${METAL_OSCURO}"/>
    </g>
    <g transform="rotate(40 100 100)">
      <rect x="94" y="22" width="12" height="74" rx="3" fill="${METAL}"/>
      <path d="M94 22 l6 -12 l6 12 z" fill="${METAL}"/>
      <rect x="86" y="96" width="28" height="70" rx="12" fill="${l}"/>
      <rect x="96" y="104" width="8" height="52" rx="4" fill="${d}" opacity="0.35"/>
    </g>
    <path d="M168 136 l14 8 v16 l-14 8 l-14 -8 v-16 z" fill="${METAL_OSCURO}"/>
    <circle cx="168" cy="152" r="6" fill="${d}"/>
    ${chispa(38, 46, 10, l, 0.8)}`,

  climatizacion: ({ a, l, d }) => `
    <rect x="18" y="30" width="164" height="52" rx="14" fill="${BLANCO}"/>
    <rect x="18" y="66" width="164" height="16" rx="6" fill="${METAL}"/>
    <g stroke="${METAL_OSCURO}" stroke-width="3" stroke-linecap="round"><line x1="34" y1="74" x2="166" y2="74"/></g>
    <circle cx="160" cy="46" r="4" fill="${a}"/>
    <g stroke="${l}" stroke-width="6" fill="none" stroke-linecap="round" opacity="0.9">
      <path d="M40 100 c10 12 -6 22 4 36"/><path d="M84 100 c10 12 -6 22 4 36"/><path d="M128 100 c10 12 -6 22 4 36"/>
    </g>
    <g stroke="${a}" stroke-width="5" stroke-linecap="round" transform="translate(160 156)">
      <line x1="0" y1="-26" x2="0" y2="26"/><line x1="-22" y1="-13" x2="22" y2="13"/><line x1="-22" y1="13" x2="22" y2="-13"/>
      <path d="M-6 -20 l6 6 l6 -6 M-6 20 l6 -6 l6 6" fill="none"/>
    </g>
    <circle cx="160" cy="156" r="5" fill="${d}"/>`,

  seguridad: ({ a, l, d }) => `
    <path d="M100 14 L166 38 V92 C166 138 136 170 100 186 C64 170 34 138 34 92 V38 Z" fill="${a}"/>
    <path d="M100 14 L166 38 V92 C166 138 136 170 100 186 Z" fill="${d}" opacity="0.35"/>
    <path d="M78 92 v-14 a22 22 0 0 1 44 0 v14" stroke="${METAL}" stroke-width="9" fill="none" stroke-linecap="round"/>
    <rect x="66" y="90" width="68" height="56" rx="10" fill="${l}"/>
    <circle cx="100" cy="112" r="8" fill="${NOCHE}"/>
    <rect x="96" y="114" width="8" height="18" rx="3" fill="${NOCHE}"/>`,

  decoracion: ({ a, l, d }) => `
    <rect x="22" y="26" width="92" height="74" rx="4" fill="${l}"/>
    <rect x="30" y="34" width="76" height="58" rx="2" fill="${BLANCO}"/>
    <path d="M30 92 L56 60 L72 78 L84 66 L106 92 Z" fill="${a}"/>
    <circle cx="90" cy="48" r="7" fill="#FACC15"/>
    <path d="M136 30 h40 l12 34 h-64 z" fill="${a}"/>
    <rect x="154" y="64" width="6" height="104" fill="${METAL_OSCURO}"/>
    <rect x="138" y="166" width="38" height="8" rx="4" fill="${METAL_OSCURO}"/>
    <path d="M44 176 c-6 -30 6 -46 18 -46 s24 16 18 46 z" fill="${d}" opacity="0.9"/>
    <path d="M62 130 c0 -14 -2 -22 -8 -30" stroke="#16A34A" stroke-width="4" fill="none" stroke-linecap="round"/>
    <path d="M62 128 c4 -12 10 -18 18 -22" stroke="#16A34A" stroke-width="4" fill="none" stroke-linecap="round"/>
    <circle cx="54" cy="98" r="8" fill="${l}"/><circle cx="82" cy="104" r="7" fill="${a}"/>`,

  mascotas: ({ a, l, d }) => `
    <ellipse cx="100" cy="98" rx="50" ry="46" fill="${l}"/>
    <ellipse cx="54" cy="80" rx="18" ry="34" fill="${a}" transform="rotate(16 54 80)"/>
    <ellipse cx="146" cy="80" rx="18" ry="34" fill="${a}" transform="rotate(-16 146 80)"/>
    <ellipse cx="100" cy="120" rx="28" ry="20" fill="${BLANCO}"/>
    <circle cx="82" cy="92" r="6" fill="${NOCHE}"/><circle cx="118" cy="92" r="6" fill="${NOCHE}"/>
    <circle cx="84" cy="90" r="2" fill="${BLANCO}"/><circle cx="120" cy="90" r="2" fill="${BLANCO}"/>
    <ellipse cx="100" cy="110" rx="9" ry="6" fill="${NOCHE}"/>
    <path d="M100 116 v6 M92 124 q8 6 16 0" stroke="${NOCHE}" stroke-width="3" fill="none" stroke-linecap="round"/>
    <g fill="${a}" transform="translate(162 160)">
      <ellipse cx="0" cy="6" rx="11" ry="9"/><circle cx="-12" cy="-6" r="4.5"/><circle cx="-4" cy="-12" r="4.5"/><circle cx="5" cy="-12" r="4.5"/><circle cx="13" cy="-6" r="4.5"/>
    </g>
    <g fill="${METAL}" transform="translate(36 166) rotate(-20)">
      <rect x="-20" y="-5" width="40" height="10" rx="5"/><circle cx="-20" cy="-6" r="7"/><circle cx="-20" cy="6" r="7"/><circle cx="20" cy="-6" r="7"/><circle cx="20" cy="6" r="7"/>
    </g>`,

  automotriz: ({ a, l, d }) => `
    <path d="M14 128 v-18 c0 -8 6 -12 14 -14 l26 -6 l22 -26 c4 -4 8 -6 14 -6 h46 c6 0 10 2 14 6 l20 24 l14 4 c8 2 12 8 12 16 v20 z" fill="${a}"/>
    <path d="M84 70 h24 v22 h-46 z" fill="${l}" opacity="0.9"/>
    <path d="M116 70 h22 l18 22 h-40 z" fill="${l}" opacity="0.9"/>
    <rect x="14" y="120" width="172" height="10" rx="4" fill="${d}" opacity="0.5"/>
    <circle cx="52" cy="132" r="20" fill="${NOCHE}"/><circle cx="52" cy="132" r="9" fill="${METAL}"/>
    <circle cx="148" cy="132" r="20" fill="${NOCHE}"/><circle cx="148" cy="132" r="9" fill="${METAL}"/>
    <rect x="176" y="104" width="10" height="8" rx="2" fill="#FDE047"/>
    <g transform="rotate(-30 100 176)">
      <rect x="64" y="170" width="72" height="12" rx="6" fill="${METAL}"/>
      <path d="M58 162 h18 v28 h-18 a14 14 0 0 1 0 -28 z" fill="${BLANCO}"/>
      <rect x="62" y="170" width="9" height="12" rx="2" fill="${NOCHE}" opacity="0.6"/>
    </g>`,

  otros: ({ a, l, d }) => `
    <rect x="44" y="26" width="112" height="152" rx="10" fill="${BLANCO}"/>
    <rect x="76" y="16" width="48" height="22" rx="7" fill="${a}"/>
    ${[62, 98, 134]
      .map(
        (y) => `
      <rect x="60" y="${y}" width="20" height="20" rx="4" fill="${l}"/>
      <path d="M64 ${y + 10} l5 5 l9 -10" stroke="${d}" stroke-width="3.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
      <rect x="88" y="${y + 6}" width="52" height="8" rx="4" fill="${METAL_OSCURO}" opacity="0.6"/>`,
      )
      .join('')}
    <g transform="rotate(38 170 140)">
      <rect x="162" y="80" width="16" height="84" rx="3" fill="#FACC15"/>
      <path d="M162 164 h16 l-8 18 z" fill="#FDE68A"/>
      <rect x="162" y="78" width="16" height="10" rx="3" fill="${a}"/>
    </g>`,
};
