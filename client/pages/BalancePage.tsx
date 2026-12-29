import { useEffect, useState } from "react";
import InfoIcono from "../components/ui/InfoIcono";
import { Link } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import { useTranslation } from "react-i18next";
import Pestanas from "../components/ui/Pestanas";
import { useAuth } from "../hooks/useAuth";
import { useEventoEnVivo, useRecargaJuntada } from "../hooks/useSocket";
import { POLITICAS } from "../../shared/constants/policies";
import {
  Wallet,
  TrendingUp,
  TrendingDown,
  RefreshCw,
  DollarSign,
  Gift,
  Settings as SettingsIcon,
  ArrowUpCircle,
  ArrowDownCircle,
  Loader2,
  CreditCard,
  Banknote,
  Building2,
} from "lucide-react";
import type { BalanceTransaction } from "@/types";
import { esAFavorPendiente, fechaDeLiquidacion } from "../../shared/pagos/aFavorPendiente";
import { cambiaElSaldo, descripcionDelMovimiento, estadoDelCobro } from '../../shared/pagos/cobroEnEspera';
import DesgloseDelCobroPlegable from '../components/DesgloseDelCobro';
import { esUnPagoConSaldo, textoDelSaldoAntesYDespues } from '../../shared/pagos/saldoDelPago';

export default function BalancePage() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [balance, setBalance] = useState(0);
  const [vinculado, setVinculado] = useState<{ libre: number; total: number; publicaciones: Array<{ jobId: string; titulo: string; monto: number }> }>({ libre: 0, total: 0, publicaciones: [] });
  const [reservado, setReservado] = useState(0);
  const [transactions, setTransactions] = useState<BalanceTransaction[]>([]);
  const [summary, setSummary] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<"all" | "refund" | "payment" | "bonus">("all");

  useEffect(() => {
    fetchBalanceData();
  }, []);

  // Un cobro, una devolución, un pago o un retiro que cambia (lo mueva quien lo mueva): el saldo y los movimientos se recalculan solos, sin tapar la pantalla.
  const recargarSaldo = useRecargaJuntada(() => fetchBalanceData(true));
  useEventoEnVivo(['balance:updated', 'withdrawal:updated', 'payment:updated', 'socket:reconectado'], recargarSaldo);

  const fetchBalanceData = async (silencioso = false) => {
    try {
      if (!silencioso) setLoading(true);
      const token = localStorage.getItem("token");

      // Fetch balance
      const balanceRes = await fetch("/api/balance", {
        headers: { Authorization: `Bearer ${token}` },
      });
      const balanceData = await balanceRes.json();
      if (balanceData.success) {
        // El servidor lo manda como texto («11500.00»): sin pasarlo a número, toLocaleString lo deja igual (observación E, regresión 006).
        setBalance(Number(balanceData.balance) || 0);
        setReservado(Number(balanceData.saldoReservadoEnRetiro) || 0);
        setVinculado({ libre: Number(balanceData.saldoLibre) || 0, total: Number(balanceData.saldoVinculado) || 0, publicaciones: balanceData.publicacionesVinculadas || [] });
      }

      // Fetch summary
      const summaryRes = await fetch("/api/balance/summary", {
        headers: { Authorization: `Bearer ${token}` },
      });
      const summaryData = await summaryRes.json();
      if (summaryData.success) {
        setSummary(summaryData.summary);
        setTransactions(summaryData.summary.recentTransactions || []);
      }
    } catch (error) {
      console.error("Error fetching balance data:", error);
    } finally {
      setLoading(false);
    }
  };

  const fetchTransactions = async (type?: string) => {
    try {
      const token = localStorage.getItem("token");
      const url = type && type !== "all"
        ? `/api/balance/transactions?type=${type}&limit=50`
        : `/api/balance/transactions?limit=50`;

      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (data.success) {
        setTransactions(data.transactions);
      }
    } catch (error) {
      console.error("Error fetching transactions:", error);
    }
  };

  const handleTabChange = (tab: typeof activeTab) => {
    setActiveTab(tab);
    fetchTransactions(tab === "all" ? undefined : tab);
  };

  const getTypeIcon = (type: string) => {
    switch (type) {
      case "refund":
        return <ArrowDownCircle className="h-5 w-5 text-green-500" />;
      case "payment":
        return <ArrowUpCircle className="h-5 w-5 text-red-500" />;
      case "bonus":
        return <Gift className="h-5 w-5 text-purple-500" />;
      case "adjustment":
        return <SettingsIcon className="h-5 w-5 text-blue-500" />;
      default:
        return <RefreshCw className="h-5 w-5 text-gray-500" />;
    }
  };

  const getTypeLabel = (type: string) => {
    const labels: Record<string, string> = {
      refund: t('balance.type.refund', 'Reembolso'),
      payment: t('balance.type.payment', 'Pago'),
      bonus: t('balance.type.bonus', 'Bonus'),
      adjustment: t('balance.type.adjustment', 'Ajuste'),
      withdrawal: t('balance.type.withdrawal', 'Retiro'),
    };
    return labels[type] || type;
  };

  const getTypeColor = (type: string) => {
    switch (type) {
      case "refund":
      case "bonus":
        return "bg-green-100 text-green-800 dark:bg-green-900/20 dark:text-green-400";
      case "payment":
        return "bg-red-100 text-red-800 dark:bg-red-900/20 dark:text-red-400";
      case "adjustment":
        return "bg-blue-100 text-blue-800 dark:bg-blue-900/20 dark:text-blue-400";
      default:
        return "bg-gray-100 text-gray-800 dark:bg-gray-900/20 dark:text-gray-400";
    }
  };

  // Get payment method icon based on card brand or payment type
  const getPaymentMethodIcon = (transaction: BalanceTransaction) => {
    const payment = transaction.relatedPayment;
    if (!payment || typeof payment === 'string') return null;

    const { cardBrand, paymentTypeId, paymentMethod } = payment;

    // Card brands
    if (cardBrand) {
      const brand = cardBrand.toLowerCase();
      if (brand.includes('visa')) {
        return (
          <div className="flex items-center gap-1.5">
            <div className="bg-blue-600 text-white text-[10px] font-bold px-1.5 py-0.5 rounded">VISA</div>
          </div>
        );
      }
      if (brand.includes('master')) {
        return (
          <div className="flex items-center gap-1.5">
            <div className="flex">
              <div className="w-4 h-4 bg-red-500 rounded-full -mr-1.5"></div>
              <div className="w-4 h-4 bg-yellow-500 rounded-full opacity-80"></div>
            </div>
          </div>
        );
      }
      if (brand.includes('amex') || brand.includes('american')) {
        return (
          <div className="flex items-center gap-1.5">
            <div className="bg-blue-800 text-white text-[10px] font-bold px-1.5 py-0.5 rounded">AMEX</div>
          </div>
        );
      }
      // Generic card
      return <CreditCard className="h-4 w-4 text-slate-500" />;
    }

    // Payment types
    if (paymentTypeId === 'bank_transfer' || paymentMethod === 'bank_transfer') {
      return <Building2 className="h-4 w-4 text-green-600" />;
    }
    if (paymentTypeId === 'account_money') {
      return <Wallet className="h-4 w-4 text-sky-500" />;
    }
    if (paymentTypeId === 'credit_card' || paymentTypeId === 'debit_card') {
      return <CreditCard className="h-4 w-4 text-slate-500" />;
    }

    return null;
  };

  // Get payment method label with last 4 digits
  const getPaymentMethodLabel = (transaction: BalanceTransaction) => {
    const payment = transaction.relatedPayment;
    if (!payment || typeof payment === 'string') return null;

    const { cardLastFourDigits, cardBrand, paymentTypeId, paymentMethod } = payment;

    if (cardLastFourDigits && cardBrand) {
      return `•••• ${cardLastFourDigits}`;
    }

    if (paymentTypeId === 'bank_transfer' || paymentMethod === 'bank_transfer') {
      return t('balance.bankTransfer', 'Transferencia');
    }
    if (paymentTypeId === 'account_money') {
      return t('balance.accountMoney', 'Dinero en cuenta');
    }

    return null;
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <Loader2 className="h-12 w-12 animate-spin text-sky-600" />
      </div>
    );
  }

  return (
    <>
      <Helmet>
        <title>{t('balance.pageTitle', 'Mi Saldo - DoApp')}</title>
      </Helmet>

      <div className="min-h-screen bg-slate-50 dark:bg-slate-900 py-8">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
          {/* Header */}
          <div className="mb-8">
            <h1 className="text-3xl font-bold text-slate-900 dark:text-white flex items-center gap-3">
              <Wallet className="h-8 w-8 text-sky-600" />
              {t('balance.title', 'Mi Saldo')}
              <InfoIcono ayuda="Mi saldo" className="ml-2" />
            </h1>
            <p className="mt-2 text-slate-600 dark:text-slate-400">
              {t('balance.subtitle', 'Administra tu saldo y revisa tu historial de transacciones')}
            </p>
          </div>

          {/* Balance Card */}
          <div className="bg-gradient-to-br from-sky-500 to-sky-600 rounded-xl p-8 text-white shadow-lg mb-8">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm font-medium opacity-90">{t('balance.availableBalance', 'Saldo Disponible')}</p>
                <p className="text-5xl font-bold mt-2">
                  ${(balance || 0).toLocaleString("es-AR")}
                </p>
                <p className="text-xs opacity-70 mt-1">ARS (Pesos Argentinos)</p>
                {reservado > 0 && (
                  <p className="mt-3 text-sm">${reservado.toLocaleString("es-AR")} reservados para un retiro ya aprobado: no se pueden usar en otra cosa.</p>
                )}
                {vinculado.total > 0 && (
                  <div className="mt-3 space-y-1 text-sm">
                    <p>Libre (ganado y otras devoluciones): <strong>${vinculado.libre.toLocaleString("es-AR")}</strong></p>
                    <p>Vinculado a publicaciones canceladas: <strong>${vinculado.total.toLocaleString("es-AR")}</strong></p>
                    <ul className="text-xs opacity-90 list-disc pl-5">
                      {vinculado.publicaciones.map((p) => (
                        <li key={p.jobId}>
                          <Link to={`/jobs/${p.jobId}`} className="underline">{p.titulo}</Link>: ${p.monto.toLocaleString("es-AR")}
                        </li>
                      ))}
                    </ul>
                    <p className="text-xs opacity-80">El saldo vinculado sirve para volver a publicar esas publicaciones. Si lo retirás, hay que pagarlas de nuevo.</p>
                  </div>
                )}
              </div>
              <div className="flex flex-col items-end gap-4">
                <button
                  onClick={() => fetchBalanceData()}
                  className="p-3 bg-white/20 hover:bg-white/30 rounded-lg transition-colors"
                  title={t('balance.refresh', 'Actualizar saldo')}
                >
                  <RefreshCw className="h-5 w-5" />
                </button>
                <div className="text-right">
                  <p className="text-sm opacity-90">{t('balance.user', 'User')}: {user?.name}</p>
                  <p className="text-xs opacity-70">ID: {user?.id?.slice(-8)}</p>
                </div>
              </div>
            </div>
          </div>

          {/* Summary Stats */}
          {summary && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 mb-8">
              <div className="bg-white dark:bg-slate-800 rounded-xl p-6 shadow-sm border border-slate-200 dark:border-slate-700">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm text-slate-600 dark:text-slate-400">{t('balance.totalRefundsHistoric', 'Devuelto en total')}</p>
                    <p className="text-2xl font-bold text-green-600 dark:text-green-400 mt-1">
                      ${Number(summary.totalRefunds).toLocaleString("es-AR")}
                    </p>
                    {/* No es el saldo: es todo lo que se devolvió desde el principio, aunque ya se haya usado para pagar o retirar. Se confundía con el saldo. */}
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      {t('balance.totalRefundsHelp', 'Suma de todo lo que se te devolvió desde el principio, incluso lo que ya usaste. No es tu saldo.')}
                    </p>
                  </div>
                  <TrendingDown className="h-10 w-10 text-green-500 opacity-20" />
                </div>
              </div>

              <div className="bg-white dark:bg-slate-800 rounded-xl p-6 shadow-sm border border-slate-200 dark:border-slate-700">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm text-slate-600 dark:text-slate-400">{t('balance.totalPayments', 'Pagos Totales')}</p>
                    <p className="text-2xl font-bold text-red-600 dark:text-red-400 mt-1">
                      ${summary.totalPayments.toLocaleString("es-AR")}
                    </p>
                  </div>
                  <TrendingUp className="h-10 w-10 text-red-500 opacity-20" />
                </div>
              </div>

              <div className="bg-white dark:bg-slate-800 rounded-xl p-6 shadow-sm border border-slate-200 dark:border-slate-700">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm text-slate-600 dark:text-slate-400">{t('balance.totalBonuses', 'Bonus Recibidos')}</p>
                    <p className="text-2xl font-bold text-purple-600 dark:text-purple-400 mt-1">
                      ${summary.totalBonuses.toLocaleString("es-AR")}
                    </p>
                  </div>
                  <Gift className="h-10 w-10 text-purple-500 opacity-20" />
                </div>
              </div>

              <div className="bg-white dark:bg-slate-800 rounded-xl p-6 shadow-sm border border-slate-200 dark:border-slate-700">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm text-slate-600 dark:text-slate-400">{t('balance.transactions', 'Transacciones')}</p>
                    <p className="text-2xl font-bold text-slate-900 dark:text-white mt-1">
                      {summary.transactionCount}
                    </p>
                  </div>
                  <DollarSign className="h-10 w-10 text-slate-500 opacity-20" />
                </div>
              </div>
            </div>
          )}

          {/* Tabs */}
          <Pestanas
            className="mb-4"
            ariaLabel="Tipo de movimientos"
            valor={activeTab}
            onCambiar={handleTabChange}
            opciones={[
              { id: "all" as const, texto: t('common.all', 'Todas') },
              { id: "refund" as const, texto: t('balance.type.refund', 'Reembolsos') },
              { id: "payment" as const, texto: t('balance.type.payment', 'Pagos') },
              { id: "bonus" as const, texto: t('balance.type.bonus', 'Bonus') },
            ]}
          />

          <div className="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-slate-200 dark:border-slate-700 overflow-hidden">

            {/* Transactions List */}
            <div className="p-6">
              {transactions.length === 0 ? (
                <div className="text-center py-12">
                  <Wallet className="h-16 w-16 text-slate-300 dark:text-slate-600 mx-auto mb-4" />
                  <p className="text-slate-600 dark:text-slate-400">
                    {t('balance.noTransactions', 'Tus movimientos van a aparecer acá')}
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  {transactions.map((transaction) => (
                    <div
                      key={transaction.id}
                      className="flex items-center justify-between p-4 rounded-lg bg-slate-50 dark:bg-slate-900/50 hover:bg-slate-100 dark:hover:bg-slate-900 transition-colors"
                    >
                      <div className="flex items-center gap-4 flex-1">
                        <div className="p-2 bg-white dark:bg-slate-800 rounded-lg">
                          {getTypeIcon(transaction.type)}
                        </div>
                        <div className="flex-1">
                          <p className="font-medium text-slate-900 dark:text-white">
                            {descripcionDelMovimiento(transaction as any)}
                          </p>
                          <div className="flex items-center gap-2 mt-1 flex-wrap">
                            {estadoDelCobro(transaction as any) ? (
                              <span data-testid="estado-del-cobro" className={`px-2 py-0.5 rounded text-xs font-medium ${estadoDelCobro(transaction as any)!.clave === 'pendiente' ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200' : estadoDelCobro(transaction as any)!.clave === 'a_liquidar' ? 'bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-200' : 'bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-200'}`}>
                                {estadoDelCobro(transaction as any)!.rotulo}
                              </span>
                            ) : (
                              <span className={`px-2 py-0.5 rounded text-xs font-medium ${getTypeColor(transaction.type)}`}>
                                {getTypeLabel(transaction.type)}
                              </span>
                            )}
                            {(transaction as any).relatedContractId && (
                              <Link to={`/contracts/${(transaction as any).relatedContractId}`} className="text-xs font-medium text-sky-700 hover:underline dark:text-sky-300">Ver contrato</Link>
                            )}
                            {/* A favor pendiente: figura acá pero todavía no sumó al saldo (el pago original sigue en Mercado Pago). */}
                            {esAFavorPendiente(transaction) && (
                              <span className="px-2 py-0.5 rounded text-xs font-medium bg-sky-100 dark:bg-sky-900/40 text-sky-700 dark:text-sky-300">
                                {t('balance.pendingBadge', 'A favor pendiente')}
                                {transaction.metadata?.disponibleDesde ? ` · ${t('balance.pendingSince', 'pasa a tu saldo el')} ${fechaDeLiquidacion(String(transaction.metadata.disponibleDesde))}` : ''}
                              </span>
                            )}
                            {/* Payment method badge */}
                            {getPaymentMethodIcon(transaction) && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-300">
                                {getPaymentMethodIcon(transaction)}
                                {getPaymentMethodLabel(transaction) && (
                                  <span className="font-mono">{getPaymentMethodLabel(transaction)}</span>
                                )}
                              </span>
                            )}
                            <span className="text-xs text-slate-500 dark:text-slate-400">
                              {new Date(transaction.createdAt).toLocaleDateString("es-AR", {
                                day: "numeric",
                                month: "short",
                                year: "numeric",
                                hour: "2-digit",
                                minute: "2-digit",
                              })}
                            </span>
                          </div>
                          {/* De dónde sale el monto de un cobro por un trabajo (hallazgo 21 del informe UX). */}
                          <DesgloseDelCobroPlegable desglose={(transaction as any).desglose} />
                        </div>
                      </div>
                      <div className="text-right">
                        <p
                          className={`text-xl font-bold ${
                            esAFavorPendiente(transaction)
                              ? "text-sky-600 dark:text-sky-400"
                              : estadoDelCobro(transaction as any)?.clave === 'pendiente'
                                ? "text-amber-600 dark:text-amber-400"
                              : transaction.amount >= 0
                                ? "text-green-600 dark:text-green-400"
                                : "text-red-600 dark:text-red-400"
                          }`}
                        >
                          {transaction.amount >= 0 ? "+" : ""}${Math.abs(transaction.amount).toLocaleString("es-AR")}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1" data-testid="saldo-del-movimiento">
                          {esAFavorPendiente(transaction)
                            ? t('balance.notBalanceYet', 'Pasa a saldo cuando se libere')
                            // El saldo se muestra solo en lo que lo cambió: en un cobro pendiente sería una suma que todavía no existe.
                            // Un pago hecho con el saldo dice el de ANTES y el de DESPUÉS (pedido del dueño, 2026-12-05).
                            : cambiaElSaldo(transaction as any)
                              ? esUnPagoConSaldo(transaction.metadata)
                                ? textoDelSaldoAntesYDespues(Number(transaction.balanceBefore), Number(transaction.balanceAfter))
                                : `${t('balance.balanceLabel', 'Saldo')}: $${Number(transaction.balanceAfter).toLocaleString("es-AR")}`
                              : ''}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Info Boxes */}
          <div className="mt-8 space-y-4">
            <div className="bg-sky-50 dark:bg-sky-900/20 border border-sky-200 dark:border-sky-800 rounded-xl p-6">
              <h3 className="font-semibold text-sky-900 dark:text-sky-100 mb-2 flex items-center gap-2">
                <SettingsIcon className="h-5 w-5" />
                {t('balance.whatIsBalance', '¿Qué es el saldo a favor?')}
              </h3>
              <p className="text-sm text-sky-800 dark:text-sky-300">
                {t('balance.whatIsBalanceDesc', 'Tu saldo a favor se genera cuando reduces el precio de un contrato o cuando recibes reembolsos. Puedes usar este saldo para aumentar el precio de contratos futuros sin necesidad de realizar un nuevo pago.')}
              </p>
            </div>

            <div className="bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800 rounded-xl p-6">
              <h3 className="font-semibold text-green-900 dark:text-green-100 mb-2 flex items-center gap-2">
                <Banknote className="h-5 w-5" />
                {t('balance.fastPayments', 'Cuándo cobrás un trabajo')}
              </h3>
              <p className="text-sm text-green-800 dark:text-green-300">
                {t('balance.fastPaymentsDesc', 'El cobro de un trabajo entra a tu saldo de DOAPP cuando termina y se liquida cuando pasan los {{dias}} días de reclamo (o cuando Mercado Pago libera el dinero del cliente, si es después). En cada contrato ves la fecha exacta; desde ese día lo usás o lo retirás. Recibís el precio completo: la comisión y el costo de procesamiento los paga el cliente.', { dias: POLITICAS.DIAS_PARA_DISPUTAR })}
              </p>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
