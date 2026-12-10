import { Platform } from 'react-native';

export const colors = {
  // ── Primary — Cielo de la marca (marketing/BRAND_GUIDELINES.md; la misma escala que `sky` en tailwind.config.ts) ──
  // 400 = cielo (solo sobre fondo oscuro); 600 = cielo-texto (enlaces e información sobre fondo claro, 5.9:1 con blanco).
  primary: {
    50:  '#EAF7FC',
    100: '#D3EEF9',
    200: '#A9DDF2',
    300: '#7ACBEA',
    400: '#38B8E4',
    500: '#1590BB',
    600: '#036C91',
    700: '#035A78',
    800: '#044963',
    900: '#073A50',
  },

  // ── Secondary — Naranja de la marca: la acción principal, con texto noche (#0B1423, 6.85:1; el blanco no llega a 4.5:1) ──
  secondary: {
    50:  '#fff7ed',
    100: '#ffedd5',
    200: '#fed7aa',
    300: '#fdba74',
    400: '#FB923C',
    500: '#F77B19',
    600: '#ea580c',
    700: '#c2410c',
    800: '#9a3412',
    900: '#7c2d12',
  },

  // ── Premium — Violet ───────────────────────────
  premium: {
    50:  '#f5f3ff',
    100: '#ede9fe',
    200: '#ddd6fe',
    300: '#c4b5fd',
    400: '#a78bfa',
    500: '#8b5cf6',
    600: '#7c3aed',
    700: '#6d28d9',
    800: '#5b21b6',
    900: '#4c1d95',
  },

  // ── Neutral — Slate ────────────────────────────
  slate: {
    50:  '#f8fafc',
    100: '#f1f5f9',
    200: '#e2e8f0',
    300: '#cbd5e1',
    400: '#94a3b8',
    500: '#64748b',
    600: '#475569',
    700: '#334155',
    800: '#1e293b',
    900: '#0f172a',
  },

  // ── Status ─────────────────────────────────────
  success: {
    50:  '#f0fdf4',
    100: '#dcfce7',
    200: '#bbf7d0',
    300: '#86efac',
    400: '#4ade80',
    500: '#22c55e',
    600: '#16a34a',
    700: '#15803d',
    800: '#166534',
    900: '#14532d',
  },

  warning: {
    50:  '#fffbeb',
    100: '#fef3c7',
    200: '#fde68a',
    300: '#fcd34d',
    400: '#fbbf24',
    500: '#eab308',
    600: '#ca8a04',
    700: '#a16207',
    800: '#854d0e',
    900: '#713f12',
  },

  danger: {
    50:  '#fef2f2',
    100: '#fee2e2',
    200: '#fecaca',
    300: '#fca5a5',
    400: '#f87171',
    500: '#ef4444',
    600: '#dc2626',
    700: '#b91c1c',
    800: '#991b1b',
    900: '#7f1d1d',
  },

  // ── Brand backgrounds ──────────────────────────
  background: {
    light: '#F0F4F8',
    dark:  '#070d1a',
  },

  card: {
    light: '#ffffff',
    dark:  '#0f1624',
  },

  // ── Text ───────────────────────────────────────
  text: {
    primary: {
      light: '#1e293b',
      dark:  '#ffffff',
    },
    secondary: {
      light: '#475569', // slate-600 — 5.9:1 on white ✓
      dark:  '#b0c4d8', // ~8:1 on dark bg ✓
    },
    muted: {
      light: '#64748b', // slate-500 — 4.75:1 on white ✓
      dark:  '#8a9bb0', // ~5.5:1 on dark bg ✓
    },
  },

  // ── Borders ────────────────────────────────────
  border: {
    light: '#e2e8f0',
    dark:  '#1e2d42',
  },

  // ── Gradients (as array for LinearGradient) ────
  gradient: {
    primary:   ['#036C91', '#0B1423'] as const,
    secondary: ['#F77B19', '#FB923C'] as const,
    premium:   ['#7c3aed', '#db2777'] as const,
    hero:      ['#0B1423', '#152238', '#036C91'] as const,
    success:   ['#059669', '#16a34a'] as const,
    card:      ['#EAF7FC', '#F5F7FA'] as const,
    cardDark:  ['#0f1624', '#0c1829'] as const,
  },

  // ── Glassmorphism surfaces ─────────────────────
  glass: {
    light: 'rgba(255, 255, 255, 0.82)',
    dark:  'rgba(7, 13, 26, 0.82)',
    border: {
      light: 'rgba(255, 255, 255, 0.5)',
      dark:  'rgba(255, 255, 255, 0.08)',
    },
  },
};

export const spacing = {
  xs:   4,
  sm:   8,
  md:   12,
  lg:   16,
  xl:   20,
  '2xl': 24,
  '3xl': 32,
  '4xl': 40,
  '5xl': 48,
  '6xl': 64,
};

export const borderRadius = {
  sm:   4,
  md:   8,
  lg:   12,
  xl:   16,
  '2xl': 20,
  '3xl': 24,
  full: 9999,
};

export const fontSize = {
  xs:   11,
  sm:   13,
  base: 15,
  lg:   17,
  xl:   19,
  '2xl': 22,
  '3xl': 28,
  '4xl': 34,
};

export const fontWeight = {
  normal:   '400' as const,
  medium:   '500' as const,
  semibold: '600' as const,
  bold:     '700' as const,
  extrabold:'800' as const,
};

export const shadows = Platform.select({
  ios: {
    sm: { shadowColor: '#000', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.06, shadowRadius: 3  },
    md: { shadowColor: '#000', shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.10, shadowRadius: 8  },
    lg: { shadowColor: '#000', shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.14, shadowRadius: 16 },
    xl: { shadowColor: '#000', shadowOffset: { width: 0, height:10 }, shadowOpacity: 0.18, shadowRadius: 24 },
    brand: {
      shadowColor: '#036C91',
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.28,
      shadowRadius: 12,
    },
  },
  android: {
    sm:    { elevation: 2  },
    md:    { elevation: 5  },
    lg:    { elevation: 10 },
    xl:    { elevation: 16 },
    brand: { elevation: 8  },
  },
  default: {
    sm: {}, md: {}, lg: {}, xl: {}, brand: {},
  },
}) as { sm: object; md: object; lg: object; xl: object; brand: object };

// ── Reusable component styles ──────────────────────
export const commonStyles = {
  card: {
    backgroundColor: colors.card.light,
    borderRadius: borderRadius.xl,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.border.light,
  },

  input: {
    height: 48,
    borderRadius: borderRadius.lg,
    borderWidth: 1,
    borderColor: colors.border.light,
    backgroundColor: colors.card.light,
    paddingHorizontal: spacing.lg,
    fontSize: fontSize.base,
    color: colors.text.primary.light,
  },

  buttonPrimary: {
    height: 48,
    borderRadius: borderRadius.lg,
    backgroundColor: colors.primary[600],
    justifyContent: 'center' as const,
    alignItems: 'center' as const,
  },

  buttonText: {
    color: '#ffffff',
    fontSize: fontSize.base,
    fontWeight: fontWeight.semibold,
    letterSpacing: 0.2,
  },

  container: {
    flex: 1,
    backgroundColor: colors.background.light,
  },

  header: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    backgroundColor: colors.card.light,
    borderBottomWidth: 1,
    borderBottomColor: colors.border.light,
  },

  headerTitle: {
    fontSize: fontSize['2xl'],
    fontWeight: fontWeight.bold,
    color: colors.text.primary.light,
    letterSpacing: -0.3,
  },

  sectionTitle: {
    fontSize: fontSize.lg,
    fontWeight: fontWeight.bold,
    letterSpacing: -0.2,
  },

  badge: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    borderRadius: borderRadius.full,
    alignSelf: 'flex-start' as const,
  },
};
