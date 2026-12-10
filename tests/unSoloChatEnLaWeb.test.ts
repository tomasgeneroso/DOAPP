import { describe, it, expect } from '@jest/globals';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { avisosDelContrato, codigoDelTrabajo, contratoVigenteParaAvisar, SUGERENCIAS_DE_PRESENTACION } from '../shared/chat/avisosDelContrato.js';

/**
 * Un solo chat en la web (pedido del dueño, 2026-12-10: «hay dos vías para chatear: /messages y /chat; dejar el necesario sin perder cualidades»).
 * `/messages` es el chat; `/chat/:id` solo redirige. Lo que tenía la otra pantalla vive en `/messages`.
 */
const RAIZ = process.cwd(); // process.cwd() y no __dirname: bajo ESM __dirname no existe
const leer = (ruta: string) => readFileSync(join(RAIZ, ruta), 'utf8');

const archivos = (carpeta: string): string[] =>
  readdirSync(join(RAIZ, carpeta), { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? (['node_modules', 'dist'].includes(e.name) ? [] : archivos(`${carpeta}/${e.name}`)) : /\.tsx?$/.test(e.name) ? [`${carpeta}/${e.name}`] : [],
  );

describe('en la web hay un solo chat', () => {
  it('la segunda pantalla de chat ya no existe y /chat/:id redirige a /messages/:id con su consulta', () => {
    expect(existsSync(join(RAIZ, 'client/pages/ChatScreen.tsx'))).toBe(false);
    const app = leer('client/App.tsx');
    expect(app).not.toContain('ChatScreen');
    expect(app).toContain('<Route path="/chat/:id" element={<RedirigirAlChat />} />');
    expect(app).toMatch(/function RedirigirAlChat\(\)[\s\S]*?\/messages\/\$\{encodeURIComponent\(id \|\| ""\)\}\$\{search\}\$\{hash\}/);
  });

  it('ninguna pantalla navega a /chat/…: todas van a /messages/…', () => {
    const quienes = archivos('client').filter((f) => /navigate\(`\/chat\/|to=\{`\/chat\/|href=\{?`\/chat\//.test(leer(f)));
    expect(quienes).toEqual([]);
  });

  it('el chat conserva lo que tenía la otra pantalla', () => {
    const chat = leer('client/pages/MessagesScreen.tsx');
    for (const pieza of ['<InsigniaDelTrabajo', '<ProponerPrecioEnElChat', '<TrabajosDeLaOtraPersona', '<AvisosDelContratoEnElChat', '<SugerenciasDePresentacion', '<TextoConEnlaces']) {
      expect(chat).toContain(pieza);
    }
    // «Proponer precio» se abre acá mismo (antes mandaba a la otra pantalla)
    expect(chat).not.toContain('navigate(`/chat/');
    // una conversación que no está en la lista se pide por su id
    expect(chat).toContain('/api/chat/conversations/${encodeURIComponent(conversationIdParam)}');
  });

  it('el botón «Enviar mensaje» de una propuesta abre la conversación (no manda un id de persona como si fuera de conversación)', () => {
    const detalle = leer('client/pages/ProposalDetail.tsx');
    expect(detalle).toContain('onClick={abrirChat}');
    expect(detalle).toContain('participantId: otherParty.id');
    expect(detalle).not.toContain('/chat/${proposal.freelancer.id}');
  });
});

describe('avisos del contrato para quien fue elegido', () => {
  const ahora = new Date('2026-12-10T12:00:00Z');
  const enHoras = (h: number) => new Date(ahora.getTime() + h * 3_600_000).toISOString();

  it('solo los ve quien trabaja', () => {
    expect(avisosDelContrato({ status: 'pending', job: { startDate: enHoras(2) } }, false, ahora)).toEqual([]);
    expect(avisosDelContrato(null, true, ahora)).toEqual([]);
  });

  it('«te eligieron» mientras el contrato espera', () => {
    expect(avisosDelContrato({ status: 'pending', job: { startDate: enHoras(48) } }, true, ahora)).toEqual([{ tipo: 'seleccionado' }]);
  });

  it('«empieza en X» desde 6 horas antes, con horas y minutos', () => {
    expect(avisosDelContrato({ status: 'accepted', job: { startDate: enHoras(7) } }, true, ahora)).toEqual([]);
    expect(avisosDelContrato({ status: 'accepted', job: { startDate: enHoras(2.5) } }, true, ahora)).toEqual([{ tipo: 'pronto', horas: 2, minutos: 30 }]);
    expect(avisosDelContrato({ status: 'accepted', job: { startDate: enHoras(0.5) } }, true, ahora)).toEqual([{ tipo: 'pronto', horas: 0, minutos: 30 }]);
  });

  it('«en curso» cuando la hora de inicio ya pasó y el trabajo o el contrato están en curso', () => {
    expect(avisosDelContrato({ status: 'in_progress', job: { startDate: enHoras(-1), status: 'in_progress' } }, true, ahora)).toEqual([{ tipo: 'en_curso' }]);
    expect(avisosDelContrato({ status: 'accepted', job: { startDate: enHoras(-1), status: 'open' } }, true, ahora)).toEqual([]);
  });

  it('un contrato cancelado, rechazado, terminado o en reclamo no avisa «empieza en 3 horas»', () => {
    for (const status of ['cancelled', 'rejected', 'completed', 'disputed']) {
      expect(avisosDelContrato({ status, job: { startDate: enHoras(3), status: 'open' } }, true, ahora)).toEqual([]);
    }
  });

  it('un contrato que ya no está vigente tampoco muestra su código de emparejamiento', () => {
    expect(contratoVigenteParaAvisar('pending')).toBe(true);
    expect(contratoVigenteParaAvisar('in_progress')).toBe(true);
    for (const status of ['cancelled', 'rejected', 'completed', 'disputed', '', null, undefined]) expect(contratoVigenteParaAvisar(status as any)).toBe(false);
  });

  it('el código del trabajo son los 8 primeros caracteres en mayúsculas', () => {
    expect(codigoDelTrabajo('3f2a9c1e-77aa-4b1c-9d00-aaaaaaaaaaaa')).toBe('3F2A9C1E');
    expect(codigoDelTrabajo(null)).toBe('');
    expect(codigoDelTrabajo(undefined)).toBe('');
  });

  it('hay tres sugerencias de presentación', () => {
    expect(SUGERENCIAS_DE_PRESENTACION).toHaveLength(3);
  });
});
