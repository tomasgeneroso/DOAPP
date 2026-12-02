import { describe, it, expect } from '@jest/globals';
import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';
import { sinEnviarConEnter } from '../client/utils/senalarCampo';

/**
 * Nada se publica con Enter: siempre con el botón (pedido del dueño, 2026-12-01: «se pueden publicar con Enter los posts de trabajos»; antes, 2026-11-27, solo
 * el formulario de publicar un trabajo lo frenaba). Enter dentro de un campo de una línea envía el formulario sin que nadie toque el botón.
 *
 * Esta guarda recorre TODOS los `<form onSubmit>` de la web y exige `onKeyDown={sinEnviarConEnter}`, salvo los que figuran abajo con su razón. Un formulario
 * nuevo tiene que llevar la guarda o anotarse acá (y la razón tiene que ser de verdad: ingresar, buscar, o mandar un mensaje de una conversación).
 */
const RAIZ = process.cwd();

/** Archivo → razón. Todos los formularios del archivo conservan el Enter. */
const CON_ENTER: Record<string, string> = {
  'client/components/CambiarContrasena.tsx': 'cambiar la contraseña: nada se publica',
  'client/components/SearchBar.tsx': 'buscador',
  'client/components/admin/ClaveDePanel.tsx': 'claves del panel: se escriben y se envían',
  'client/pages/BlogsScreen.tsx': 'buscador de artículos',
  'client/pages/EtiquetaPage.tsx': 'buscador por etiqueta',
  'client/pages/Profesionales.tsx': 'buscador de profesionales',
  'client/pages/ForgotPassword.tsx': 'ingreso',
  'client/pages/ResetPassword.tsx': 'ingreso',
  'client/pages/LoginScreen.tsx': 'ingreso y registro',
  'client/pages/CompleteRegistration.tsx': 'pasos del registro de la cuenta',
  'client/pages/MessagesScreen.tsx': 'mensaje de una conversación',
  'client/pages/TicketDetail.tsx': 'mensaje de una conversación con soporte',
  'client/pages/DisputeDetail.tsx': 'mensaje de una conversación del reclamo',
  'client/pages/admin/TicketDetail.tsx': 'respuesta de una conversación con soporte',
};
/** Archivo → manejadores que conservan el Enter (el resto de sus formularios, no). */
const SOLO_ESTOS: Record<string, string[]> = {
  'client/pages/ChatScreen.tsx': ['handleSendMessage'],
  'client/pages/admin/AdminDisputeDetail.tsx': ['handleSendAdminMessage'],
};

const archivos = (carpeta: string): string[] =>
  readdirSync(join(RAIZ, carpeta), { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? (['node_modules', 'dist'].includes(e.name) ? [] : archivos(`${carpeta}/${e.name}`)) : /\.tsx$/.test(e.name) ? [`${carpeta}/${e.name}`] : [],
  );

/** El texto de la etiqueta de apertura de un `<form`, sin cortarse en un `>` de una flecha (`=>`) ni dentro de llaves. */
function etiquetaDe(s: string, desde: number): string {
  let llaves = 0;
  for (let i = desde; i < s.length; i++) {
    const c = s[i];
    if (c === '{') llaves++;
    else if (c === '}') llaves--;
    else if (c === '>' && llaves === 0 && s[i - 1] !== '=') return s.slice(desde, i + 1);
  }
  return s.slice(desde, desde + 200);
}
const manejadorDe = (tag: string): string => tag.match(/onSubmit=\{\s*(?:\([^)]*\)\s*=>\s*)?\{?\s*(?:void\s+)?([A-Za-z_]\w*)/)?.[1] ?? '?';

/** Todos los formularios que envían algo: archivo, manejador y si tienen la guarda. */
const formularios = archivos('client').flatMap((f) => {
  const s = readFileSync(join(RAIZ, f), 'utf8');
  return [...s.matchAll(/<form\b/g)]
    .map((m) => etiquetaDe(s, m.index!))
    .filter((tag) => /onSubmit=/.test(tag))
    .map((tag) => ({ f, h: manejadorDe(tag), guardado: /onKeyDown=\{sinEnviarConEnter\}/.test(tag) }));
});
const conservaElEnter = (x: { f: string; h: string }) => x.f in CON_ENTER || (SOLO_ESTOS[x.f] ?? []).includes(x.h);

describe('nada se publica con Enter', () => {
  it('todo formulario que crea algo lleva la guarda', () => {
    expect(formularios.filter((x) => !x.guardado && !conservaElEnter(x)).map((x) => `${x.f} → ${x.h}`)).toEqual([]);
  });

  it('la lista de excepciones no se pudre: cada una existe y sigue siendo un formulario', () => {
    const hay = (f: string) => formularios.some((x) => x.f === f);
    expect(Object.keys(CON_ENTER).filter((f) => !hay(f))).toEqual([]);
    expect(Object.entries(SOLO_ESTOS).flatMap(([f, hs]) => hs.filter((h) => !formularios.some((x) => x.f === f && x.h === h)).map((h) => `${f} → ${h}`))).toEqual([]);
  });

  it('un formulario con la guarda no figura entre las excepciones (una sola razón)', () => {
    expect(formularios.filter((x) => x.guardado && conservaElEnter(x)).map((x) => `${x.f} → ${x.h}`)).toEqual([]);
  });

  it('la función: Enter en un campo de una línea no envía; en un cuadro de texto largo sigue haciendo renglón; otras teclas no se tocan', () => {
    const tecla = (key: string, tagName: string) => {
      let frenado = false;
      sinEnviarConEnter({ key, target: { tagName } as unknown as EventTarget, preventDefault: () => { frenado = true; } });
      return frenado;
    };
    expect(tecla('Enter', 'INPUT')).toBe(true);
    expect(tecla('Enter', 'TEXTAREA')).toBe(false);
    expect(tecla('a', 'INPUT')).toBe(false);
    expect(tecla(' ', 'INPUT')).toBe(false);
  });
});
