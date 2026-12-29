import { BalanceTransaction, WithdrawalRequest, ApiResponse } from '../types';
import { get, post } from './api';
import type { RedDeBinance } from '../utils/retiroDelSaldo';
import type { AFavorPendienteItem, CobroPendiente } from '../../shared/pagos/aFavorPendiente';

/**
 * Servicio para gestión de balance y retiros
 */

interface BalanceData {
  balance: number;
  pendingBalance: number;
  availableBalance: number;
  /** Lo que se puede retirar ahora (el resto ya está en el saldo de DOAPP pero Mercado Pago todavía no liberó ese pago). */
  disponibleParaRetirar?: number;
  enLiberacion?: number;
  proximaLiberacion?: string | null;
  /** A favor PENDIENTE de liquidar: todavía no está en el saldo (Mercado Pago no liberó el pago original). */
  aFavorPendiente?: number;
  proximaLiquidacion?: string | null;
  /** Cada cosa a favor pendiente, con su motivo y la fecha en que pasa al saldo. */
  aFavorPendienteDetalle?: AFavorPendienteItem[];
  /** Una tarjeta por cada cobro pendiente (a favor pendiente, en liberación o cobro de un trabajo), con su contrato y su trabajo. */
  cobrosPendientes?: CobroPendiente[];
  /** Spec 009 (R13/R14): el saldo frenado por una disputa o un reporte abierto sobre la persona; mientras tanto no se usa ni se retira. */
  frenadoPorConducta?: { disputas: number; reportes: number; message: string } | null;
  /** Spec 009: lo cobrado que se liquida más adelante, con su fecha. */
  aLiquidar?: Array<{ monto: number; contrato: { id: string; titulo: string } | null; liquidaEl: string }>;
  /** La cuenta guardada en el perfil (el CBU enmascarado) y, si se cambió hace poco, el enfriamiento que falta. */
  cuentaDelPerfil?: { etiqueta: string; accountHolder: string; bankName: string } | null;
  enfriamientoDelPerfil?: { motivo: string; horasFaltantes?: number } | null;
}

interface BalanceSummary {
  totalEarned: number;
  totalWithdrawn: number;
  currentBalance: number;
  pendingWithdrawals: number;
}

/**
 * Obtener balance del usuario
 */
export async function getBalance(): Promise<ApiResponse<BalanceData>> {
  return get<BalanceData>('/balance');
}

/**
 * Obtener transacciones de balance
 */
export async function getTransactions(): Promise<ApiResponse<{ transactions: BalanceTransaction[] }>> {
  return get<{ transactions: BalanceTransaction[] }>('/balance/transactions');
}

/**
 * Obtener resumen de balance
 */
export async function getBalanceSummary(): Promise<ApiResponse<BalanceSummary>> {
  return get<BalanceSummary>('/balance/summary');
}

/**
 * Solicitar retiro
 */
/**
 * Pide el retiro del saldo (spec 009). El cuerpo lo arma `cuerpoDelRetiro` (utils/retiroDelSaldo): sin cuenta va a la del perfil, `bankingInfo` es
 * una cuenta nueva y `destinoBinance` es Binance. Un 409 `requiereConfirmacion` trae los números para confirmar y se reenvía con
 * `aceptaCostoPasarela: true`.
 */
export async function requestWithdrawal(cuerpo: Record<string, unknown>): Promise<ApiResponse<{ withdrawal: WithdrawalRequest }>> {
  return post<{ withdrawal: WithdrawalRequest }>('/balance/withdraw', cuerpo);
}

/** Las redes de Binance con su comisión de ahora (la consulta el servidor a Binance; si no contesta, no hay retiro a Binance). */
export async function getRedesDeBinance(): Promise<ApiResponse<unknown> & { redes?: RedDeBinance[] }> {
  return get('/balance/withdraw/binance') as any;
}

/**
 * Obtener historial de retiros
 */
export async function getWithdrawals(): Promise<ApiResponse<{ withdrawals: WithdrawalRequest[] }>> {
  return get<{ withdrawals: WithdrawalRequest[] }>('/balance/withdrawals');
}
