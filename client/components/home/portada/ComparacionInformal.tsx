import { useTranslation } from 'react-i18next';
import { Check } from 'lucide-react';

/**
 * Por qué usar DOAPP y no arreglar todo por WhatsApp o de palabra. Cada fila de la columna DOAPP es algo que el producto hace hoy (contrato con
 * precio y tareas, pago guardado hasta confirmar, estados del contrato, reclamo y disputa, calificaciones): no se suman promesas.
 * Sin desacreditar a nadie: la comparación es entre dos formas de arreglar, no entre personas.
 */
export default function ComparacionInformal() {
  const { t } = useTranslation();
  const filas = [
    [t('portada.comparacion.f1a', 'Mensajes en varios chats'), t('portada.comparacion.f1b', 'La publicación, el contrato y el chat en un lugar')],
    [t('portada.comparacion.f2a', 'Lo que se dijo de palabra'), t('portada.comparacion.f2b', 'Precio, fecha y tareas por escrito')],
    [t('portada.comparacion.f3a', 'El precio se discute al final'), t('portada.comparacion.f3b', 'El precio se acuerda antes de empezar')],
    [t('portada.comparacion.f4a', 'Se paga en mano y sin respaldo'), t('portada.comparacion.f4b', 'El pago queda guardado hasta confirmar')],
    [t('portada.comparacion.f5a', 'Si hay un problema, cada uno por su lado'), t('portada.comparacion.f5b', 'Reclamo con plazo y, si hace falta, el equipo de DOAPP')],
    [t('portada.comparacion.f6a', 'Un contacto que te pasaron'), t('portada.comparacion.f6b', 'Calificaciones de trabajos hechos')],
  ];

  return (
    <section aria-labelledby="titulo-comparacion" className="px-4 py-14 sm:py-20">
      <div className="mx-auto max-w-4xl">
        <h2 id="titulo-comparacion" className="text-center text-2xl font-extrabold text-white sm:text-4xl">
          {t('portada.comparacion.titulo', '¿Por qué no arreglarlo por WhatsApp?')}
        </h2>
        <p className="mx-auto mt-3 max-w-2xl text-center text-base text-slate-300">
          {t('portada.comparacion.bajada', 'Podés. La diferencia está en lo que pasa cuando algo no sale como se habló.')}
        </p>

        <div className="mt-8 overflow-hidden rounded-2xl border border-white/10">
          <table className="w-full table-fixed text-left text-sm">
            <caption className="sr-only">{t('portada.comparacion.caption', 'Arreglar de palabra comparado con arreglar en DOAPP')}</caption>
            <thead className="bg-marca-superficie">
              <tr>
                <th scope="col" className="px-3 py-3 font-semibold text-slate-300 sm:px-5">{t('portada.comparacion.informal', 'De palabra')}</th>
                <th scope="col" className="px-3 py-3 font-semibold text-marca-cielo sm:px-5">{t('portada.comparacion.doapp', 'En DOAPP')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/10">
              {filas.map(([informal, doapp]) => (
                <tr key={doapp}>
                  <td className="px-3 py-3 align-top text-slate-400 sm:px-5">{informal}</td>
                  <td className="px-3 py-3 align-top text-white sm:px-5">
                    <span className="flex gap-2">
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-marca-cielo" aria-hidden="true" />
                      <span>{doapp}</span>
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
