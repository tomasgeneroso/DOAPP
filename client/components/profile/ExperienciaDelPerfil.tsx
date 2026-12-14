import { useId, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Briefcase, Download, FileText, Loader2, Pencil, Plus, Trash2, Upload } from 'lucide-react';
import Transicion from '../ui/Transicion';
import Modal from '../ui/Modal';
import { useToast } from '../ui/Toast';
import { sinEnviarConEnter } from '../../utils/senalarCampo';
import { pedirAlServidor } from '../admin/pedirAlServidor';
import {
  AVISO_DEL_CURRICULUM,
  CV_BYTES_MAXIMOS,
  CV_MEGAS_MAXIMOS,
  LARGOS_MAXIMOS,
  MAXIMO_DE_PUESTOS,
  mesDeHoy,
  sanearExperiencia,
  textoDelPeriodo,
  type PuestoDeExperiencia,
} from '../../../shared/perfil/experiencia';

/**
 * Experiencia laboral y currículum del perfil (pedido del dueño, 2026-12-08: «poder añadir experiencia y currículum descargable para el caso de IT u otros
 * profesionales; esta opción puede configurarse desde un engranaje»). Regla única: shared/perfil/experiencia.ts.
 *
 *  - `InterruptorDeExperiencia`: lo que va dentro de la ventana «Configurar el perfil» del engranaje (perfil propio): muestra u oculta la sección.
 *  - `ExperienciaDelPerfil`: la tarjeta. En un perfil ajeno, la lista y «Descargar currículum» (con sesión). En el propio, además, editar la lista, agregar puestos y
 *    subir, cambiar o quitar el PDF: todo eso en una ventana («Experiencia y currículum», pedido del dueño, 2026-12-11).
 */

export interface ExperienciaPropia {
  mostrar: boolean;
  experiencia: PuestoDeExperiencia[];
  curriculum: { subidoEl: string } | null;
}

export function InterruptorDeExperiencia({ propia, token, alCambiar }: { propia: ExperienciaPropia | null; token?: string | null; alCambiar: (nueva: ExperienciaPropia) => void }) {
  const toast = useToast();
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const encendido = !!propia?.mostrar;

  const cambiar = async () => {
    if (guardando || !propia) return;
    setGuardando(true);
    setError(null);
    try {
      const d = await pedirAlServidor<{ data: ExperienciaPropia }>('/api/users/me/experiencia', { metodo: 'PUT', cuerpo: { mostrar: !encendido }, token });
      alCambiar(d.data);
      toast.success(d.data.mostrar ? 'Tu perfil ahora muestra tu experiencia' : 'Tu experiencia quedó guardada y oculta');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setGuardando(false);
    }
  };

  return (
    <div className="space-y-2" data-testid="interruptor-de-experiencia">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-slate-900 dark:text-white">Experiencia y currículum</p>
          <p className="text-xs text-slate-500 dark:text-slate-400">Mostrá dónde trabajaste y dejá tu currículum para descargar. Pensado para IT y profesionales con trayectoria.</p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={encendido}
          aria-label="Mostrar experiencia y currículum en mi perfil"
          onClick={cambiar}
          disabled={guardando || !propia}
          className={`relative inline-flex h-6 w-11 flex-shrink-0 items-center rounded-full transition-colors disabled:opacity-60 ${encendido ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-600'}`}
        >
          <span className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${encendido ? 'translate-x-5' : 'translate-x-0.5'}`} />
        </button>
      </div>
      <Transicion mostrar={!!error}>{error && <p role="alert" className="text-xs text-red-600 dark:text-red-400">{error}</p>}</Transicion>
    </div>
  );
}

const fecha = (iso: string) => new Date(iso).toLocaleDateString('es-AR', { day: 'numeric', month: 'long', year: 'numeric' });

/** Un puesto en blanco para el editor. */
const puestoNuevo = (i: number): PuestoDeExperiencia => ({ id: `nuevo-${Date.now().toString(36)}-${i}`, puesto: '', lugar: '', desde: '', hasta: '', actual: false, descripcion: '' });

function ListaDePuestos({ puestos }: { puestos: PuestoDeExperiencia[] }) {
  return (
    <ol className="space-y-4" data-testid="lista-de-experiencia">
      {puestos.map((p) => (
        <li key={p.id} className="relative border-l-2 border-sky-200 pl-4 dark:border-sky-800" data-testid="puesto-de-experiencia">
          <p className="font-semibold text-slate-900 dark:text-white">{p.puesto}</p>
          {p.lugar && <p className="text-sm text-slate-700 dark:text-slate-300">{p.lugar}</p>}
          <p className="text-xs text-slate-500 dark:text-slate-400">{textoDelPeriodo(p)}</p>
          {p.descripcion && <p className="mt-1 whitespace-pre-line text-sm text-slate-600 dark:text-slate-400">{p.descripcion}</p>}
        </li>
      ))}
    </ol>
  );
}

function DescargarCurriculum({ userId, nombre, token, conSesion }: { userId: string; nombre: string; token?: string | null; conSesion: boolean }) {
  const [bajando, setBajando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!conSesion) {
    return (
      <p className="text-sm text-slate-600 dark:text-slate-400" data-testid="curriculum-con-sesion">
        <Link to="/login" className="font-semibold text-sky-700 hover:underline dark:text-sky-300">Ingresá</Link> para descargar el currículum de {nombre.split(' ')[0] || 'esta persona'}.
      </p>
    );
  }
  const bajar = async () => {
    if (bajando) return;
    setBajando(true);
    setError(null);
    try {
      const r = await fetch(`/api/users/${encodeURIComponent(userId)}/curriculum`, { credentials: 'include', headers: token ? { Authorization: `Bearer ${token}` } : undefined });
      if (!r.ok) {
        const d = await r.json().catch(() => ({}));
        throw new Error(d?.message || 'No pudimos descargar el currículum. Probá de nuevo.');
      }
      const archivo = await r.blob();
      const nombreDelArchivo = /filename="([^"]+)"/.exec(r.headers.get('Content-Disposition') || '')?.[1] || 'curriculum.pdf';
      const url = URL.createObjectURL(archivo);
      const a = document.createElement('a');
      a.href = url;
      a.download = nombreDelArchivo;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (e) {
      setError((e as Error).message || 'Sin conexión. Revisá tu internet y probá de nuevo.');
    } finally {
      setBajando(false);
    }
  };
  return (
    <div className="space-y-1">
      <button
        type="button"
        onClick={bajar}
        disabled={bajando}
        data-testid="descargar-curriculum"
        className="inline-flex items-center gap-2 rounded-lg bg-sky-600 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-700 disabled:opacity-60"
      >
        {bajando ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Download className="h-4 w-4" aria-hidden="true" />}
        Descargar currículum (PDF)
      </button>
      <Transicion mostrar={!!error}>{error && <p role="alert" className="text-xs text-red-600 dark:text-red-400">{error}</p>}</Transicion>
    </div>
  );
}

function CurriculumPropio({ propia, userId, nombre, token, alCambiar }: { propia: ExperienciaPropia; userId: string; nombre: string; token?: string | null; alCambiar: (nueva: ExperienciaPropia) => void }) {
  const toast = useToast();
  const entrada = useRef<HTMLInputElement>(null);
  const idAviso = useId();
  const [subiendo, setSubiendo] = useState(false);
  const [quitando, setQuitando] = useState(false);
  const [confirmarQuitar, setConfirmarQuitar] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const subir = async (e: ChangeEvent<HTMLInputElement>) => {
    const archivo = e.target.files?.[0];
    e.target.value = '';
    if (!archivo || subiendo) return;
    setError(null);
    if (archivo.type !== 'application/pdf') {
      setError('El currículum tiene que ser un PDF.');
      return;
    }
    if (archivo.size > CV_BYTES_MAXIMOS) {
      setError(`El currículum puede pesar hasta ${CV_MEGAS_MAXIMOS} MB.`);
      return;
    }
    setSubiendo(true);
    try {
      const formulario = new FormData();
      formulario.append('curriculum', archivo);
      let r: Response;
      try {
        r = await fetch('/api/users/me/curriculum', { method: 'POST', credentials: 'include', headers: token ? { Authorization: `Bearer ${token}` } : undefined, body: formulario });
      } catch {
        throw new Error('Sin conexión. Revisá tu internet y probá de nuevo.');
      }
      const d = await r.json().catch(() => ({}));
      if (!r.ok || d?.success === false) throw new Error(d?.message || 'No pudimos subir el currículum. Probá de nuevo.');
      alCambiar({ ...propia, curriculum: { subidoEl: d.data.subidoEl } });
      toast.success('Currículum subido');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubiendo(false);
    }
  };

  const quitar = async () => {
    if (quitando) return;
    setQuitando(true);
    setError(null);
    try {
      await pedirAlServidor('/api/users/me/curriculum', { metodo: 'DELETE', token });
      alCambiar({ ...propia, curriculum: null });
      setConfirmarQuitar(false);
      toast.success('Currículum quitado');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setQuitando(false);
    }
  };

  return (
    <div className="space-y-2 border-t border-slate-200 pt-4 dark:border-slate-700" data-testid="curriculum-propio">
      <p className="flex items-center gap-1.5 text-sm font-semibold text-slate-900 dark:text-white">
        <FileText className="h-4 w-4" aria-hidden="true" /> Currículum
      </p>
      {propia.curriculum ? (
        <p className="text-sm text-slate-600 dark:text-slate-400" data-testid="curriculum-subido">Subido el {fecha(propia.curriculum.subidoEl)}.</p>
      ) : (
        <p className="text-sm text-slate-600 dark:text-slate-400">Subí tu currículum en PDF (hasta {CV_MEGAS_MAXIMOS} MB) y quien mire tu perfil lo va a poder descargar.</p>
      )}
      <p id={idAviso} className="text-xs text-slate-500 dark:text-slate-400">{AVISO_DEL_CURRICULUM}</p>
      <input ref={entrada} type="file" accept="application/pdf" className="sr-only" aria-describedby={idAviso} onChange={subir} data-testid="elegir-curriculum" tabIndex={-1} />
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => entrada.current?.click()}
          disabled={subiendo}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-700"
        >
          {subiendo ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Upload className="h-4 w-4" aria-hidden="true" />}
          {propia.curriculum ? 'Cambiar el PDF' : 'Subir mi currículum'}
        </button>
        {propia.curriculum && <DescargarCurriculum userId={userId} nombre={nombre} token={token} conSesion />}
        {propia.curriculum && !confirmarQuitar && (
          <button type="button" onClick={() => setConfirmarQuitar(true)} className="inline-flex items-center gap-1 rounded-lg px-3 py-2 text-sm font-medium text-red-700 hover:bg-red-50 dark:text-red-300 dark:hover:bg-red-900/20">
            <Trash2 className="h-4 w-4" aria-hidden="true" /> Quitar
          </button>
        )}
      </div>
      <Transicion mostrar={confirmarQuitar && !!propia.curriculum}>
        {confirmarQuitar && propia.curriculum && (
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800 dark:border-red-800 dark:bg-red-950 dark:text-red-200">
            <span>El PDF se borra de DOAPP y deja de poder descargarse.</span>
            <button type="button" onClick={quitar} disabled={quitando} className="rounded-lg bg-red-600 px-3 py-1.5 font-semibold text-white hover:bg-red-700 disabled:opacity-60" data-testid="confirmar-quitar-curriculum">
              {quitando ? 'Quitando…' : 'Sí, quitar'}
            </button>
            <button type="button" onClick={() => setConfirmarQuitar(false)} className="rounded-lg px-3 py-1.5 font-medium hover:underline">Dejarlo</button>
          </div>
        )}
      </Transicion>
      <Transicion mostrar={!!error}>{error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}</Transicion>
    </div>
  );
}

function EditorDePuestos({ propia, token, alGuardar, alCancelar }: { propia: ExperienciaPropia; token?: string | null; alGuardar: (nueva: ExperienciaPropia) => void; alCancelar: () => void }) {
  const toast = useToast();
  const [puestos, setPuestos] = useState<PuestoDeExperiencia[]>(() => (propia.experiencia.length > 0 ? propia.experiencia.map((p) => ({ ...p, hasta: p.hasta ?? '' })) : [puestoNuevo(0)]));
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const hoy = mesDeHoy();

  const cambiar = (i: number, cambio: Partial<PuestoDeExperiencia>) => setPuestos((lista) => lista.map((p, j) => (j === i ? { ...p, ...cambio } : p)));

  const guardar = async (e: FormEvent) => {
    e.preventDefault();
    if (guardando) return;
    // Los renglones que quedaron completamente vacíos no cuentan (se agregaron y no se usaron).
    const usados = puestos.filter((p) => p.puesto.trim() || p.lugar.trim() || p.desde || p.descripcion.trim());
    const { errores } = sanearExperiencia(usados, hoy);
    if (errores.length > 0) {
      setError(errores.join(' '));
      return;
    }
    setGuardando(true);
    setError(null);
    try {
      const d = await pedirAlServidor<{ data: ExperienciaPropia }>('/api/users/me/experiencia', { metodo: 'PUT', cuerpo: { experiencia: usados }, token });
      alGuardar(d.data);
      toast.success('Experiencia guardada');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setGuardando(false);
    }
  };

  const campo = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/30 dark:border-slate-600 dark:bg-slate-700 dark:text-white';
  const etiqueta = 'mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300';

  return (
    <form onSubmit={guardar} onKeyDown={sinEnviarConEnter} className="space-y-4" data-testid="editor-de-experiencia" noValidate>
      {puestos.map((p, i) => (
        <fieldset key={p.id} className="space-y-3 rounded-lg border border-slate-200 p-3 dark:border-slate-700" data-testid="puesto-en-edicion">
          <legend className="px-1 text-xs font-semibold text-slate-500 dark:text-slate-400">Puesto {i + 1}</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className={etiqueta}>Qué hacías</span>
              <input className={campo} value={p.puesto} maxLength={LARGOS_MAXIMOS.puesto} placeholder="Desarrollador backend" onChange={(e) => cambiar(i, { puesto: e.target.value })} />
            </label>
            <label className="block">
              <span className={etiqueta}>Dónde (opcional)</span>
              <input className={campo} value={p.lugar} maxLength={LARGOS_MAXIMOS.lugar} placeholder="Empresa, estudio o por cuenta propia" onChange={(e) => cambiar(i, { lugar: e.target.value })} />
            </label>
            <label className="block">
              <span className={etiqueta}>Desde</span>
              <input type="month" className={campo} value={p.desde} max={hoy} onChange={(e) => cambiar(i, { desde: e.target.value })} />
            </label>
            <label className="block">
              <span className={etiqueta}>Hasta</span>
              <input type="month" className={`${campo} disabled:opacity-50`} value={p.actual ? '' : p.hasta ?? ''} max={hoy} disabled={p.actual} onChange={(e) => cambiar(i, { hasta: e.target.value })} />
            </label>
          </div>
          <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
            <input type="checkbox" checked={p.actual} onChange={(e) => cambiar(i, { actual: e.target.checked, ...(e.target.checked ? { hasta: '' } : {}) })} />
            Trabajo acá actualmente
          </label>
          <label className="block">
            <span className={etiqueta}>Qué lograste o con qué trabajabas (opcional)</span>
            <textarea className={campo} rows={3} value={p.descripcion} maxLength={LARGOS_MAXIMOS.descripcion} placeholder="Tecnologías, tareas, proyectos" onChange={(e) => cambiar(i, { descripcion: e.target.value })} />
          </label>
          <div className="flex justify-end">
            <button type="button" onClick={() => setPuestos((lista) => lista.filter((_, j) => j !== i))} className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-red-700 hover:bg-red-50 dark:text-red-300 dark:hover:bg-red-900/20">
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" /> Sacar este puesto
            </button>
          </div>
        </fieldset>
      ))}
      {puestos.length < MAXIMO_DE_PUESTOS && (
        <button type="button" onClick={() => setPuestos((lista) => [...lista, puestoNuevo(lista.length)])} className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-700">
          <Plus className="h-4 w-4" aria-hidden="true" /> Agregar un puesto
        </button>
      )}
      <Transicion mostrar={!!error}>{error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-800 dark:bg-red-950 dark:text-red-200">{error}</p>}</Transicion>
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={guardando} className="inline-flex items-center gap-2 rounded-lg bg-sky-600 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-700 disabled:opacity-60" data-testid="guardar-experiencia">
          {guardando && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
          Guardar experiencia
        </button>
        <button type="button" onClick={alCancelar} className="rounded-lg px-4 py-2 text-sm font-medium text-slate-600 hover:underline dark:text-slate-300">Volver sin cambios</button>
      </div>
    </form>
  );
}

export default function ExperienciaDelPerfil(props: {
  userId: string;
  nombre: string;
  token?: string | null;
  conSesion: boolean;
  /** Perfil propio: lo que cargó (aunque esté oculto). */
  propia?: ExperienciaPropia | null;
  alCambiarPropia?: (nueva: ExperienciaPropia) => void;
  /** Perfil ajeno: lo que manda el perfil público (solo si la persona lo muestra). */
  experiencia?: PuestoDeExperiencia[];
  tieneCurriculum?: boolean;
}) {
  const { userId, nombre, token, conSesion, propia, alCambiarPropia } = props;
  const [editando, setEditando] = useState(false);
  const esPropio = !!propia && !!alCambiarPropia;

  // Ajeno: la sección existe solo si la persona la muestra y tiene algo para mostrar.
  if (!esPropio) {
    const puestos = props.experiencia ?? [];
    if (puestos.length === 0 && !props.tieneCurriculum) return null;
    return (
      <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-700 dark:bg-slate-800" data-testid="experiencia-del-perfil" aria-label="Experiencia">
        <h2 className="mb-4 flex items-center gap-2 text-xl font-bold text-slate-900 dark:text-white">
          <Briefcase className="h-5 w-5" aria-hidden="true" /> Experiencia
        </h2>
        {puestos.length > 0 && <ListaDePuestos puestos={puestos} />}
        {props.tieneCurriculum && (
          <div className={puestos.length > 0 ? 'mt-5 border-t border-slate-200 pt-4 dark:border-slate-700' : ''}>
            <DescargarCurriculum userId={userId} nombre={nombre} token={token} conSesion={conSesion} />
          </div>
        )}
      </section>
    );
  }

  // Propio: solo con la sección encendida desde el engranaje.
  if (!propia?.mostrar) return null;
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-700 dark:bg-slate-800" data-testid="experiencia-del-perfil" aria-label="Experiencia">
      <div className="mb-4 flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-xl font-bold text-slate-900 dark:text-white">
          <Briefcase className="h-5 w-5" aria-hidden="true" /> Experiencia
        </h2>
        <button
          type="button"
          onClick={() => setEditando(true)}
          aria-haspopup="dialog"
          className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-sm font-medium text-sky-700 hover:bg-sky-50 dark:text-sky-300 dark:hover:bg-sky-900/30"
          data-testid="editar-experiencia"
        >
          <Pencil className="h-4 w-4" aria-hidden="true" /> {propia.experiencia.length > 0 || propia.curriculum ? 'Editar' : 'Agregar'}
        </button>
      </div>
      {propia.experiencia.length > 0 ? (
        <ListaDePuestos puestos={propia.experiencia} />
      ) : (
        <p className="text-sm text-slate-600 dark:text-slate-400">Contá dónde trabajaste y qué hacías: quien busca a alguien para un proyecto lo mira antes de escribirte.</p>
      )}
      {/* En la tarjeta solo se descarga; subir, cambiar o quitar el PDF se hace en la ventana. Con la ventana abierta no se repite el botón (habría dos iguales). */}
      {propia.curriculum && !editando && (
        <div className="mt-5 space-y-2 border-t border-slate-200 pt-4 dark:border-slate-700" data-testid="curriculum-en-la-tarjeta">
          <p className="text-sm text-slate-600 dark:text-slate-400">Currículum subido el {fecha(propia.curriculum.subidoEl)}.</p>
          <DescargarCurriculum userId={userId} nombre={nombre} token={token} conSesion />
        </div>
      )}
      {/* Editar la experiencia, agregar un puesto y subir el currículum van en una ventana (pedido del dueño, 2026-12-11). */}
      <Modal open={editando} onClose={() => setEditando(false)} title="Experiencia y currículum" icon={<Briefcase className="h-5 w-5 text-slate-500 dark:text-slate-300" aria-hidden="true" />} adaptable size="lg">
        <div className="space-y-6" data-testid="ventana-de-experiencia">
          <EditorDePuestos
            propia={propia}
            token={token}
            alGuardar={(nueva) => {
              alCambiarPropia!(nueva);
              setEditando(false);
            }}
            alCancelar={() => setEditando(false)}
          />
          <CurriculumPropio propia={propia} userId={userId} nombre={nombre} token={token} alCambiar={alCambiarPropia!} />
        </div>
      </Modal>
    </section>
  );
}
