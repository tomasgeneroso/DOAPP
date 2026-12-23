import { useState, useEffect, useRef } from "react";
import useDialog from '../hooks/useDialog';
import { useParams, useNavigate, useSearchParams } from "react-router-dom";
import { useTranslation, Trans } from "react-i18next";
import { Helmet } from "react-helmet-async";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/components/ui/Toast";
import { CreditCard, ArrowLeft, Loader2, Calendar, FileText, Upload, Eye, ChevronDown } from "lucide-react";
import PagarConSaldo from "@/components/pagos/PagarConSaldo";
import { COMMISSION_RATES } from "../../shared/constants/membershipPricing";
import PaymentMethodSelector, { PaymentMethod, BinancePaymentData } from "@/components/payments/PaymentMethodSelector";
import TransferenciaBancaria from "@/components/payments/TransferenciaBancaria";
import { validarDatosDeTransferencia, documentoNormalizado, AVISO_PRIMERO_TRANSFERI, NO_SE_PUBLICA_HASTA_QUE_LLEGUE_EL_PAGO, type DatosDeTransferencia, type ErroresDeTransferencia } from "../../shared/pagos/transferencia";
import { tiempoDeVerificacion } from "../../shared/pagos/comprobanteRecibido";
import { diaArgentino } from "../../shared/fechas/zonaArgentina";
import { senalarCampo } from "@/utils/senalarCampo";
import Transicion from "@/components/ui/Transicion";
import { PROCESSING_COST_LABEL, PROCESSING_COST_HELP } from "../../shared/pricing/processingCost";
import { MINIMUM_COMMISSION_EUR } from "../../shared/pricing/minimums";
import ReglasDelPresupuesto from "@/components/jobs/ReglasDelPresupuesto";

export default function JobPayment() {
  const { t } = useTranslation();
  const { notify, confirm, dialog } = useDialog();
  const { id } = useParams<{ id: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { user, token, refreshUser } = useAuth();
  const toast = useToast();
  const [job, setJob] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Si el saldo liberado alcanza para pagar con saldo (lo avisa `PagarConSaldo`): el resumen dice entonces cuánto se descuenta con saldo. */
  const [saldoAlcanza, setSaldoAlcanza] = useState(false);

  // Check if this is a budget increase payment
  const amountParam = searchParams.get('amount');
  const reasonParam = searchParams.get('reason');
  const oldPriceParam = searchParams.get('oldPrice');
  const newPriceParam = searchParams.get('newPrice');
  // El monto no hace falta en la dirección: lo calcula el servidor. Exigirlo dejaba «Pagar la diferencia» (cuando ya aceptaron un aumento) en el pago de una publicación.
  const isBudgetIncrease = reasonParam === 'budget_increase';

  // Payment method selection
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('mercadopago');
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [proofPreview, setProofPreview] = useState<string | null>(null);
  const [uploadingProof, setUploadingProof] = useState(false);

  // Binance payment data
  const [binanceData, setBinanceData] = useState<BinancePaymentData>({
    transactionId: '',
    senderUserId: '',
  });

  // Transferencia bancaria: «Ya pagué» y los datos de quien transfirió (el comprobante es `proofFile`)
  const [yaPague, setYaPague] = useState(false);
  // La fecha arranca en HOY (día de Argentina, pedido del dueño 2026-12-05): quien transfirió hoy no la escribe, y quien lo hizo antes la cambia.
  const [datosTransferencia, setDatosTransferencia] = useState<DatosDeTransferencia>(() => ({ numero: '', nombre: '', documento: '', banco: '', fecha: diaArgentino() }));
  const [erroresTransferencia, setErroresTransferencia] = useState<ErroresDeTransferencia>({});
  // El aviso va escrito en la pantalla, junto al botón: un cartel que se va solo (o que tapa otro widget) no se lee.
  const [avisoDeTransferencia, setAvisoDeTransferencia] = useState<{ titulo: string; texto: string } | null>(null);

  /**
   * The breakdown comes from the server.
   *
   * This screen used to recompute it here — tiers, free contracts, a fixed
   * minimum in pesos — a second implementation of the pricing rules. It could not know
   * about the platform phase or the IVA, so it showed one total while the
   * server charged another. On a payment screen that gap is a dispute, so the
   * figures now come from the same function that does the charging.
   */
  const [quote, setQuote] = useState<{
    price: number; commission: number; commissionRate: number; minimumApplied: boolean;
    vat: number; vatRate: number; platformTotal: number; totalToPay: number;
    processingCharge: number; processingVat: number; processingRate: number; totalVat: number;
    workerReceives: number; tierDescription: string; isBeta: boolean;
  } | null>(null);
  /**
   * El desglose de un aumento tambien viene del servidor (liquidarAumento):
   * diferencia, comision e IVA, lo que se cubre con saldo, y el procesamiento
   * de lo que pasa por la pasarela. Antes se rearmaba aca con los parametros
   * de la URL, sin IVA ni procesamiento, y el total no coincidia con las lineas.
   */
  const [aumento, setAumento] = useState<{
    oldPrice: number; newPrice: number; priceDifference: number;
    commission: number; commissionRate: number; vat: number; totalRequired: number;
    balanceToUse: number; processingCharge: number; processingVat: number; processingRate: number;
    totalToPay: number; isBeta: boolean;
  } | null>(null);
  const [quoteLoading, setQuoteLoading] = useState(false);

  const jobPrice = job?.price || job?.budget || 0;

  useEffect(() => {
    if (!token) return;
    if (!isBudgetIncrease && !jobPrice) return;
    let cancelled = false;
    setQuoteLoading(true);
    const url = isBudgetIncrease ? `/api/payments/quote?jobId=${id}&aumento=1` : `/api/payments/quote?price=${jobPrice}&jobId=${id}`;
    fetch(url, { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => r.json())
      .then((d) => {
        if (cancelled || !d.success) return;
        if (isBudgetIncrease) setAumento(d.data); else setQuote(d.data);
      })
      .catch(() => { /* the button stays disabled while there is no quote */ })
      .finally(() => { if (!cancelled) setQuoteLoading(false); });
    return () => { cancelled = true; };
  }, [jobPrice, token, isBudgetIncrease, id]);

  const commissionRate = (isBudgetIncrease ? aumento?.commissionRate : quote?.commissionRate) ?? 0;

  // Free contracts info (display only — the server decides the amount)
  const freeContractsRemaining = user?.freeContractsRemaining || 0;
  // Si lo que se gasta es el contrato libre del MES (primeras cuentas) o uno de los premios de referidos.
  const contratoDelMes = (user?.contratosLibres?.membresia ?? 0) > 0;
  const premiosDespues = user?.contratosLibres?.bono ?? 0;

  // Solo una publicación con su presupuesto ya calculado puede ser libre de comisión. Un aumento no trae `quote` (trae `aumento`), y leer su
  // comisión como 0 mostraba «Contrato libre de comisión» mientras se cobraba la comisión de la diferencia (adenda de QA, 2026-12-23).
  const isFreeContract = !isBudgetIncrease && quote != null && Number(quote.commission) === 0 && !quote.isBeta;


  const publicationCost = isBudgetIncrease ? 0 : (quote?.commission ?? 0);
  const vatAmount = isBudgetIncrease ? 0 : (quote?.vat ?? 0);
  // El total lo dice el servidor. Para un aumento, mientras no llega, se
  // muestra el que trajo la URL (es el mismo numero, guardado en el trabajo).
  const totalAmount = isBudgetIncrease
    ? (aumento?.totalToPay ?? parseFloat(amountParam || '0'))
    : (quote?.totalToPay ?? 0);
  const ars2 = (n: number) => `$${Number(n || 0).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ARS`;

  useEffect(() => {
    loadJob();
    // Refresh user data to ensure contract counts are up-to-date
    refreshUser();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const loadJob = async () => {
    try {
      const response = await fetch(`/api/jobs/${id}`, {
        credentials: 'include', // Importante: envía las cookies automáticamente
      });

      const data = await response.json();

      if (response.ok && data.success) {
        setJob(data.job);
      } else {
        setError(data.message || t('jobs.errorLoading', 'Could not load the job'));
      }
    } catch (error) {
      console.error("Error loading job:", error);
      setError(t('jobs.errorLoading', 'Error loading job'));
    } finally {
      setLoading(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Validate file type based on payment method
    let validTypes: string[];
    let errorMessage: string;

    if (paymentMethod === 'binance') {
      validTypes = ['image/png', 'image/jpeg'];
      errorMessage = 'Solo se permiten imágenes PNG o JPG para Binance';
    } else {
      validTypes = ['application/pdf', 'image/png', 'image/jpeg'];
      errorMessage = 'Solo se permiten archivos PDF, PNG o JPG';
    }

    if (!validTypes.includes(file.type)) {
      toast.error('Formato inválido', errorMessage);
      return;
    }

    // Validate file size (max 5MB)
    if (file.size > 5 * 1024 * 1024) {
      toast.error('Archivo muy grande', 'El archivo no debe superar los 5MB');
      return;
    }

    setProofFile(file);
    setError(null);

    // Create preview for images
    if (file.type.startsWith('image/')) {
      const reader = new FileReader();
      reader.onloadend = () => {
        setProofPreview(reader.result as string);
      };
      reader.readAsDataURL(file);
    } else {
      setProofPreview(null);
    }
  };

  // Cancelar el cambio de presupuesto pendiente
  const handleCancelBudgetChange = async () => {
    if (!isBudgetIncrease || !id) {
      navigate("/");
      return;
    }

    try {
      const response = await fetch(`/api/jobs/${id}/cancel-budget-change`, {
        method: "PATCH",
        credentials: 'include',
      });

      const data = await response.json();

      if (response.ok && data.success) {
        toast.success('Cambio cancelado', 'El cambio de presupuesto ha sido cancelado');
        navigate(`/jobs/${id}`);
      } else {
        toast.error('No se pudo cancelar el cambio', data?.message || 'Probá de nuevo.');
      }
    } catch (error) {
      console.error("Error canceling budget change:", error);
      toast.error('No se pudo cancelar el cambio', 'Revisá tu conexión y probá de nuevo.');
    }
  };

  /** Lo cargado ya está guardado como borrador: se puede dejar el pago para más adelante, o cancelar la publicación (va a la papelera, de donde se recupera). */
  const pagarDespues = () => {
    toast.success('Quedó guardada', 'La encontrás en «Mis trabajos». Cuando quieras, tocá «Pagar y publicar».');
    navigate('/my-jobs');
  };
  const cancelarPublicacion = () =>
    confirm({
      title: 'Cancelar la publicación',
      message: 'La publicación va a la papelera de «Mis trabajos». Durante 30 días la podés recuperar tal como está.',
      confirmLabel: 'Sí, cancelar',
      cancelLabel: 'Seguir acá',
      tone: 'danger',
      onConfirm: async () => {
        const r = await fetch(`/api/jobs/${id}`, { method: 'DELETE', credentials: 'include' });
        const d = await r.json().catch(() => ({}));
        if (!r.ok || !d.success) {
          toast.error('No se pudo cancelar', d.message || 'Probá de nuevo.');
          return;
        }
        toast.success('Publicación cancelada', 'Está en la papelera de «Mis trabajos».');
        navigate('/my-jobs');
      },
    });

  // Un segundo clic (o un doble toque) mientras el primer pago sigue en curso no tiene que crear otra orden: la primera ya cambió el
  // estado del trabajo y la segunda volvía con «no está esperando el pago».
  const pagoEnCurso = useRef(false);

  // Volver con «Atrás» (por ejemplo, desde Mercado Pago sin pagar) puede devolver la página tal como quedó, con el candado y el «Procesando»
  // puestos: se liberan para poder elegir otro medio (hallazgo del dueño en staging, 2026-12-23).
  useEffect(() => {
    const alVolver = (e: PageTransitionEvent) => {
      if (!e.persisted) return;
      pagoEnCurso.current = false;
      setProcessing(false);
    };
    window.addEventListener('pageshow', alVolver);
    return () => window.removeEventListener('pageshow', alVolver);
  }, []);

  /** Paga la publicación con el saldo a favor: no pasa por la pasarela. */
  const pagarConSaldo = async (confirmaRetiroPendiente: boolean) => {
    try {
      const response = await fetch('/api/payments/create-order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ jobId: id, paymentType: 'job_publication', paymentMethod: 'balance', confirmaRetiroPendiente }),
      });
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.message || 'No se pudo pagar con tu saldo.');
      await refreshUser();
      toast.success('Publicación pagada con tu saldo', data.jobStatus === 'pending_approval' ? 'Un administrador la revisa y te avisamos cuando se publique.' : 'Tu trabajo ya está publicado.');
      navigate('/my-jobs');
    } catch (e) {
      toast.error('No se pudo pagar con saldo', e instanceof Error ? e.message : 'Probá de nuevo o elegí otro medio de pago.');
    }
  };

  const handlePayment = async () => {
    if (pagoEnCurso.current) return;
    pagoEnCurso.current = true;
    // El candado se suelta al terminar, salvo cuando la página se va (a Mercado Pago o a otra pantalla). Antes solo se soltaba ante un error:
    // un dato que faltaba, o el primer toque que abre «Ya pagué», lo dejaban puesto y ningún clic volvía a hacer nada.
    let seVa = false;
    try {
      setProcessing(true);
      setError(null);

      // Transferencia: tiene que haber tocado «Ya pagué» y completado los datos y el comprobante (el servidor lo vuelve a validar).
      if (paymentMethod === 'bank_transfer') {
        if (!yaPague) {
          setYaPague(true);
          setAvisoDeTransferencia({ ...AVISO_PRIMERO_TRANSFERI });
          setProcessing(false);
          window.setTimeout(() => senalarCampo('tf-numero'), 350);
          return;
        }
        const { ok, errores } = validarDatosDeTransferencia(datosTransferencia, { archivo: proofFile ? { nombre: proofFile.name, tamano: proofFile.size } : null });
        setErroresTransferencia(errores);
        if (!ok) {
          // Lo que falta, escrito junto al botón y señalado en el formulario (antes era un cartel que se iba y los datos quedaban sin marcar).
          const primero = (['numero', 'nombre', 'documento', 'banco', 'fecha', 'archivo'] as const).find((c) => errores[c]);
          setAvisoDeTransferencia({ titulo: 'Faltan datos de la transferencia', texto: (primero && errores[primero]) || 'Revisá los datos marcados en rojo.' });
          setProcessing(false);
          if (primero) senalarCampo(primero === 'archivo' ? 'tf-archivo-boton' : `tf-${primero}`);
          return;
        }
        setAvisoDeTransferencia(null);
      }

      // Validate Binance payment data
      if (paymentMethod === 'binance') {
        if (!binanceData.transactionId || !binanceData.senderUserId) {
          toast.error('Datos incompletos', 'Debes completar el Transaction ID y tu Binance ID');
          setProcessing(false);
          return;
        }
        if (!proofFile) {
          toast.error('Comprobante requerido', 'Debes subir el comprobante de la transferencia de Binance');
          setProcessing(false);
          return;
        }
      }

      // Create payment order for job publication or budget increase
      const createOrderPayload = {
        jobId: id,
        paymentType: isBudgetIncrease ? 'budget_increase' : 'job_publication',
        paymentMethod: paymentMethod,
        amount: isBudgetIncrease ? totalAmount : undefined,
        returnUrl: `${window.location.origin}/payment/success`,
        cancelUrl: `${window.location.origin}/payment/cancel`,
      };

      const response = await fetch("/api/payments/create-order", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        credentials: 'include',
        body: JSON.stringify(createOrderPayload),
      });

      const data = await response.json();

      if (!response.ok) {
        // Ya no espera el pago: se publicó o quedó en revisión (por un pago anterior). No es un error para la persona: se la lleva a ver
        // en qué está en vez de mostrarle un cartel rojo.
        if (response.status === 409 && data.code === 'JOB_NOT_AWAITING_PAYMENT') {
          toast.info('Esta publicación ya está paga', 'Mirá en qué está en «Mis trabajos».');
          seVa = true;
          navigate('/my-jobs', { replace: true });
          return;
        }
        throw new Error(data.message || t('payments.errorCreatingOrder', 'Error creating payment order'));
      }

      // Check if payment was not required (free contract)
      if (data.requiresPayment === false) {
        await refreshUser();
        toast.success('Trabajo publicado', 'Tu trabajo se ha publicado exitosamente con tu contrato gratuito');
        seVa = true;
        navigate("/my-jobs");
        return;
      }

      // Handle bank transfer or Binance - upload proof separately
      if ((paymentMethod === 'bank_transfer' || paymentMethod === 'binance') && proofFile && data.paymentId) {
        // Upload proof file
        const proofFormData = new FormData();
        proofFormData.append('proof', proofFile);

        // Add Binance specific data if applicable
        if (paymentMethod === 'binance') {
          proofFormData.append('binanceTransactionId', binanceData.transactionId);
          proofFormData.append('binanceSenderUserId', binanceData.senderUserId);
        }

        // Add bank transfer specific data if applicable
        if (paymentMethod === 'bank_transfer') {
          const quien = datosTransferencia.nombre.trim();
          const esMiNombre = quien.toLowerCase() === String((user as any)?.name ?? '').trim().toLowerCase();
          proofFormData.append('bankReference', datosTransferencia.numero.trim());
          proofFormData.append('senderName', quien);
          proofFormData.append('senderDocument', documentoNormalizado(datosTransferencia.documento) ?? datosTransferencia.documento);
          proofFormData.append('senderBankName', datosTransferencia.banco.trim());
          proofFormData.append('transferDate', datosTransferencia.fecha);
          proofFormData.append('transferAmount', String(totalAmount));
          proofFormData.append('transferCurrency', 'ARS');
          proofFormData.append('isOwnBankAccount', String(esMiNombre));
          if (!esMiNombre) proofFormData.append('thirdPartyAccountHolder', quien);
        }

        const proofResponse = await fetch(`/api/payments/${data.paymentId}/upload-proof`, {
          method: "POST",
          credentials: 'include',
          body: proofFormData,
        });

        const proofData = await proofResponse.json();

        if (!proofResponse.ok) {
          throw new Error(proofData.message || t('payments.errorUploadingProof', 'Error uploading proof'));
        }

        // El mismo plazo que le dice el aviso de la campana (que llega aparte, desde el servidor): `shared/pagos/comprobanteRecibido.ts`.
        const verificationTime = tiempoDeVerificacion(paymentMethod);

        // Show appropriate message based on payment type
        if (isBudgetIncrease) {
          toast.success(
            'Comprobante recibido',
            `Tu pago será verificado en ${verificationTime}. Una vez aprobado, el presupuesto se actualizará y tu trabajo se reactivará automáticamente. Te avisamos en tus notificaciones.`
          );
        } else {
          toast.success('Comprobante recibido', `Un administrador va a verificar tu pago (${verificationTime}). Esperá su confirmación: te avisamos en tus notificaciones.`);
        }
        seVa = true;
        navigate("/my-jobs");
        return;
      }

      // Redirect to MercadoPago for paid contracts
      if (data.approvalUrl) {
        seVa = true;
        window.location.href = data.approvalUrl;
      } else {
        throw new Error(t('payments.noPaymentUrl', 'No payment URL received'));
      }
    } catch (err: any) {
      console.error("Payment error:", err);
      toast.error(t('payments.paymentError', 'Payment error'), err.message || t('payments.errorProcessing', 'Error processing payment'));
      setError(err.message || t('payments.errorProcessing', 'Error processing payment'));
    } finally {
      if (!seVa) {
        setProcessing(false);
        pagoEnCurso.current = false;
      }
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Loader2 className="w-12 h-12 animate-spin text-sky-600" />
      </div>
    );
  }

  if (error && !job) {
    return (
      <div className="container mx-auto max-w-2xl py-12 px-4">
        <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg p-6 text-center">
          <p className="text-red-800 dark:text-red-300">{error}</p>
          <button
            onClick={() => navigate("/")}
            className="mt-4 text-sky-600 hover:text-sky-700 font-medium"
          >
            Volver al inicio
          </button>
        </div>
      </div>
    );
  }

  return (
    <>
      <Helmet>
        <title>{isBudgetIncrease ? 'Pago de Aumento de Presupuesto' : 'Pago de Publicación'} - DoApp</title>
      </Helmet>

      <div className="container mx-auto max-w-3xl py-12 px-4">
        <button
          onClick={() => navigate(isBudgetIncrease ? `/jobs/${id}` : `/jobs/${id}/edit`)}
          className="flex items-center gap-2 text-gray-600 dark:text-gray-400 hover:text-sky-600 dark:hover:text-sky-400 mb-6"
        >
          <ArrowLeft className="w-4 h-4" />
          {isBudgetIncrease ? 'Volver' : 'Volver a editar la publicación'}
        </button>

        {!isBudgetIncrease && job && !job.publicationPaid && (
          <p role="status" data-testid="publicacion-guardada" className="animate-fadeIn mb-6 rounded-xl border border-green-300 bg-green-50 px-4 py-3 text-sm text-green-900 dark:border-green-800 dark:bg-green-900/20 dark:text-green-100">
            <strong>Tu publicación ya está guardada.</strong> Si cerrás esta pantalla, la encontrás en «Mis trabajos» para pagarla y publicarla cuando quieras.
          </p>
        )}

        <div className="bg-white dark:bg-gray-800 rounded-xl shadow-lg border border-gray-200 dark:border-gray-700 overflow-hidden">
          {/* Header */}
          <div className="bg-gradient-to-r from-sky-600 to-blue-600 p-6 text-white">
            <div className="flex items-center gap-3 mb-2">
              <CreditCard className="w-8 h-8" />
              <h1 className="text-2xl font-bold">
                {isBudgetIncrease ? 'Pago de Aumento de Presupuesto' : 'Pago de Publicación'}
              </h1>
            </div>
            <p className="text-sky-100">
              {isBudgetIncrease
                ? 'Completa el pago para confirmar el aumento de presupuesto'
                : 'Completa el pago para publicar tu trabajo en la plataforma'}
            </p>
          </div>

          {/* Job Details */}
          <div className="p-6 border-b border-gray-200 dark:border-gray-700">
            <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
              Detalles del Trabajo
            </h2>
            <div className="bg-gray-50 dark:bg-gray-900 rounded-lg p-4 space-y-3">
              {/* Título */}
              <div>
                <span className="text-sm text-gray-600 dark:text-gray-400">{t('jobPayment.labelTitle', 'Título:')}</span>
                <p className="font-medium text-gray-900 dark:text-white mt-1">
                  {job?.title || '-'}
                </p>
              </div>

              {/* Categoría */}
              <div>
                <span className="text-sm text-gray-600 dark:text-gray-400">{t('jobPayment.labelCategory', 'Categoría:')}</span>
                <p className="text-gray-900 dark:text-white mt-1">{job?.category || '-'}</p>
              </div>

              {/* Descripción */}
              {job?.description && (
                <div>
                  <span className="text-sm text-gray-600 dark:text-gray-400">{t('jobPayment.labelDescription', 'Descripción:')}</span>
                  <p className="text-gray-900 dark:text-white mt-1 text-sm line-clamp-3">
                    {job.description}
                  </p>
                </div>
              )}

              {/* Fechas */}
              <div className="grid grid-cols-2 gap-4 pt-2">
                <div>
                  <div className="flex items-center gap-1 text-sm text-gray-600 dark:text-gray-400 mb-1">
                    <Calendar className="w-4 h-4" />
                    Fecha de inicio
                  </div>
                  <p className="text-gray-900 dark:text-white text-sm">
                    {job?.startDate ? new Date(job.startDate).toLocaleDateString('es-AR', {
                      day: '2-digit',
                      month: 'short',
                      year: 'numeric'
                    }) : '-'}
                  </p>
                </div>
                <div>
                  <div className="flex items-center gap-1 text-sm text-gray-600 dark:text-gray-400 mb-1">
                    <Calendar className="w-4 h-4" />
                    Fecha de finalización
                  </div>
                  <p className="text-gray-900 dark:text-white text-sm">
                    {job?.endDate ? new Date(job.endDate).toLocaleDateString('es-AR', {
                      day: '2-digit',
                      month: 'short',
                      year: 'numeric'
                    }) : '-'}
                  </p>
                </div>
              </div>

              {/* Presupuesto */}
              <div className="pt-2 border-t border-gray-200 dark:border-gray-700">
                <span className="text-sm text-gray-600 dark:text-gray-400">Presupuesto:</span>
                <p className="font-bold text-gray-900 dark:text-white text-lg mt-1">
                  ${jobPrice.toLocaleString('es-AR')} ARS
                </p>
              </div>
            </div>
          </div>

          {/* Payment Info */}
          <div className="p-6 border-b border-gray-200 dark:border-gray-700">
            <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
              Resumen del Pago
            </h2>

            {/* Free contracts info */}
            {isFreeContract && (
              <div className="mb-4 p-3 bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800 rounded-lg">
                <div className="flex items-start gap-2">
                  <FileText className="h-5 w-5 text-green-600 dark:text-green-400 flex-shrink-0 mt-0.5" />
                  <div className="text-sm text-green-800 dark:text-green-300">
                    <p className="font-semibold mb-1">🎉 Contrato libre de comisión</p>
                    {freeContractsRemaining > 0 ? (
                      <>
                        <p>
                          Esta publicación es libre de comisión: no pagás la comisión de DOAPP. Se abonan igual el costo del trabajo y el del medio de pago.
                        </p>
                        <p className="mt-1 text-xs">
                          {contratoDelMes ? (
                            <>
                              Usás el contrato libre de comisión de tu membresía PRO de este mes; el próximo lo tenés desde el 1.º del mes que viene mientras sigas con PRO
                              {premiosDespues > 0 ? ` y te quedan ${premiosDespues} del beneficio de lanzamiento o de premios` : ''}.
                            </>
                          ) : (
                            <>
                              Publicaciones libres de comisión restantes: <strong>{freeContractsRemaining}</strong>
                              {freeContractsRemaining > 1 ? ` • Quedan ${freeContractsRemaining - 1} después de este` : ' • Este es el último'}
                            </>
                          )}
                        </p>
                      </>
                    ) : null}
                  </div>
                </div>
              </div>
            )}

            {/* Aviso cuando la comisión es el piso (lo dice el servidor con minimumApplied) */}
            {!isBudgetIncrease && !isFreeContract && quote?.minimumApplied && (
              <div className="mb-4 p-3 bg-orange-50 dark:bg-orange-900/20 border border-orange-200 dark:border-orange-800 rounded-lg">
                <div className="flex items-start gap-2">
                  <FileText className="h-5 w-5 text-orange-600 dark:text-orange-400 flex-shrink-0 mt-0.5" />
                  <div className="text-sm text-orange-800 dark:text-orange-300">
                    <p className="font-semibold mb-1">{t('jobPayment.minContract', 'Comisión mínima')}</p>
                    <p>
                      {t('jobPayment.minContractDesc', 'La comisión de publicación es la mínima: EUR {{eur}}, en pesos al cambio del día.', { eur: MINIMUM_COMMISSION_EUR })}
                    </p>
                  </div>
                </div>
              </div>
            )}

            <div className="space-y-3">
              {isBudgetIncrease ? (
                // Budget increase payment breakdown - Show full operation details
                <>
                  {/* Previous price */}
                  <div className="flex justify-between text-gray-600 dark:text-gray-400 text-sm">
                    <span>Presupuesto anterior</span>
                    <span>${Number(aumento?.oldPrice ?? parseFloat(oldPriceParam || '0')).toLocaleString('es-AR')} ARS</span>
                  </div>

                  {/* New price */}
                  <div className="flex justify-between text-gray-600 dark:text-gray-400 text-sm">
                    <span>Nuevo presupuesto</span>
                    <span>${Number(aumento?.newPrice ?? parseFloat(newPriceParam || '0')).toLocaleString('es-AR')} ARS</span>
                  </div>

                  {/* Price difference */}
                  <div className="flex justify-between text-gray-900 dark:text-white pt-2 border-t border-gray-200 dark:border-gray-700">
                    <span className="font-medium">Diferencia de presupuesto</span>
                    <span className="font-semibold text-orange-600 dark:text-orange-400">
                      +${Number(aumento?.priceDifference ?? (parseFloat(newPriceParam || '0') - parseFloat(oldPriceParam || '0'))).toLocaleString('es-AR')} ARS
                    </span>
                  </div>

                  {aumento && (
                    <>
                      {aumento.commission > 0 && (
                        <div className="flex justify-between text-gray-600 dark:text-gray-400 text-sm">
                          <span>Comisión sobre la diferencia ({aumento.commissionRate}%)</span>
                          <span>+{ars2(aumento.commission)}</span>
                        </div>
                      )}
                      {aumento.balanceToUse > 0 && (
                        <div className="flex justify-between text-emerald-700 dark:text-emerald-400 text-sm">
                          <span>Cubierto con tu saldo a favor</span>
                          <span>−{ars2(aumento.balanceToUse)}</span>
                        </div>
                      )}
                      {aumento.processingCharge > 0 && (
                        <div className="flex justify-between text-gray-600 dark:text-gray-400 text-sm">
                          <span title={PROCESSING_COST_HELP}>{PROCESSING_COST_LABEL} ({aumento.processingRate}%)</span>
                          <span>+{ars2(aumento.processingCharge)}</span>
                        </div>
                      )}
                      {aumento.vat + aumento.processingVat > 0 && (
                        <div className="flex justify-between text-gray-600 dark:text-gray-400 text-sm">
                          <span>IVA (21%) sobre comisión y procesamiento</span>
                          <span>+{ars2(aumento.vat + aumento.processingVat)}</span>
                        </div>
                      )}
                    </>
                  )}

                  {/* Total */}
                  <div className="flex justify-between text-xl font-bold text-gray-900 dark:text-white pt-3 border-t-2 border-gray-300 dark:border-gray-600">
                    <span>Total a pagar ahora</span>
                    <span className="text-sky-600 dark:text-sky-400">{ars2(totalAmount)}</span>
                  </div>

                  {/* Info note: sin nadie elegido el trabajo se pausa; con alguien elegido sigue su curso. */}
                  <div className="mt-2 p-3 bg-blue-50 dark:bg-blue-900/20 rounded-lg text-sm text-blue-800 dark:text-blue-300">
                    <p data-testid="nota-del-aumento">
                      <strong>Nota:</strong>{' '}
                      {job?.status === 'paused'
                        ? 'El trabajo está en pausa hasta que este pago quede aprobado. Después se reactiva solo.'
                        : 'El precio cambia cuando este pago quede aprobado. Mientras tanto el trabajo sigue como está.'}
                    </p>
                  </div>
                </>
              ) : (
                // Regular job publication payment breakdown
                <>
                  <div className="flex justify-between text-gray-600 dark:text-gray-400 text-sm">
                    <div className="flex flex-col">
                      <span>Presupuesto del trabajo</span>
                      <span className="text-xs text-gray-500 dark:text-gray-500 mt-1">
                        (Se pagará al trabajador al completar)
                      </span>
                    </div>
                    <span>${jobPrice.toLocaleString('es-AR')} ARS</span>
                  </div>
                  <div className="flex justify-between text-gray-900 dark:text-white pt-2 border-t border-gray-200 dark:border-gray-700">
                    <div className="flex flex-col">
                      <span className="font-medium">Comisión de publicación {!isFreeContract && `(${commissionRate}%)`}</span>
                      {isFreeContract && (
                        <span className="text-xs text-green-600 dark:text-green-400 mt-1">
                          ✨ Libre de comisión — {contratoDelMes ? 'contrato del mes' : freeContractsRemaining > 0 ? `${freeContractsRemaining} restantes` : ''}
                        </span>
                      )}
                      {!isFreeContract && quote?.minimumApplied && (
                        <span className="text-xs text-orange-600 dark:text-orange-400 mt-1">
                          * Comisión mínima: EUR {MINIMUM_COMMISSION_EUR}, en pesos al cambio del día
                        </span>
                      )}
                    </div>
                    <span className={isFreeContract ? "text-green-600 dark:text-green-400 font-semibold" : "font-semibold"}>
                      ${publicationCost.toLocaleString('es-AR')} ARS
                    </span>
                  </div>
                  {/* El costo de procesamiento del pago: una tasa única, igual con
                      cualquier medio, que paga el cliente y no se devuelve. El
                      trabajador recibe el precio entero. */}
                  {(quote?.processingCharge ?? 0) > 0 && (
                    <div className="flex justify-between text-sm">
                      <div className="flex flex-col">
                        <span className="text-gray-600 dark:text-gray-400">
                          {PROCESSING_COST_LABEL} ({quote?.processingRate}%)
                        </span>
                        <span className="text-xs text-gray-500 dark:text-gray-500 mt-1">{PROCESSING_COST_HELP}</span>
                      </div>
                      <span className="font-semibold whitespace-nowrap">
                        {ars2(quote?.processingCharge ?? 0)}
                      </span>
                    </div>
                  )}
                  {(quote?.totalVat ?? vatAmount) > 0 && (
                    <div className="flex justify-between text-sm">
                      <span className="text-gray-600 dark:text-gray-400">
                        IVA ({quote?.vatRate ?? 21}%) sobre {publicationCost > 0 ? 'comisión y procesamiento' : 'el procesamiento'}
                      </span>
                      <span className="font-semibold">
                        {ars2(quote?.totalVat ?? vatAmount)}
                      </span>
                    </div>
                  )}
                  {quote?.isBeta && (
                    <div className="flex items-start gap-2 rounded-lg bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
                      <span>
                        Estás en la <strong>beta</strong>: DOAPP no cobra comisión. Pagás el valor del
                        trabajo más el costo de procesamiento del pago, que es de la pasarela.
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between text-xl font-bold text-gray-900 dark:text-white pt-3 border-t-2 border-gray-300 dark:border-gray-600">
                    <span>Total a pagar ahora</span>
                    <span className={totalAmount === 0 ? "text-green-600 dark:text-green-400" : ""}>
                      {ars2(totalAmount)}
                    </span>
                  </div>
                  {/* Con saldo no pasa por una pasarela: no hay costo de procesamiento. El total de arriba es el de Mercado Pago y transferencia; antes la
                      pantalla decía «Pagás lo mismo con cualquier medio de pago» y con saldo se descontaba menos (observación F, regresión 006). */}
                  {saldoAlcanza && quote && (quote.processingCharge ?? 0) > 0 && (
                    <div data-testid="total-con-saldo" className="flex justify-between text-sm font-semibold text-emerald-700 dark:text-emerald-400">
                      <span>Con tu saldo pagás (sin costo de procesamiento)</span>
                      <span>{ars2(Math.round((quote.price + quote.commission + quote.vat) * 100) / 100)}</span>
                    </div>
                  )}
                  <p className="text-xs text-gray-500 dark:text-gray-400 pt-1">
                    El trabajador recibe {ars2(quote?.workerReceives ?? jobPrice)}: el precio completo. Pagás lo mismo con Mercado Pago o con transferencia{saldoAlcanza ? '; con tu saldo no hay costo de procesamiento' : ''}.
                  </p>
                </>
              )}
            </div>
          </div>

          {!isBudgetIncrease && job && <ReglasDelPresupuesto startDate={job.startDate} />}

          {/* Tips before paying */}
          <details className="group border-t border-gray-200 dark:border-gray-700 bg-amber-50 dark:bg-amber-900/10">
            <summary className="flex cursor-pointer list-none items-center gap-2 p-6 [&::-webkit-details-marker]:hidden">
              <span className="text-lg" aria-hidden="true">💡</span>
              <h3 className="flex-1 font-semibold text-amber-900 dark:text-amber-200">{t('jobPayment.tipsTitle', 'Consejos antes de publicar')}</h3>
              <ChevronDown className="h-5 w-5 text-amber-700 dark:text-amber-300 transition-transform duration-300 group-open:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
            </summary>
            <ul className="space-y-2 px-6 pb-6 text-sm text-amber-800 dark:text-amber-300 animate-fadeIn">
              <li className="flex items-start gap-2"><span className="mt-0.5">🔑</span> <span><Trans i18nKey="jobPayment.tip1" components={{ b: <strong /> }} defaults="Pedile al trabajador que te muestre su <b>código de verificación</b> al iniciar el trabajo para confirmar su identidad." /></span></li>
              <li className="flex items-start gap-2"><span className="mt-0.5">💰</span> <span><Trans i18nKey="jobPayment.tip2" components={{ b: <strong /> }} defaults="La comisión de publicación <b>no se reembolsa</b> una vez que hay un <b>trabajador seleccionado</b>. Antes de eso, si cancelás, vuelve a tu favor con el resto (a tu saldo cuando Mercado Pago libera el pago original, unos 10 días)." /></span></li>
              <li className="flex items-start gap-2"><span className="mt-0.5">🕒</span> <span><Trans i18nKey="jobPayment.tip3" components={{ b: <strong /> }} defaults="Podés cancelar hasta el inicio del trabajo. Si todavía <b>no hay ningún trabajador seleccionado</b>, <b>precio y comisión vuelven a tu saldo a favor</b>, para republicar sin costo; retirarlo a tu banco descuenta la mitad de la comisión. Con trabajador seleccionado: con <b>más de 24 horas</b> de anticipación el precio vuelve a tu saldo; con <b>24 horas o menos</b>, <b>la mitad es para vos y la otra mitad para el trabajador</b>. La comisión no se reembolsa una vez que hay un trabajador seleccionado, y el costo de procesamiento del pago no se reembolsa nunca: la pasarela ya lo cobró." /></span></li>
              <li className="flex items-start gap-2"><span className="mt-0.5">📋</span> <span><Trans i18nKey="jobPayment.tip4" components={{ b: <strong /> }} defaults="Describí el trabajo con <b>la mayor cantidad de detalle posible</b>: materiales necesarios, acceso al lugar, horario exacto. Evita malentendidos." /></span></li>
              <li className="flex items-start gap-2"><span className="mt-0.5">💬</span> <span><Trans i18nKey="jobPayment.tip5" components={{ b: <strong /> }} defaults="Toda comunicación y negociación de precio debe hacerse <b>dentro de la plataforma</b> para estar protegido." /></span></li>
              <li className="flex items-start gap-2"><span className="mt-0.5">🛡️</span> <span><Trans i18nKey="jobPayment.tip6" components={{ b: <strong /> }} defaults="Si el trabajo no se completa correctamente, podés abrir una <b>disputa</b> y el dinero queda retenido en escrow hasta resolverse." /></span></li>
              <li className="flex items-start gap-2"><span className="mt-0.5">⭐</span> <span><Trans i18nKey="jobPayment.tip7" components={{ b: <strong /> }} defaults="Después de completado el trabajo, acordate de <b>dejar una reseña</b>: ayuda a otros clientes y mejora el ecosistema." /></span></li>
            </ul>
          </details>

          {/* Info */}
          <div className="p-6 bg-blue-50 dark:bg-blue-900/20">
            <h3 className="font-semibold text-blue-900 dark:text-blue-200 mb-2">
              Comisión de Publicación
            </h3>
            <div className="space-y-2 text-sm text-blue-800 dark:text-blue-300">
              {quote?.isBeta ? (
                <p>
                  Durante la <strong>beta</strong> DOAPP no cobra comisión. Al terminar la beta, la comisión es del{' '}
                  <strong>{COMMISSION_RATES.free}%</strong> en el plan gratuito y del <strong>{COMMISSION_RATES.pro}%</strong> con PRO.
                </p>
              ) : isFreeContract ? (
                <p>
                  ✨ Este contrato está <strong>libre de comisión</strong>.
                </p>
              ) : (
                <p>
                  Tu comisión de publicación es del <strong>{commissionRate}%</strong> del presupuesto
                  ({COMMISSION_RATES.free}% en el plan gratuito, {COMMISSION_RATES.pro}% con PRO).
                </p>
              )}
              <p className="pt-2">
                <strong>Nota:</strong> {quote?.isBeta ? 'Con o sin comisión, se suman siempre el costo de procesamiento del pago y su IVA. ' : 'La comisión tiene un piso de EUR ' + MINIMUM_COMMISSION_EUR + ', en pesos al cambio del día. Se suman el costo de procesamiento del pago y el IVA. '}
                Quien trabaja recibe el precio íntegro.
              </p>
            </div>
          </div>

          {/* Medios de pago: un contrato libre de comisión se paga igual (el trabajo y el costo del medio de pago) */}
          {(
            <div className="p-6 border-t border-gray-200 dark:border-gray-700">
              {!isBudgetIncrease && quote && (
                <PagarConSaldo token={token} jobId={String(id)} total={Math.round((quote.price + quote.commission + quote.vat) * 100) / 100} disabled={processing} onPagar={pagarConSaldo} alSaberSiAlcanza={setSaldoAlcanza} />
              )}
              <PaymentMethodSelector
                selectedMethod={paymentMethod}
                onMethodChange={setPaymentMethod}
                amount={totalAmount}
                currency="ARS"
                onBinanceDataChange={setBinanceData}
              />

              {(paymentMethod === 'mercadopago' || paymentMethod === 'bank_transfer') && (
                <p role="note" className={`mt-4 rounded-xl border px-4 py-3 text-sm ${paymentMethod === 'mercadopago' ? 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-900/20 dark:text-emerald-100' : 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-900/20 dark:text-amber-100'}`}>
                  {paymentMethod === 'mercadopago' ? (
                    <><strong>Con Mercado Pago</strong> el pago se confirma automáticamente apenas Mercado Pago lo acredita: no hace falta que lo apruebe nadie del equipo.</>
                  ) : (
                    <><strong>Primero transferí, después tocá «Ya pagué»</strong> y enviá el formulario. <span data-testid="nota-no-se-publica">{NO_SE_PUBLICA_HASTA_QUE_LLEGUE_EL_PAGO}</span></>
                  )}
                </p>
              )}

              {paymentMethod === 'bank_transfer' && (
                <div className="mt-6">
                  <TransferenciaBancaria
                    monto={totalAmount}
                    yaPague={yaPague}
                    onYaPague={setYaPague}
                    datos={datosTransferencia}
                    onDatos={(d) => {
                      setDatosTransferencia(d);
                      if (Object.keys(erroresTransferencia).length) setErroresTransferencia({});
                      setAvisoDeTransferencia(null);
                    }}
                    archivo={proofFile}
                    onArchivo={(f) => {
                      setProofFile(f);
                      if (!f) setProofPreview(null);
                      setAvisoDeTransferencia(null);
                    }}
                    errores={erroresTransferencia}
                  />
                </div>
              )}

              {/* Binance Transfer - Upload Proof */}
              {paymentMethod === 'binance' && (
                <div className="mt-6 space-y-4">
                  {/* Upload Proof */}
                  <div className="p-4 bg-yellow-50 dark:bg-yellow-900/20 rounded-lg border border-yellow-200 dark:border-yellow-800">
                    <h4 className="font-semibold text-yellow-900 dark:text-yellow-100 mb-3 flex items-center gap-2">
                      <Upload className="w-5 h-5" />
                      Subir Comprobante de Transferencia
                    </h4>
                    <p className="text-sm text-yellow-800 dark:text-yellow-200 mb-3">
                      {t('jobPayment.uploadBinanceProof', 'Sube una captura de pantalla del comprobante de Binance en formato PNG o JPG.')}
                    </p>
                    <div className="space-y-2 mb-4">
                      <p className="text-xs text-yellow-700 dark:text-yellow-300 flex items-start gap-2">
                        <span className="font-semibold">📸</span>
                        <span>{t('jobPayment.proofClearHint', 'Asegúrate que se vea claramente el Transaction ID, monto y fecha.')}</span>
                      </p>
                      <p className="text-xs text-yellow-700 dark:text-yellow-300 flex items-start gap-2">
                        <span className="font-semibold">✅</span>
                        <span>{t('jobPayment.publishAfterApproval5', 'El trabajo se publicará una vez que se apruebe el pago (5-15 min).')}</span>
                      </p>
                    </div>

                    <div className="space-y-3">
                      <label className="block">
                        <input
                          type="file"
                          accept=".png,.jpg,.jpeg"
                          onChange={handleFileChange}
                          className="block w-full text-sm text-gray-900 dark:text-gray-100
                            file:mr-4 file:py-2 file:px-4
                            file:rounded-lg file:border-0
                            file:text-sm file:font-semibold
                            file:bg-yellow-600 file:text-white
                            hover:file:bg-yellow-700
                            file:cursor-pointer cursor-pointer"
                        />
                      </label>

                      {proofFile && (
                        <div className="p-3 bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700">
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2">
                              <FileText className="w-5 h-5 text-gray-600 dark:text-gray-400" />
                              <span className="text-sm font-medium text-gray-900 dark:text-white">
                                {proofFile.name}
                              </span>
                              <span className="text-xs text-gray-500">
                                ({(proofFile.size / 1024).toFixed(1)} KB)
                              </span>
                            </div>
                            <button
                              onClick={() => {
                                setProofFile(null);
                                setProofPreview(null);
                              }}
                              className="text-red-600 hover:text-red-700 text-sm"
                            >
                              Eliminar
                            </button>
                          </div>

                          {proofPreview && (
                            <div className="mt-3">
                              <img
                                src={proofPreview}
                                alt={t('common.preview', 'Preview')}
                                className="max-h-40 rounded border border-gray-300 dark:border-gray-600"
                              />
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

            </div>
          )}

          {/* Error Message */}
          {error && (
            <div className="p-6 bg-red-50 dark:bg-red-900/20 border-t border-red-200 dark:border-red-800">
              <p className="text-red-800 dark:text-red-300 text-sm">{error}</p>
            </div>
          )}

          {/* Actions */}
          <div className="p-6 bg-slate-50 dark:bg-slate-900/60 space-y-3">
            <Transicion mostrar={paymentMethod === 'bank_transfer' && !!avisoDeTransferencia}>
              <div role="alert" data-testid="aviso-de-transferencia" className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-900/20 dark:text-amber-100">
                <p className="font-semibold">{avisoDeTransferencia?.titulo}</p>
                <p className="mt-1">{avisoDeTransferencia?.texto}</p>
              </div>
            </Transicion>
            <button
              onClick={handlePayment}
              disabled={processing}
              className={`
                w-full flex items-center justify-center gap-2.5 rounded-2xl py-3.5 px-6 font-semibold text-white text-base
                transition-all duration-200 active:scale-[0.98] disabled:opacity-60 disabled:cursor-not-allowed
                bg-gradient-to-r from-sky-600 to-blue-600 hover:from-sky-500 hover:to-blue-500 shadow-lg shadow-sky-500/30 hover:shadow-sky-500/40
              `}
            >
              {processing ? (
                <>
                  <Loader2 className="w-5 h-5 animate-spin" />
                  {t('common.processing', 'Procesando...')}
                </>
              ) : (
                <>
                  <CreditCard className="w-5 h-5" />
                  Completar pago
                </>
              )}
            </button>
            {isBudgetIncrease ? (
              <button
                onClick={handleCancelBudgetChange}
                disabled={processing}
                className="w-full rounded-2xl py-3 px-6 font-medium text-sm text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors disabled:opacity-50"
              >
                {t('payments.cancelChange', 'Cancelar cambio')}
              </button>
            ) : (
              <div className="flex flex-col gap-2 sm:flex-row">
                <button type="button" onClick={pagarDespues} disabled={processing} className="flex-1 rounded-2xl border border-sky-600 py-3 px-4 text-sm font-semibold text-sky-700 transition-colors hover:bg-sky-50 disabled:opacity-50 dark:text-sky-300 dark:hover:bg-sky-900/20">
                  Pagar y publicar después
                </button>
                <button type="button" onClick={cancelarPublicacion} disabled={processing} className="flex-1 rounded-2xl py-3 px-4 text-sm font-medium text-red-700 transition-colors hover:bg-red-50 disabled:opacity-50 dark:text-red-300 dark:hover:bg-red-900/20">
                  Cancelar publicación
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {dialog}
    </>
  );
}
