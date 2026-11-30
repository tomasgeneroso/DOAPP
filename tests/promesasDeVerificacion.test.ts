import { describe, it, expect } from '@jest/globals';
import { readFileSync, readdirSync, statSync } from 'fs';
import { join } from 'path';

/**
 * «Prometer solo lo que DOAPP hace» (plan «Momentos DOAPP»; pedido del dueño, 2026-11-29). DOAPP comprueba identidades solo con el módulo `identity:didit`
 * encendido. Un texto que prometa «verificado» tiene que depender de eso: así vuelve solo el día que se enciende. No cuentan las etiquetas que describen a una
 * cuenta que SÍ está verificada, los textos legales ni el panel del equipo.
 */
const raiz = process.cwd();
const leer = (ruta: string) => readFileSync(join(raiz, ruta), 'utf8').replace(/\r\n/g, '\n');

const archivos = (carpeta: string): string[] =>
  readdirSync(join(raiz, carpeta)).flatMap((nombre) => {
    const ruta = `${carpeta}/${nombre}`;
    if (['node_modules', 'admin', 'legal', 'locales', '__tests__'].includes(nombre)) return [];
    if (statSync(join(raiz, ruta)).isDirectory()) return archivos(ruta);
    return /\.(ts|tsx)$/.test(nombre) ? [ruta] : [];
  });

/** Frases que prometen que DOAPP comprueba a la gente. */
const PROMESA = /(profesional|usuario|perfil|trabajador|persona)(es|s)? verificad[oa]s?|PRO Verificado|Verificamos tus|verificación de documentos|badge verificado|\{\{tier\}\} verificado/i;
const DEPENDE = /useVerificacionEncendida|diditEncendido|verificacionConDidit/;

describe('ningún texto promete verificación con la verificación apagada', () => {
  it('toda pantalla (web y app) que promete verificación depende de que esté encendida', () => {
    const sinCondicion = ['client/components', 'client/pages', 'client/hooks', 'mobile/app', 'mobile/components']
      .flatMap(archivos)
      .filter((ruta) => {
        const codigo = leer(ruta).replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '');
        return PROMESA.test(codigo) && !DEPENDE.test(codigo);
      });
    expect(sinCondicion).toEqual([]);
  });

  it.each(['es', 'en'])('en %s, los textos que se muestran siempre no prometen verificación; la promesa queda guardada aparte', (idioma) => {
    const t = JSON.parse(leer(`client/i18n/locales/${idioma}.json`));
    for (const texto of [t.membershipSuccess.benefit2Desc, t.dashboard.completeProfile.dniDesc]) expect(texto).not.toMatch(/verif/i);
    for (const guardado of [t.membershipSuccess.benefit2DescVerificado, t.dashboard.completeProfile.dniDescVerificacion]) expect(guardado).toMatch(/verif/i);
  });

  it('el registro (antes de ingresar) no dice que el DNI sirve para verificar la identidad', () => {
    for (const ruta of ['client/pages/LoginScreen.tsx', 'mobile/app/(auth)/register.tsx']) expect(leer(ruta)).not.toMatch(/para verificar tu identidad/);
  });

  it('las pantallas sin sesión pueden saber si está encendida', () => {
    expect(leer('server/routes/config.ts')).toContain('verificacionConDidit: verificacionConDiditActiva()');
    expect(leer('client/hooks/usePlatformPhase.ts')).toContain('export function useVerificacionEncendida');
  });

  it('el correo de identidad aprobada no promete más propuestas (no está medido)', () => {
    expect(leer('server/services/email.ts')).not.toMatch(/reciben en promedio/);
  });
});
