import type { Config } from 'tailwindcss';

/**
 * Escala de «cielo» de la marca (marketing/BRAND_GUIDELINES.md), pedido del dueño del 2026-12-10 («migrar todas las pantallas al diseño nuevo»).
 * Reemplaza a las escalas `sky`, `blue` e `indigo` de Tailwind: las más de 160 pantallas que ya usaban `text-sky-600`, `bg-sky-50`, `ring-sky-500`, etc. toman
 * los colores de la marca sin tocar una por una. El 400 es el cielo de la marca (solo sobre fondo oscuro) y el 600 es el cielo-texto (enlaces e información
 * sobre fondo claro: 5.9:1 con blanco y 5.5:1 sobre #F5F7FA). La acción principal (naranja) no sale de esta escala: la aplica la capa de marca de `global.css`.
 */
const cielo = {
  50: '#EAF7FC',
  100: '#D3EEF9',
  200: '#A9DDF2',
  300: '#7ACBEA',
  400: '#38B8E4',
  500: '#1590BB',
  600: '#036C91',
  700: '#035A78',
  800: '#044963',
  900: '#073A50',
  950: '#0B2433',
};

export default {
  darkMode: 'class',
  content: [
    './index.html',
    './client/**/*.{js,ts,jsx,tsx}',
  ],
  theme: {
    extend: {
      colors: {
        // ── Marca DOAPP (marketing/BRAND_GUIDELINES.md) ──────────
        // Tres colores de identidad, cada uno con una función. Contrastes medidos (WCAG 2.2 AA, 4.5:1 en texto):
        //   accion con texto noche 6.85:1 (el texto blanco sobre naranja daba 2.69–2.80: no se usa);
        //   cielo sobre noche 8.03:1; cielo NO va como texto sobre fondo claro (2.30): ahí va cielo-texto (5.50:1);
        //   texto-secundario sobre fondo 5.07:1 (el #64748B de la propuesta daba 4.43).
        marca: {
          noche: '#0B1423',          // identidad institucional: fondo de la portada y textos sobre naranja
          superficie: '#152238',     // tarjetas y menús sobre noche
          cielo: '#38B8E4',          // identidad: acentos, íconos y textos destacados SOBRE FONDO OSCURO
          'cielo-texto': '#036C91',  // enlaces e información sobre fondo claro
          accion: '#F77B19',         // la acción principal de cada pantalla (no decorar con él)
          'accion-hover': '#FB923C',
          fondo: '#F5F7FA',          // fondo claro de las pantallas operativas
          'texto-secundario': '#5B6B80',
        },
        sky: cielo,
        blue: cielo,
        indigo: cielo,
        // ── Brand overrides matching design system ──────────────
        // These complement Tailwind's built-in sky/blue/orange/violet.
        // Dark-mode slate variants match the app's dark surfaces.
        slate: {
          50:  '#f8fafc',
          100: '#f1f5f9',
          200: '#e2e8f0',
          300: '#cbd5e1',
          400: '#94a3b8',
          500: '#64748b',
          600: '#475569',
          700: '#1e2d42',  // dark border
          800: '#0f1624',  // dark card
          900: '#070d1a',  // dark background
          950: '#030a10',
        },
      },

      // ── Gradient color stops ──────────────────────────────────
      backgroundImage: {
        'gradient-brand':     'linear-gradient(135deg, #036C91 0%, #0B1423 100%)',
        'gradient-warm':      'linear-gradient(135deg, #F77B19 0%, #FB923C 100%)',
        'gradient-premium':   'linear-gradient(135deg, #7c3aed 0%, #db2777 100%)',
        'gradient-hero':      'linear-gradient(135deg, #0B1423 0%, #152238 45%, #036C91 100%)',
        'gradient-card-soft': 'linear-gradient(135deg, #EAF7FC 0%, #F5F7FA 100%)',
        'gradient-success':   'linear-gradient(135deg, #059669 0%, #16a34a 100%)',
      },

      // ── Typography ─────────────────────────────────────────────
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'sans-serif'],
      },

      letterSpacing: {
        tighter: '-0.04em',
        tight:   '-0.02em',
      },

      // ── Spacing ────────────────────────────────────────────────
      spacing: {
        '13': '3.25rem',
        '15': '3.75rem',
        '18': '4.5rem',
        '22': '5.5rem',
      },

      // ── Border radius ──────────────────────────────────────────
      borderRadius: {
        '3xl': '1.5rem',
        '4xl': '2rem',
      },

      // ── Backdrop blur ──────────────────────────────────────────
      backdropBlur: {
        xs: '2px',
      },

      // ── Shadows ────────────────────────────────────────────────
      boxShadow: {
        'brand-sm': '0 1px 8px 0 rgba(3, 108, 145, 0.12)',
        'brand-md': '0 4px 16px 0 rgba(3, 108, 145, 0.20)',
        'brand-lg': '0 8px 32px 0 rgba(3, 108, 145, 0.28)',
        'card':     '0 1px 3px 0 rgba(0,0,0,0.04), 0 4px 12px 0 rgba(0,0,0,0.06)',
        'card-lg':  '0 4px 6px -1px rgba(0,0,0,0.06), 0 12px 32px -4px rgba(0,0,0,0.10)',
        'glass':    '0 8px 32px 0 rgba(31, 38, 135, 0.08)',
      },

      // ── Animations ─────────────────────────────────────────────
      keyframes: {
        fadeInUp: {
          '0%':   { opacity: '0', transform: 'translateY(16px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        fadeIn: {
          '0%':   { opacity: '0' },
          '100%': { opacity: '1' },
        },
        slideUp: {
          '0%':   { opacity: '0', transform: 'translateY(24px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        scaleIn: {
          '0%':   { opacity: '0', transform: 'scale(0.92)' },
          '100%': { opacity: '1', transform: 'scale(1)' },
        },
        shimmer: {
          '0%':   { backgroundPosition: '-200% 0' },
          '100%': { backgroundPosition: '200% 0' },
        },
        btnPulse: {
          '0%, 100%': { boxShadow: '0 0 0 0 rgba(247,123,25,0)' },
          '50%':      { boxShadow: '0 0 0 8px rgba(247,123,25,0.18)' },
        },
      },
      animation: {
        fadeInUp:  'fadeInUp 0.4s ease-out both',
        fadeIn:    'fadeIn 0.3s ease-out both',
        slideUp:   'slideUp 0.35s cubic-bezier(0.22, 1, 0.36, 1) both',
        scaleIn:   'scaleIn 0.25s cubic-bezier(0.22, 1, 0.36, 1) both',
        shimmer:   'shimmer 1.5s infinite',
        btnPulse:  'btnPulse 2s ease-in-out infinite',
      },
    },
  },
  plugins: [],
} satisfies Config;
