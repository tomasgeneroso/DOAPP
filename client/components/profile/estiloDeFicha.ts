/**
 * El estilo de las fichas que se despliegan en el perfil: Biografía, Dónde trabaja y Horario disponible (pedido del dueño, 2026-12-10: «desplegable biografía no
 * es lo más estético» y «"Dónde trabaja" debe ser desplegable»). Un solo diseño para las tres, para que se lean como una familia:
 *  - una tarjeta suave (borde fino, sin relleno de otro color ni línea divisoria adentro);
 *  - la cabecera con un ícono en un círculo tenue, el título, un resumen en gris y la flecha que gira;
 *  - sin el contorno blanco del navegador al tocar: el foco de teclado sí se ve (anillo de la marca).
 * Los colores salen de la escala de la marca (`sky` = cielo, ver tailwind.config.ts): el 700 sobre fondo claro y el 300 sobre oscuro.
 */
export const FICHA = 'w-full max-w-2xl rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-white/10 dark:bg-white/[0.03] dark:shadow-none';

export const FICHA_CABECERA =
  'group flex w-full items-center gap-3 rounded-2xl px-4 py-3 text-left text-sm font-semibold text-slate-900 transition-colors hover:bg-slate-50 ' +
  'focus:outline-none focus-visible:ring-2 focus-visible:ring-marca-cielo-texto dark:text-slate-100 dark:hover:bg-white/5 dark:focus-visible:ring-marca-cielo';

export const FICHA_ICONO =
  'flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-sky-50 text-sky-700 dark:bg-sky-400/10 dark:text-sky-300';

export const FICHA_RESUMEN = 'text-xs font-normal text-slate-500 dark:text-slate-400';

export const FICHA_FLECHA = 'ml-auto h-4 w-4 shrink-0 text-slate-400 transition-transform duration-200 dark:text-slate-500';

export const FICHA_CUERPO = 'px-4 pb-4';
