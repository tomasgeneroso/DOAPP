import { useCallback, useEffect, useState } from 'react';
import { Loader2, RefreshCw } from 'lucide-react';
import { pedirAlServidor } from './pedirAlServidor';
import { useCambiosDeAdministracion } from '../../hooks/useSocket';
import { MINIMO_PARA_OPINAR, SEGUNDOS_PARA_CONTAR_UN_REBOTE, type Lectura, type Rendimiento } from '../../../shared/promocion/rendimiento';

/**
 * Cómo les va a las promociones de perfil (pedido del dueño, 2026-12-02: «para ver si funciona o no esto y cómo podríamos mejorarlo»). Total del período, por día y por persona, y qué
 * dicen los números sobre el producto. Qué mide cada número: `shared/promocion/rendimiento.ts`. Sin datos suficientes cada número dice qué falta, nunca un cero inventado.
 */
interface Fila { clave: string; etiqueta: string; dias: number; pagado: number; rendimiento: Rendimiento }
interface Panel {
  desde: string;
  hasta: string;
  totales: Rendimiento & { pagado: number; promociones: number };
  porDia: Fila[];
  porPersona: Fila[];
  lectura: Lectura[];
  cobertura: { promociones: number; conVisitasMedidas: number };
}

const pct = (n: number | null) => (n === null ? '—' : `${String(n).replace('.', ',')}%`);
const pesos = (n: number | null) => (n === null ? '—' : `$${Math.round(n).toLocaleString('es-AR')}`);
const seg = (n: number | null) => (n === null ? '—' : `${n} s`);
const fechaCorta = (iso: string) => {
  const [a, m, d] = iso.split('-');
  return a && m && d ? `${d}/${m}/${a}` : iso;
};

const COLOR_DE_LA_LECTURA: Record<Lectura['tono'], string> = {
  bien: 'border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-900/20 dark:text-emerald-100',
  atencion: 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-900/20 dark:text-amber-100',
  neutro: 'border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300',
};

function Dato({ titulo, valor, detalle, testid }: { titulo: string; valor: string; detalle?: string; testid: string }) {
  return (
    <div className="rounded-lg bg-white p-3 shadow dark:bg-slate-800" data-testid={testid}>
      <p className="text-xs text-slate-500 dark:text-slate-400">{titulo}</p>
      <p className="text-xl font-semibold text-slate-900 dark:text-white">{valor}</p>
      {detalle && <p className="text-xs text-slate-500 dark:text-slate-400">{detalle}</p>}
    </div>
  );
}

function Tabla({ titulo, primera, filas, testid }: { titulo: string; primera: string; filas: Fila[]; testid: string }) {
  return (
    <div className="overflow-hidden rounded-lg bg-white shadow dark:bg-slate-800" data-testid={testid}>
      <h3 className="border-b border-slate-200 px-4 py-3 text-sm font-semibold text-slate-900 dark:border-slate-700 dark:text-white">{titulo}</h3>
      {filas.length === 0 ? (
        <p className="p-4 text-sm text-slate-500 dark:text-slate-400">Todavía no hay días de promoción en este período.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[34rem] text-left text-sm">
            <caption className="sr-only">{titulo}</caption>
            <thead className="text-xs text-slate-500 dark:text-slate-400">
              <tr>
                <th scope="col" className="px-4 py-2 font-medium">{primera}</th>
                <th scope="col" className="px-2 py-2 text-right font-medium">Días</th>
                <th scope="col" className="px-2 py-2 text-right font-medium">Vistas</th>
                <th scope="col" className="px-2 py-2 text-right font-medium">Clics</th>
                <th scope="col" className="px-2 py-2 text-right font-medium">CTR</th>
                <th scope="col" className="px-2 py-2 text-right font-medium">Visitas</th>
                <th scope="col" className="px-2 py-2 text-right font-medium">Rebote</th>
                <th scope="col" className="px-4 py-2 text-right font-medium">Mensajes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
              {filas.map((f) => (
                <tr key={f.clave} data-testid="fila-de-rendimiento">
                  <th scope="row" className="px-4 py-2 font-medium text-slate-900 dark:text-white">{f.etiqueta}</th>
                  <td className="px-2 py-2 text-right text-slate-600 dark:text-slate-300">{f.dias}</td>
                  <td className="px-2 py-2 text-right text-slate-600 dark:text-slate-300">{f.rendimiento.vistas}</td>
                  <td className="px-2 py-2 text-right text-slate-600 dark:text-slate-300">{f.rendimiento.clics}</td>
                  <td className="px-2 py-2 text-right text-slate-600 dark:text-slate-300">{pct(f.rendimiento.ctr)}</td>
                  <td className="px-2 py-2 text-right text-slate-600 dark:text-slate-300">{f.rendimiento.visitas}</td>
                  <td className="px-2 py-2 text-right text-slate-600 dark:text-slate-300">{pct(f.rendimiento.tasaDeRebote)}</td>
                  <td className="px-4 py-2 text-right text-slate-600 dark:text-slate-300">{f.rendimiento.contactos}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export default function RendimientoDePromociones({ token }: { token?: string | null }) {
  const [dias, setDias] = useState(30);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [error, setError] = useState<string | null>(null);

  const cargar = useCallback(async () => {
    try {
      const d = await pedirAlServidor(`/api/admin/advertisements/perfiles/rendimiento?dias=${dias}`, { token });
      setPanel(d.data as Panel);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [dias, token]);

  useEffect(() => {
    void cargar();
  }, [cargar]);
  // Las vistas y los clics no avisan solos (son de mucha gente a la vez): se recarga cuando cambia algo de la publicidad y con «Actualizar».
  useCambiosDeAdministracion(['publicidad'], () => void cargar());

  const t = panel?.totales;
  return (
    <section className="space-y-4" aria-label="Rendimiento de las promociones de perfil" data-testid="rendimiento-de-promociones">
      <div className="flex flex-wrap items-center gap-3">
        <p className="flex-1 text-sm text-slate-600 dark:text-slate-400">
          Cómo les va a los perfiles que pagaron días de promoción: cuánto se muestran, cuánto se tocan y qué pasa después. Todo se mide sin saber quién es cada persona; cuentan los días ya pagos y empezados.
        </p>
        <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
          Período
          <select value={dias} onChange={(e) => setDias(Number(e.target.value))} className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm dark:border-slate-600 dark:bg-slate-700 dark:text-white" data-testid="periodo-de-rendimiento">
            <option value={7}>Últimos 7 días</option>
            <option value={30}>Últimos 30 días</option>
            <option value={90}>Últimos 90 días</option>
          </select>
        </label>
        <button type="button" onClick={() => void cargar()} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-700">
          <RefreshCw className="h-4 w-4" aria-hidden="true" /> Actualizar
        </button>
      </div>

      {error && <div role="alert" className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-700 dark:border-red-700 dark:bg-red-900/20 dark:text-red-300">{error}</div>}
      {!panel && !error && <Loader2 className="mx-auto my-10 h-6 w-6 animate-spin text-sky-500" aria-label="Cargando" />}

      {panel && t && (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            <Dato testid="total-dias" titulo="Días de promoción" valor={String(t.promociones)} detalle={`del ${fechaCorta(panel.desde)} al ${fechaCorta(panel.hasta)}`} />
            <Dato testid="total-cobrado" titulo="Cobrado por las promociones" valor={pesos(t.pagado)} detalle="con IVA" />
            <Dato testid="total-vistas" titulo="Veces que se mostraron" valor={String(t.vistas)} detalle={t.pocosDatos ? `pocos datos (menos de ${MINIMO_PARA_OPINAR})` : undefined} />
            <Dato testid="total-clics" titulo="Veces que se tocaron" valor={String(t.clics)} detalle={t.ctr !== null ? `${pct(t.ctr)} de las vistas` : t.falta.ctr} />
            <Dato testid="total-visitas" titulo="Visitas medidas" valor={String(t.visitas)} detalle={`tiempo medio ${seg(t.segundosPromedio)}`} />
            <Dato testid="total-rebote" titulo={`Se fueron en menos de ${SEGUNDOS_PARA_CONTAR_UN_REBOTE} s`} valor={pct(t.tasaDeRebote)} detalle={t.tasaDeRebote === null ? t.falta.tasaDeRebote : `${t.rebotes} de ${t.visitas} visitas`} />
            <Dato testid="total-mensajes" titulo="Mensajes a la persona" valor={String(t.contactos)} detalle={t.tasaDeContacto !== null ? `${pct(t.tasaDeContacto)} de las visitas` : t.falta.tasaDeContacto} />
            <Dato testid="total-costo-por-clic" titulo="Costo por clic" valor={pesos(t.costoPorClic)} detalle={t.costoPorClic === null ? t.falta.costoPorClic : 'con IVA'} />
            <Dato testid="total-costo-por-mensaje" titulo="Costo por mensaje" valor={pesos(t.costoPorContacto)} detalle={t.costoPorContacto === null ? t.falta.costoPorContacto : 'con IVA'} />
          </div>

          {panel.lectura.length > 0 && (
            <div data-testid="lectura-para-el-equipo">
              <h3 className="mb-2 text-sm font-semibold text-slate-900 dark:text-white">Qué dicen los números y qué se puede probar</h3>
              <ul className="space-y-2">
                {panel.lectura.map((l, i) => (
                  <li key={i} className={`rounded-lg border px-3 py-2 text-sm ${COLOR_DE_LA_LECTURA[l.tono]}`}>{l.texto}</li>
                ))}
              </ul>
            </div>
          )}

          {panel.cobertura.promociones > panel.cobertura.conVisitasMedidas && (
            <p className="text-xs text-slate-500 dark:text-slate-400" data-testid="cobertura-de-la-medicion">
              {panel.cobertura.conVisitasMedidas} de {panel.cobertura.promociones} días tienen visitas medidas: los anteriores a la medición solo traen vistas y clics, y por eso el rebote y los mensajes se calculan con menos días.
            </p>
          )}

          <Tabla testid="rendimiento-por-dia" titulo="Por día" primera="Día" filas={panel.porDia} />
          <Tabla testid="rendimiento-por-persona" titulo="Por persona (las 30 con más vistas)" primera="Perfil" filas={panel.porPersona} />
        </>
      )}
    </section>
  );
}
