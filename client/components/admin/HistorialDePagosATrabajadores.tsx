import { useEffect, useState } from "react";
import { Loader2, ExternalLink, DollarSign, CreditCard, CheckCircle, Banknote, Search } from "lucide-react";
import { getImageUrl } from "@/utils/imageUrl";

/**
 * Spec 009: lo que el equipo les pagó a mano a los trabajadores ANTES de 009 («Marcar como pagado»). Es plata que salió, así que vive en Retiros,
 * de solo lectura: los cobros nuevos entran al saldo y salen con un retiro. Lee `GET /api/admin/pending-payments/completed/list`, la única ruta
 * del camino viejo que sigue viva.
 */
interface CompletedPayment {
  contractId: string;
  rowNumber: number;
  jobId: string;
  jobTitle: string;
  clientName: string;
  clientEmail: string;
  workerName: string;
  workerEmail: string;
  bankName: string;
  cbu: string;
  grossAmount: number;
  commission: number;
  netAmount: number;
  paymentProofUrl?: string;
  paymentAdminNotes?: string;
  processedBy: string;
  processedByEmail?: string;
  processedAt: string;
  completedAt: string;
}

interface CompletedSummary {
  totalPayments: number;
  totalGrossAmount: number;
  totalCommission: number;
  totalNetPaid: number;
}

export default function HistorialDePagosATrabajadores() {
  const [completedPayments, setCompletedPayments] = useState<CompletedPayment[]>([]);
  const [completedSummary, setCompletedSummary] = useState<CompletedSummary | null>(null);
  const [completedLoading, setCompletedLoading] = useState(false);
  const [completedPeriod, setCompletedPeriod] = useState("monthly");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("desc");
  const [searchQuery, setSearchQuery] = useState("");

  useEffect(() => {
    let vigente = true;
    (async () => {
      try {
        setCompletedLoading(true);
        const token = localStorage.getItem("token");
        const response = await fetch(
          `/api/admin/pending-payments/completed/list?period=${completedPeriod}&sortBy=paymentProcessedAt&sortOrder=${sortOrder}`,
          { headers: { Authorization: `Bearer ${token}` } },
        );
        const data = await response.json();
        if (vigente && data.success) {
          setCompletedPayments(data.data || []);
          setCompletedSummary(data.summary || null);
        }
      } catch (error) {
        console.error("Error loading completed payments:", error);
      } finally {
        if (vigente) setCompletedLoading(false);
      }
    })();
    return () => { vigente = false; };
  }, [completedPeriod, sortOrder]);

  const matchesQuery = (item: unknown): boolean => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    try {
      return JSON.stringify(item).toLowerCase().includes(q);
    } catch {
      return true;
    }
  };

  return (
    <div className="space-y-4" data-testid="historial-pagos-a-trabajadores">
      <div className="relative max-w-md">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Buscar por trabajo, trabajador, CBU..."
          className="w-full pl-9 pr-3 py-2 rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-900 dark:text-white text-sm focus:ring-2 focus:ring-sky-500 focus:border-transparent"
        />
      </div>
    {/* Filters for Completed */}
    <div className="bg-white dark:bg-gray-800 rounded-lg shadow p-4">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div>
          <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
            Período
          </label>
          <select
            value={completedPeriod}
            onChange={(e) => setCompletedPeriod(e.target.value)}
            className="w-full px-4 py-2 bg-gray-50 dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-sky-500 text-gray-900 dark:text-white"
          >
            <option value="daily">Hoy</option>
            <option value="weekly">Esta Semana</option>
            <option value="monthly">Este Mes</option>
            <option value="all">Todo el historial</option>
          </select>
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
            Orden
          </label>
          <select
            value={sortOrder}
            onChange={(e) => setSortOrder(e.target.value as "asc" | "desc")}
            className="w-full px-4 py-2 bg-gray-50 dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-sky-500 text-gray-900 dark:text-white"
          >
            <option value="desc">Más reciente</option>
            <option value="asc">Más antiguo</option>
          </select>
        </div>
      </div>
    </div>

    {/* Completed Summary Stats */}
    {completedSummary && (
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-gray-800 rounded-lg shadow p-4">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-green-100 dark:bg-green-900/30 rounded-lg">
              <CheckCircle className="h-5 w-5 text-green-600 dark:text-green-400" />
            </div>
            <div>
              <div className="text-sm text-gray-600 dark:text-gray-400">Pagos Realizados</div>
              <div className="text-2xl font-bold text-gray-900 dark:text-white">
                {completedSummary.totalPayments}
              </div>
            </div>
          </div>
        </div>
        <div className="bg-white dark:bg-gray-800 rounded-lg shadow p-4">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-blue-100 dark:bg-blue-900/30 rounded-lg">
              <DollarSign className="h-5 w-5 text-blue-600 dark:text-blue-400" />
            </div>
            <div>
              <div className="text-sm text-gray-600 dark:text-gray-400">Total Bruto</div>
              <div className="text-2xl font-bold text-gray-900 dark:text-white">
                ${completedSummary.totalGrossAmount.toLocaleString('es-AR')}
              </div>
            </div>
          </div>
        </div>
        <div className="bg-white dark:bg-gray-800 rounded-lg shadow p-4">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-purple-100 dark:bg-purple-900/30 rounded-lg">
              <CreditCard className="h-5 w-5 text-purple-600 dark:text-purple-400" />
            </div>
            <div>
              <div className="text-sm text-gray-600 dark:text-gray-400">Comisiones</div>
              <div className="text-2xl font-bold text-gray-900 dark:text-white">
                ${completedSummary.totalCommission.toLocaleString('es-AR')}
              </div>
            </div>
          </div>
        </div>
        <div className="bg-white dark:bg-gray-800 rounded-lg shadow p-4">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-emerald-100 dark:bg-emerald-900/30 rounded-lg">
              <Banknote className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
            </div>
            <div>
              <div className="text-sm text-gray-600 dark:text-gray-400">Total Pagado</div>
              <div className="text-2xl font-bold text-emerald-600 dark:text-emerald-400">
                ${completedSummary.totalNetPaid.toLocaleString('es-AR')}
              </div>
            </div>
          </div>
        </div>
      </div>
    )}

    {/* Completed Payments Table */}
    {completedLoading ? (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="h-12 w-12 animate-spin text-sky-500" />
      </div>
    ) : (
      <div className="bg-white dark:bg-gray-800 rounded-lg shadow overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="bg-gray-50 dark:bg-gray-700">
              <tr>
                <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                  #
                </th>
                <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                  Trabajo
                </th>
                <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                  Trabajador
                </th>
                <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                  Banco / CBU
                </th>
                <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                  Monto
                </th>
                <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                  Procesado por
                </th>
                <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                  Fecha Pago
                </th>
                <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                  Comprobante
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200 dark:divide-gray-700">
              {completedPayments.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-gray-500 dark:text-gray-400">
                    No hay pagos completados en este período
                  </td>
                </tr>
              ) : (
                completedPayments.filter(matchesQuery).map((payment) => (
                  <tr key={payment.contractId} className="hover:bg-gray-50 dark:hover:bg-gray-700/50">
                    <td className="px-4 py-4 text-sm font-medium text-gray-900 dark:text-white">
                      {payment.rowNumber}
                    </td>
                    <td className="px-4 py-4">
                      <div className="text-sm font-medium text-gray-900 dark:text-white">
                        {payment.jobTitle}
                      </div>
                      <div className="text-xs text-gray-500 dark:text-gray-400">
                        {payment.clientName}
                      </div>
                    </td>
                    <td className="px-4 py-4">
                      <div className="text-sm text-gray-900 dark:text-white">
                        {payment.workerName}
                      </div>
                      <div className="text-xs text-gray-500 dark:text-gray-400">
                        {payment.workerEmail}
                      </div>
                    </td>
                    <td className="px-4 py-4">
                      <div className="text-xs text-gray-900 dark:text-white">
                        {payment.bankName}
                      </div>
                      <div className="text-xs text-gray-500 dark:text-gray-400 font-mono">
                        {payment.cbu !== 'N/A' ? `…${payment.cbu.slice(-4)}` : 'N/A'}
                      </div>
                    </td>
                    <td className="px-4 py-4">
                      <div className="text-sm font-medium text-green-600 dark:text-green-400">
                        ${payment.netAmount.toLocaleString('es-AR')}
                      </div>
                      <div className="text-xs text-gray-500 dark:text-gray-400">
                        Com: ${payment.commission.toLocaleString('es-AR')}
                      </div>
                    </td>
                    <td className="px-4 py-4">
                      <div className="text-sm text-gray-900 dark:text-white">
                        {payment.processedBy}
                      </div>
                    </td>
                    <td className="px-4 py-4">
                      <div className="text-sm text-gray-900 dark:text-white">
                        {payment.processedAt ? new Date(payment.processedAt).toLocaleDateString("es-AR") : '-'}
                      </div>
                      <div className="text-xs text-gray-500 dark:text-gray-400">
                        {payment.processedAt ? new Date(payment.processedAt).toLocaleTimeString("es-AR", { hour: '2-digit', minute: '2-digit' }) : ''}
                      </div>
                    </td>
                    <td className="px-4 py-4">
                      {payment.paymentProofUrl ? (
                        <a
                          href={getImageUrl(payment.paymentProofUrl)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-sm text-sky-600 hover:text-sky-700 dark:text-sky-400"
                        >
                          <ExternalLink className="h-4 w-4" />
                          Ver
                        </a>
                      ) : (
                        <span className="text-xs text-gray-400">Sin comprobante</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    )}
    </div>
  );
}
