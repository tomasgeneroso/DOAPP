import { useState } from "react";
import { useTranslation } from "react-i18next";
import { XCircle, Clock, Loader2, Wallet, Undo2 } from "lucide-react";
import Modal from "../ui/Modal";
import { avisoDeCancelacion } from "../../../shared/jobs/avisoDeCancelacion";

export type SalidaDeLaPlata = "saldo" | "devolucion";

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
  /** Recibe por dónde eligió el cliente que vuelva su plata. */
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
  /**
   * Por dónde vuelve la plata. Arranca en "saldo" porque es lo que no cuesta
   * nada y lo que sirve para republicar, que es lo que la mayoría hace después
   * de cancelar. Quien quiere la plata de vuelta lo dice explícitamente.
   */
  const [salida, setSalida] = useState<SalidaDeLaPlata>("saldo");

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
            onClick={() => onConfirm(salida)}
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
                  "Todavía no hay un trabajador seleccionado, así que el precio y la comisión quedan a tu favor. Si Mercado Pago ya liberó el pago original (unos 10 días después de pagar) pasan a tu saldo en el momento; si todavía no, quedan «a favor pendientes» y pasan a tu saldo cuando se libere. Con ese saldo podés volver a publicar sin pagar de nuevo. Si en cambio lo retirás a tu banco, se descuenta la mitad de la comisión por la revisión ya hecha. El costo de procesamiento del pago no se devuelve: la pasarela ya lo cobró.",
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
            Por dónde vuelve la plata. Las dos opciones son legítimas y cuestan
            distinto, así que se muestran las dos con su consecuencia escrita en
            vez de decidir por el cliente: dejarla adentro no cuesta nada;
            sacarla paga la revisión que ya se hizo, igual que un retiro.
          */}
          <fieldset>
            <legend className="block text-sm font-medium text-slate-300 mb-2">
              {t("jobs.refundRouteTitle", "¿Qué hacemos con tu dinero?")}
            </legend>
            <div className="grid gap-2">
              <label
                className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition-colors ${
                  salida === "saldo"
                    ? "border-emerald-500 bg-emerald-900/30"
                    : "border-slate-600 bg-slate-800 hover:bg-slate-700"
                }`}
              >
                <input
                  type="radio"
                  name="salida"
                  value="saldo"
                  checked={salida === "saldo"}
                  onChange={() => setSalida("saldo")}
                  className="mt-1 accent-emerald-500"
                />
                <span>
                  <span className="flex items-center gap-1.5 font-semibold text-white">
                    <Wallet className="h-4 w-4" aria-hidden="true" />
                    {t("jobs.refundRouteBalance", "Dejarlo como saldo a favor")}
                  </span>
                  <span className="mt-0.5 block text-xs text-slate-300">
                    {t(
                      "jobs.refundRouteBalanceHelp",
                      "Queda a tu favor en DOAPP, sin descuentos. Si Mercado Pago todavía no liberó el pago original (unos 10 días desde que pagaste), figura como «a favor pendiente»: no lo podés usar ni retirar hasta esa fecha. Cuando pasa a tu saldo, lo usás para volver a publicar sin pagar de nuevo o lo retirás al banco.",
                    )}
                  </span>
                </span>
              </label>

              <label
                className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition-colors ${
                  salida === "devolucion"
                    ? "border-sky-500 bg-sky-900/30"
                    : "border-slate-600 bg-slate-800 hover:bg-slate-700"
                }`}
              >
                <input
                  type="radio"
                  name="salida"
                  value="devolucion"
                  checked={salida === "devolucion"}
                  onChange={() => setSalida("devolucion")}
                  className="mt-1 accent-sky-500"
                />
                <span>
                  <span className="flex items-center gap-1.5 font-semibold text-white">
                    <Undo2 className="h-4 w-4" aria-hidden="true" />
                    {t("jobs.refundRouteGateway", "Devolvérmelo al medio con que pagué")}
                  </span>
                  <span className="mt-0.5 block text-xs text-slate-300">
                    {t(
                      "jobs.refundRouteGatewayHelp",
                      "Vuelve a tu tarjeta o cuenta de Mercado Pago; según el banco puede tardar unos días. Como el dinero sale de la plataforma, se descuenta la mitad de la comisión por la revisión que ya se hizo.",
                    )}
                  </span>
                </span>
              </label>
            </div>
            <p className="mt-2 text-xs text-slate-400">
              {t(
                "jobs.refundRouteProcessingNote",
                "En los dos casos, el costo de procesamiento del pago no se devuelve: la pasarela ya lo cobró.",
              )}
            </p>
          </fieldset>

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
