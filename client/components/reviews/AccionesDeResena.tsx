import { useState, type FormEvent } from 'react';
import { Flag, MessageSquare } from 'lucide-react';
import Transicion from '../ui/Transicion';
import { sinEnviarConEnter } from "../../utils/senalarCampo";

/** Debajo de cada reseña del perfil: la persona reseñada puede responder, y quien no la escribió puede denunciarla. */
export default function AccionesDeResena({
  resena, soyLaPersonaResenada, miId, token, onRespondida,
}: {
  resena: { id: string; reviewerId?: string; reviewer?: { id?: string } | null; response?: string | null };
  soyLaPersonaResenada: boolean;
  miId?: string;
  token: string | null;
  onRespondida: (respuesta: string) => void;
}) {
  const [abierto, setAbierto] = useState<'responder' | 'denunciar' | null>(null);
  const [texto, setTexto] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null);
  const laEscribiYo = !!miId && String(resena.reviewer?.id ?? resena.reviewerId) === String(miId);
  if (!miId || laEscribiYo) return null;

  const abrir = (cual: 'responder' | 'denunciar') => {
    setAbierto(abierto === cual ? null : cual);
    setTexto(cual === 'responder' ? resena.response || '' : '');
    setAviso(null);
  };
  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    if (ocupado) return;
    setOcupado(true);
    setAviso(null);
    const responde = abierto === 'responder';
    try {
      const res = await fetch(`/api/reviews/${resena.id}/${responde ? 'respond' : 'flag'}`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify(responde ? { response: texto.trim() } : { reason: texto.trim() }),
      });
      const datos = await res.json().catch(() => ({}));
      if (!res.ok || !datos.success) throw new Error(datos.message || 'No se pudo enviar. Probá de nuevo.');
      setAbierto(null);
      if (responde) onRespondida(datos.data.response);
      setAviso({ ok: true, texto: responde ? 'Tu respuesta quedó publicada.' : datos.message });
    } catch (err) {
      setAviso({ ok: false, texto: (err as Error).message });
    } finally {
      setOcupado(false);
    }
  };
  const minimo = abierto === 'denunciar' ? 10 : 1;

  return (
    <div className="mt-3">
      <div className="flex flex-wrap gap-3 text-sm">
        {soyLaPersonaResenada && (
          <button type="button" data-testid="responder-resena" aria-expanded={abierto === 'responder'} onClick={() => abrir('responder')} className="inline-flex items-center gap-1.5 font-medium text-sky-700 hover:underline dark:text-sky-300">
            <MessageSquare className="h-4 w-4" aria-hidden="true" /> {resena.response ? 'Cambiar mi respuesta' : 'Responder'}
          </button>
        )}
        <button type="button" data-testid="denunciar-resena" aria-expanded={abierto === 'denunciar'} onClick={() => abrir('denunciar')} className="inline-flex items-center gap-1.5 text-slate-500 hover:text-red-700 hover:underline dark:text-slate-400 dark:hover:text-red-300">
          <Flag className="h-4 w-4" aria-hidden="true" /> Denunciar
        </button>
      </div>
      <Transicion mostrar={!!abierto}>
        {abierto && (
          <form onKeyDown={sinEnviarConEnter} onSubmit={enviar} className="mt-2 space-y-2">
            <label className="block">
              <span className="mb-1 block text-sm text-slate-600 dark:text-slate-300">{abierto === 'responder' ? 'Tu respuesta se ve en tu perfil, debajo de la reseña.' : 'Contá qué está mal. Lo lee el equipo de DOAPP.'}</span>
              <textarea value={texto} onChange={(e) => setTexto(e.target.value)} rows={3} maxLength={500} className="w-full rounded-lg border border-slate-300 bg-white p-2.5 text-sm text-slate-900 dark:border-slate-600 dark:bg-slate-800 dark:text-white" />
            </label>
            <button type="submit" data-testid="enviar-sobre-la-resena" disabled={ocupado || texto.trim().length < minimo} className="rounded-lg bg-sky-600 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-700 disabled:opacity-50">
              {ocupado ? 'Enviando…' : abierto === 'responder' ? 'Publicar respuesta' : 'Enviar denuncia'}
            </button>
          </form>
        )}
      </Transicion>
      <Transicion mostrar={!!aviso}>
        {aviso && <p role={aviso.ok ? 'status' : 'alert'} className={`mt-2 text-sm font-medium ${aviso.ok ? 'text-emerald-700 dark:text-emerald-300' : 'text-red-700 dark:text-red-300'}`}>{aviso.texto}</p>}
      </Transicion>
    </div>
  );
}
