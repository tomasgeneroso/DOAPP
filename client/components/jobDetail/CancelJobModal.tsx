import { useTranslation } from "react-i18next";
import { XCircle, Clock, Loader2, Wallet } from "lucide-react";
import Modal from "../ui/Modal";
import { avisoDeCancelacion } from "../../../shared/jobs/avisoDeCancelacion";
import { PAGO_TRABAJADOR_RETENCION_DIAS } from "../../../shared/constants/policies";

/** Spec 009: la plata de una cancelación vuelve siempre al saldo. */
export type SalidaDeLaPlata = "saldo";

interface CancelJobModalProps {
  open: boolean;
  timeRemaining: string | null;
  /** Menos de 24 h para el inicio: si hay trabajador, la mitad va para él. */
  tardia?: boolean;
  /** Si ya hay un trabajador seleccionado. Cambia qué pasa con la comisión. */
  hayTrabajador?: boolean;
  /** Cuántos elegidos y cuántos lugares: el aviso de la tardía dice «a él» o «entre ellos» (QA-006-03). */
  trabajadores?: number;
  lugares?: number;
  reason: string;
  onReasonChange: (value: string) => void;
  publicationAmount?: number;
  loading: boolean;
  onConfirm: (salida: SalidaDeLaPlata) => void;
  onClose: () => void;
}

/** Confirmation modal for cancelling a job listing. Extracted from JobDetail. */
export default function CancelJobModal({
  open,
  timeRemaining,
  tardia = false,
  hayTrabajador = false,
  trabajadores = hayTrabajador ? 1 : 0,
  lugares = 1,
  reason,
  onReasonChange,
  publicationAmount,
  loading,
  onConfirm,
  onClose,
}: CancelJobModalProps) {
  const { t } = useTranslation();

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!loading) onClose();
      }}
      cerrarAlTocarElFondo={!loading}
      tone="danger"
      icon={
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-red-500/20">
          <XCircle className="h-5 w-5 text-red-500" aria-hidden="true" />
        </div>
      }
      title={t("jobs.cancelListing", "Cancel Listing")}
      footer={
        <div className="flex gap-3">
          <button
            onClick={onClose}
            disabled={loading}
            className="flex-1 rounded-xl border border-slate-600 bg-slate-700 px-4 py-3 font-semibold text-white transition-colors hover:bg-slate-600 disabled:opacity-50"
          >
            {t("jobs.keepPublished", "No, keep published")}
          </button>
          <button
            onClick={() => onConfirm("saldo")}
            disabled={loading}
            className="flex-1 rounded-xl bg-gradient-to-r from-red-500 to-red-600 px-4 py-3 font-semibold text-white shadow-lg transition-all hover:from-red-600 hover:to-red-700 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {loading ? <Loader2 className="mx-auto h-5 w-5 animate-spin" /> : t("common.yesCancel", "Yes, cancel")}
          </button>
        </div>
      }
    >
        <div className="space-y-4">
          <p className="text-slate-300">
            {t("jobs.confirmCancelListing", "Are you sure you want to cancel this listing?")}
          </p>

          {/*
            Qué pasa con la plata. Es lo único que el cliente quiere saber antes
            de confirmar, y antes esta caja solo aparecía cuando faltaba mucho:
            justo en la cancelación tardía, la que tiene consecuencia, no decía
            nada.
          */}
          {!hayTrabajador ? (
            <div className="rounded-xl border border-emerald-600/50 bg-emerald-900/20 p-3">
              <p className="text-sm text-emerald-200">
                {t(
                  "jobs.cancelNoWorker",
                  "Todavía no hay un trabajador seleccionado, así que el precio y la comisión vuelven a tu saldo. Con ese saldo podés volver a publicar sin pagar de nuevo. Si en cambio lo retirás, se descuenta la mitad de la comisión por la revisión ya hecha.",
                )}
              </p>
            </div>
          ) : tardia ? (
            <div className="rounded-xl border border-amber-600/50 bg-amber-900/20 p-3">
              <p className="text-sm text-amber-300">
                <Clock className="inline h-4 w-4 mr-1" />
                {avisoDeCancelacion({ elegidos: trabajadores, lugares, horasHastaInicio: 0, hayPlataRetenida: true })}
              </p>
            </div>
          ) : timeRemaining ? (
            <div className="rounded-xl border border-amber-600/50 bg-amber-900/20 p-3">
              <p className="text-sm text-amber-300">
                <Clock className="inline h-4 w-4 mr-1" />
                {t("jobs.remember24hCancel")}
                <br />
                <span className="text-xs text-amber-400 mt-1 block">
                  {t("jobs.actions.timeToCancel")}{" "}
                  <strong>{timeRemaining}</strong>
                </span>
              </p>
            </div>
          ) : null}

          {/*
            Adónde va la plata (spec 009): siempre al saldo del cliente. Ya no se elige «devolver al medio de pago».
          */}
          <div className="rounded-xl border border-slate-600 bg-slate-800 p-3" data-testid="cancelacion-al-saldo">
            <p className="flex items-center gap-1.5 text-sm font-semibold text-white">
              <Wallet className="h-4 w-4" aria-hidden="true" />
              {t("jobs.refundToBalanceTitle", "Lo que te corresponde vuelve a tu saldo")}
            </p>
            <p className="mt-1 text-xs text-slate-300">
              {t(
                "jobs.refundToBalanceHelp",
                "Queda en tu saldo de DOAPP y lo podés usar o retirar cuando pasan los {{dias}} días de reclamo desde la fecha de fin del trabajo (o cuando Mercado Pago libera el pago, si es después); al cancelar te decimos el día. Usarlo para volver a publicar no cuesta nada. El costo de procesamiento del pago no se devuelve: la pasarela ya lo cobró.",
                { dias: PAGO_TRABAJADOR_RETENCION_DIAS },
              )}
            </p>
          </div>

          {/* Reason textarea */}
          <div>
            <label className="block text-sm font-medium text-slate-300 mb-2">
              {t("jobs.cancellationReasonOptional", "Cancellation reason (optional)")}
            </label>
            <textarea
              value={reason}
              onChange={(e) => onReasonChange(e.target.value)}
              placeholder={t(
                "jobs.cancellationReasonPlaceholder",
                "E.g.: I no longer need the service, found another solution...",
              )}
              rows={3}
              maxLength={500}
              className="w-full rounded-xl border border-slate-600 bg-slate-800 px-4 py-3 text-white placeholder:text-slate-500 focus:border-red-500 focus:outline-none focus:ring-1 focus:ring-red-500 resize-none"
            />
            <p className="mt-1 text-xs text-slate-500 text-right">{reason.length}/500</p>
          </div>

          {publicationAmount && hayTrabajador && (
            <div className="rounded-xl border border-red-600 bg-red-900/30 p-4">
              <p className="text-sm font-bold text-red-300 mb-2">
                {t("common.importantWarning", "Important warning")}:
              </p>
              <p className="text-sm text-red-200">
                {t("jobs.cancelWarningCommission", "By cancelling the listing")}{" "}
                <span className="font-bold">
                  {t("jobs.willLoseCommission", "the publication commission already paid stays applied to the job")}
                </span>{" "}
                (${publicationAmount?.toLocaleString("es-AR")} ARS).{" "}
                {t("common.cannotBeUndone", "This action cannot be undone.")}
              </p>
            </div>
          )}
        </div>
    </Modal>
  );
}
