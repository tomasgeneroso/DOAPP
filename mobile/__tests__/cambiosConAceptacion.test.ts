import * as fs from 'fs';
import * as path from 'path';

const mockGet = jest.fn();
const mockPost = jest.fn();
const mockPut = jest.fn();
const mockDel = jest.fn();
jest.mock('../services/api', () => ({
  __esModule: true,
  get: (...a: unknown[]) => mockGet(...a),
  post: (...a: unknown[]) => mockPost(...a),
  put: (...a: unknown[]) => mockPut(...a),
  del: (...a: unknown[]) => mockDel(...a),
}));

import {
  armarCambioDeTarea,
  editarTareaDirecto,
  interpretarGuardadoDelTrabajo,
  interpretarListaDeTareas,
  leTocaResponder,
  leerCambiosDelTrabajo,
  pedidoPendienteDeLaTarea,
  pedirCambioDeTarea,
  puedeRetirar,
  responderCambioDeTarea,
  responderCambioDelTrabajo,
  retirarCambioDeTarea,
  siguienteEstadoDeTarea,
} from '../services/cambiosConAceptacion';

beforeEach(() => {
  mockGet.mockReset();
  mockPost.mockReset();
  mockPut.mockReset();
  mockDel.mockReset();
});

const tarea = { title: 'Pintar el living', description: 'Dos manos', dueDate: '2026-12-10T15:00:00.000Z' };

describe('interpretarListaDeTareas', () => {
  it('lo que no es una lista válida da null, nunca una lista vacía inventada', () => {
    expect(interpretarListaDeTareas(null)).toBeNull();
    expect(interpretarListaDeTareas({ success: false, message: 'x' })).toBeNull();
    expect(interpretarListaDeTareas({ success: true })).toBeNull();
  });

  it('si el servidor no dice cómo se cambia, la app no ofrece cambiar (cerrado)', () => {
    const l = interpretarListaDeTareas({ success: true, tasks: [{ id: 't1', title: 'A', status: 'pending' }], isOwner: true });
    expect(l?.modoDeCambio).toBe('cerrado');
    expect(l?.puedeAgregar).toBe(false);
    expect(l?.soyDueno).toBe(true);
    expect(l?.soyTrabajador).toBe(false);
  });

  it('lee modo, quién es quién y la cronología tal como los manda el servidor', () => {
    const l = interpretarListaDeTareas({
      success: true,
      tasks: [{ id: 't1', title: 'A', status: 'in_progress', orderIndex: 2, description: null, dueDate: null, isUnlocked: true }],
      progress: 50,
      isOwner: false,
      isWorker: true,
      puedeAgregar: false,
      motivoParaNoAgregar: 'La lista quedó fija al contratar.',
      modoDeCambio: 'con_aceptacion',
      cambios: [{ id: 'c1' }],
    });
    expect(l?.modoDeCambio).toBe('con_aceptacion');
    expect(l?.soyTrabajador).toBe(true);
    expect(l?.tareas[0].status).toBe('in_progress');
    expect(l?.motivoParaNoAgregar).toBe('La lista quedó fija al contratar.');
    expect(l?.cambios).toHaveLength(1);
  });

  it('las tareas se marcan solo si el servidor dice que el trabajo ya empezó (hallazgo 24); sin ese dato, no se ofrece', () => {
    const base = { success: true, tasks: [], progress: 0, isOwner: false, isWorker: true };
    const sinEmpezar = interpretarListaDeTareas({ ...base, puedeMarcar: false, motivoParaNoMarcar: 'Las tareas se pueden marcar desde que el trabajo empieza.' });
    expect([sinEmpezar?.puedeMarcar, sinEmpezar?.motivoParaNoMarcar]).toEqual([false, 'Las tareas se pueden marcar desde que el trabajo empieza.']);
    expect(interpretarListaDeTareas({ ...base, puedeMarcar: true })?.puedeMarcar).toBe(true);
    expect(interpretarListaDeTareas(base)?.puedeMarcar).toBe(false);
  });

  it('un estado raro de tarea no rompe: queda pendiente', () => {
    expect(interpretarListaDeTareas({ success: true, tasks: [{ id: 't1', title: 'A', status: 'raro' }] })?.tareas[0].status).toBe('pending');
  });
});

describe('armarCambioDeTarea: solo lo que cambia de verdad', () => {
  it('manda solo el título si solo cambió el título', () => {
    const r = armarCambioDeTarea(tarea, { titulo: 'Pintar el comedor', descripcion: 'Dos manos', dia: '2026-12-10' });
    expect(r).toEqual({ ok: true, cambios: { title: 'Pintar el comedor' } });
  });

  it('sin cambios no hay pedido', () => {
    expect(armarCambioDeTarea(tarea, { titulo: ' Pintar el living ', descripcion: 'Dos manos', dia: '2026-12-10' })).toEqual({ ok: false, error: 'No cambiaste nada de la tarea.' });
  });

  it('el título es obligatorio y tiene tope', () => {
    expect(armarCambioDeTarea(tarea, { titulo: '  ', descripcion: '', dia: '' }).ok).toBe(false);
    expect(armarCambioDeTarea(tarea, { titulo: 'x'.repeat(201), descripcion: '', dia: '2026-12-10' }).ok).toBe(false);
  });

  it('vaciar la descripción o el día los quita (null), no los deja como estaban', () => {
    const r = armarCambioDeTarea(tarea, { titulo: tarea.title, descripcion: '', dia: '' });
    expect(r).toEqual({ ok: true, cambios: { description: null, dueDate: null } });
  });

  it('un día mal escrito se explica antes de mandar', () => {
    for (const malo of ['10/12/2026', '2026-13-45', 'mañana', '2026-12-1']) {
      const r = armarCambioDeTarea(tarea, { titulo: tarea.title, descripcion: 'Dos manos', dia: malo });
      expect(r.ok).toBe(false);
    }
  });

  it('un día nuevo se manda como el mediodía argentino de ese día', () => {
    const r = armarCambioDeTarea({ ...tarea, dueDate: null }, { titulo: tarea.title, descripcion: 'Dos manos', dia: '2026-12-15' });
    expect(r).toEqual({ ok: true, cambios: { dueDate: '2026-12-15T15:00:00.000Z' } });
  });
});

describe('pedidos de cambio de una tarea', () => {
  it('pedir editar arma la ruta y el cuerpo, con el motivo recortado', async () => {
    mockPost.mockResolvedValue({ success: true, message: 'Pedido enviado', tasks: [], cambios: [], modoDeCambio: 'con_aceptacion' });
    const r = await pedirCambioDeTarea('j1', 't1', { tipo: 'editar', cambios: { title: 'Nuevo' }, motivo: '  porque sí ' });
    expect(mockPost).toHaveBeenCalledWith('/jobs/j1/tasks/t1/cambios', { tipo: 'editar', title: 'Nuevo', motivo: 'porque sí' });
    expect(r.ok).toBe(true);
    expect(r.mensaje).toBe('Pedido enviado');
    expect(r.lista?.modoDeCambio).toBe('con_aceptacion');
  });

  it('pedir quitar no lleva campos de edición', async () => {
    mockPost.mockResolvedValue({ success: true, tasks: [] });
    await pedirCambioDeTarea('j1', 't1', { tipo: 'quitar', cambios: { title: 'no se manda' } });
    expect(mockPost).toHaveBeenCalledWith('/jobs/j1/tasks/t1/cambios', { tipo: 'quitar' });
  });

  it('un error del servidor llega como mensaje, sin lanzar', async () => {
    mockPost.mockResolvedValue({ success: false, status: 409, code: 'CAMBIO_CON_ACEPTACION', message: 'Ya hay un pedido pendiente.' });
    const r = await pedirCambioDeTarea('j1', 't1', { tipo: 'quitar' });
    expect(r).toEqual({ ok: false, mensaje: 'Ya hay un pedido pendiente.' });
  });

  it('una falla de red sin mensaje igual dice algo', async () => {
    mockPost.mockResolvedValue({ success: false });
    const r = await retirarCambioDeTarea('j1', 'c1');
    expect(r.ok).toBe(false);
    expect(r.mensaje.length).toBeGreaterThan(10);
  });

  it('responder manda acepta y el motivo; sin motivo no manda uno vacío', async () => {
    mockPost.mockResolvedValue({ success: true, tasks: [], message: 'Aceptado.' });
    await responderCambioDeTarea('j1', 'c1', true);
    expect(mockPost).toHaveBeenLastCalledWith('/jobs/j1/tasks/cambios/c1/responder', { acepta: true, motivo: undefined });
    await responderCambioDeTarea('j1', 'c1', false, ' no me sirve ');
    expect(mockPost).toHaveBeenLastCalledWith('/jobs/j1/tasks/cambios/c1/responder', { acepta: false, motivo: 'no me sirve' });
  });

  it('retirar usa DELETE sobre el pedido', async () => {
    mockDel.mockResolvedValue({ success: true, tasks: [] });
    await retirarCambioDeTarea('j1', 'c1');
    expect(mockDel).toHaveBeenCalledWith('/jobs/j1/tasks/cambios/c1');
  });

  it('sin personas elegidas se edita directo por la ruta de siempre', async () => {
    mockPut.mockResolvedValue({ success: true, tasks: [] });
    await editarTareaDirecto('j1', 't1', { title: 'X' });
    expect(mockPut).toHaveBeenCalledWith('/jobs/j1/tasks/t1', { title: 'X' });
  });
});

describe('cambios del trabajo', () => {
  it('un 403 o 404 es «no sos parte» (no se muestra), cualquier otra falla se distingue', async () => {
    mockGet.mockResolvedValueOnce({ success: false, status: 403 });
    expect(await leerCambiosDelTrabajo('j1')).toEqual({ estado: 'sin_acceso' });
    mockGet.mockResolvedValueOnce({ success: false, status: 404 });
    expect(await leerCambiosDelTrabajo('j1')).toEqual({ estado: 'sin_acceso' });
    mockGet.mockResolvedValueOnce({ success: false, error: 'NETWORK_ERROR' });
    expect(await leerCambiosDelTrabajo('j1')).toEqual({ estado: 'falla' });
  });

  it('lee la cronología, el modo y quién es el dueño', async () => {
    mockGet.mockResolvedValue({ success: true, esDueno: true, modoDeCambio: 'con_aceptacion', cambios: [{ id: 'c1' }] });
    const r = await leerCambiosDelTrabajo('j1');
    expect(r.estado).toBe('ok');
    if (r.estado === 'ok') {
      expect(r.datos.soyDueno).toBe(true);
      expect(r.datos.modoDeCambio).toBe('con_aceptacion');
      expect(r.datos.cambios).toHaveLength(1);
    }
    expect(mockGet).toHaveBeenCalledWith('/jobs/j1/cambios');
  });

  it('responder devuelve la cronología nueva; quién es el dueño queda «sin decir» (la respuesta no lo trae)', async () => {
    mockPost.mockResolvedValue({ success: true, message: 'Aceptado: el cambio ya está aplicado al trabajo.', cambios: [], modoDeCambio: 'con_aceptacion' });
    const r = await responderCambioDelTrabajo('j1', 'c1', true);
    expect(mockPost).toHaveBeenCalledWith('/jobs/j1/cambios/c1/responder', { acepta: true, motivo: undefined });
    expect(r.ok).toBe(true);
    expect(r.lista?.soyDueno).toBeNull();
  });
});

describe('guardar la edición del trabajo', () => {
  it('con personas elegidas dice que es un PEDIDO, no que se guardó', () => {
    const r = interpretarGuardadoDelTrabajo({ success: true, pedidoDeCambio: { id: 'c1' }, message: 'Pedido enviado: el trabajo queda como estaba.' });
    expect(r.tipo).toBe('pedido');
  });

  it('sin personas elegidas se guardó', () => {
    expect(interpretarGuardadoDelTrabajo({ success: true, job: {} }).tipo).toBe('guardado');
  });

  it('un error conserva el mensaje del servidor (por ejemplo las fechas acordadas en el contrato)', () => {
    expect(interpretarGuardadoDelTrabajo({ success: false, code: 'FECHAS_ACORDADAS_EN_EL_CONTRATO', message: 'Las fechas se cambian con un pedido del contrato.' })).toEqual({
      tipo: 'error',
      mensaje: 'Las fechas se cambian con un pedido del contrato.',
    });
    expect(interpretarGuardadoDelTrabajo(undefined).tipo).toBe('error');
  });
});

describe('a quién le toca', () => {
  const pedido = (extra: Record<string, unknown> = {}) => ({
    estado: 'pending',
    quien: { id: 'dueño' },
    deben: [{ id: 'ana' }, { id: 'luis' }],
    respuestas: [{ id: 'luis' }],
    ...extra,
  });

  it('responde quien debe y todavía no respondió', () => {
    expect(leTocaResponder(pedido(), 'ana')).toBe(true);
    expect(leTocaResponder(pedido(), 'luis')).toBe(false);
    expect(leTocaResponder(pedido(), 'dueño')).toBe(false);
    expect(leTocaResponder(pedido(), null)).toBe(false);
  });

  it('un pedido que ya no espera respuesta no se responde ni se retira', () => {
    for (const estado of ['applied', 'rejected', 'cancelled', 'expired', 'direct']) {
      expect(leTocaResponder(pedido({ estado }), 'ana')).toBe(false);
      expect(puedeRetirar(pedido({ estado }), 'dueño')).toBe(false);
    }
  });

  it('retira quien lo pidió', () => {
    expect(puedeRetirar(pedido(), 'dueño')).toBe(true);
    expect(puedeRetirar(pedido(), 'ana')).toBe(false);
  });

  it('encuentra el pedido pendiente de UNA tarea', () => {
    const cambios: any[] = [
      { id: 'a', tareaId: 't1', estado: 'applied' },
      { id: 'b', tareaId: 't2', estado: 'pending' },
      { id: 'c', tareaId: 't1', estado: 'pending' },
    ];
    expect(pedidoPendienteDeLaTarea(cambios, 't1')?.id).toBe('c');
    expect(pedidoPendienteDeLaTarea(cambios, 't3')).toBeUndefined();
  });
});

describe('avance de una tarea', () => {
  it('empezar, terminar y reabrir', () => {
    expect(siguienteEstadoDeTarea('pending').a).toBe('in_progress');
    expect(siguienteEstadoDeTarea('in_progress').a).toBe('completed');
    expect(siguienteEstadoDeTarea('completed').a).toBe('in_progress');
  });
});

describe('la advertencia de revisar antes de aceptar está en toda pantalla donde se acepta', () => {
  const raiz = path.resolve(__dirname, '..');
  const leer = (relativa: string) => fs.readFileSync(path.join(raiz, relativa), 'utf8');

  it.each([
    'components/CambiosConAceptacion.tsx',
    'components/PedidoDeCambioDePresupuesto.tsx',
    'app/contracts/change-request/[id].tsx',
  ])('%s usa el texto compartido', (archivo) => {
    expect(leer(archivo)).toContain('ADVERTENCIA_REVISAR_ANTES_DE_ACEPTAR');
  });

  it('la edición del trabajo no dice «guardado» cuando solo se mandó un pedido', () => {
    const fuente = leer('app/job/edit/[id].tsx');
    expect(fuente).toContain('interpretarGuardadoDelTrabajo');
    expect(fuente).toContain("resultado.tipo === 'pedido'");
  });

  it('el detalle del trabajo muestra los cambios y las tareas', () => {
    const fuente = leer('app/job/[id].tsx');
    expect(fuente).toContain('<CambiosDelTrabajo');
    expect(fuente).toContain('<ListaDeTareasDelTrabajo');
  });
});
