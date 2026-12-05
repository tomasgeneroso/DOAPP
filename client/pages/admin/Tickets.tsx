import { useCambiosDeAdministracion } from "../../hooks/useSocket";
import { useEffect, useState, useCallback } from "react";
import { useTranslation } from 'react-i18next';
import { Link } from "react-router-dom";
import { adminApi } from "@/lib/adminApi";
import { useSocket } from "@/hooks/useSocket";
import type { Ticket } from "@/types/admin";
import { resumenDeTickets } from "../../../shared/tickets/estadosDelTicket";
import { Plus, Search, ArrowUpDown, ArrowUp, ArrowDown, Wifi, WifiOff, Bell, Inbox, Clock, CheckCircle, XCircle } from "lucide-react";

type SortField = 'subject' | 'category' | 'priority' | 'status' | 'date' | 'user';
type SortDirection = 'asc' | 'desc' | null;

export default function AdminTickets() {
  const { isConnected, registerAdminTicketCreatedHandler, registerAdminTicketUpdatedHandler } = useSocket();
  const { t } = useTranslation();
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [priorityFilter, setPriorityFilter] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  // Totals across every ticket, sent by the server (see the route for why).
  const [stats, setStats] = useState<Record<string, number>>({});
  const resumen = resumenDeTickets(stats);
  const [dateTo, setDateTo] = useState("");
  const [page, setPage] = useState(1);
  const [sortField, setSortField] = useState<SortField | null>(null);
  const [sortDirection, setSortDirection] = useState<SortDirection>(null);
  const [realtimeAlert, setRealtimeAlert] = useState<string | null>(null);

  // Real-time handlers
  const handleNewTicket = useCallback((data: any) => {
    setRealtimeAlert(`Nuevo ticket: ${data.ticket?.subject || 'Sin asunto'}`);
    setTickets(prev => [data.ticket, ...prev]);
    setTimeout(() => setRealtimeAlert(null), 5000);
  }, []);

  const handleTicketUpdated = useCallback((data: any) => {
    setRealtimeAlert(`Ticket actualizado: ${data.ticket?.subject || 'Sin asunto'}`);
    setTickets(prev =>
      prev.map(t => (t.id === data.ticket?.id || t.id === data.ticket?.id) ? { ...t, ...data.ticket } : t)
    );
    setTimeout(() => setRealtimeAlert(null), 5000);
  }, []);

  useEffect(() => {
    const bajas = [registerAdminTicketCreatedHandler(handleNewTicket), registerAdminTicketUpdatedHandler(handleTicketUpdated)];
    return () => bajas.forEach((baja) => baja());
  }, [registerAdminTicketCreatedHandler, registerAdminTicketUpdatedHandler, handleNewTicket, handleTicketUpdated]);

  useEffect(() => {
    loadTickets();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, search, statusFilter, categoryFilter, priorityFilter, dateFrom, dateTo]);

  const loadTickets = async () => {
    try {
      const params: Record<string, string> = {
        page: page.toString(),
        limit: "20",
      };
      if (search) params.search = search;
      if (statusFilter) params.status = statusFilter;
      if (categoryFilter) params.category = categoryFilter;
      if (priorityFilter) params.priority = priorityFilter;
      // Dates go to the server too: filtering them here only ever narrowed the
      // 20 tickets of the current page.
      if (dateFrom) params.dateFrom = dateFrom;
      if (dateTo) params.dateTo = dateTo;

      const res = await adminApi.tickets.list(params);
      if (res.success && res.data) {
        setTickets(res.data);
        setStats((res as any).stats || {});
      }
    } catch (error) {
      console.error("Error loading tickets:", error);
    } finally {
      setLoading(false);
    }
  };

  // Tiempo real (regla del dueño, 2026-11-09): todo el panel de administración se actualiza solo cuando algo cambia, lo haga quien lo haga.
  useCambiosDeAdministracion(['ticket'], () => { void loadTickets(); });

  const getPriorityColor = (priority: string) => {
    switch (priority) {
      case "urgent":
        return "bg-red-100 text-red-800";
      case "high":
        return "bg-orange-100 text-orange-800";
      case "medium":
        return "bg-yellow-100 text-yellow-800";
      default:
        return "bg-gray-100 text-gray-800";
    }
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case "open":
        return "bg-blue-100 text-blue-800";
      case "assigned":
        return "bg-purple-100 text-purple-800";
      case "in_progress":
        return "bg-yellow-100 text-yellow-800";
      case "resolved":
        return "bg-green-100 text-green-800";
      case "closed":
        return "bg-gray-100 text-gray-800";
      default:
        return "bg-gray-100 text-gray-800";
    }
  };

  const handleSort = (field: SortField) => {
    let newDirection: SortDirection = 'asc';

    if (sortField === field) {
      if (sortDirection === 'asc') {
        newDirection = 'desc';
      } else if (sortDirection === 'desc') {
        newDirection = null;
      }
    }

    setSortField(newDirection === null ? null : field);
    setSortDirection(newDirection);
  };

  const getPriorityOrder = (priority: string): number => {
    const order: Record<string, number> = {
      'urgent': 4,
      'high': 3,
      'medium': 2,
      'low': 1
    };
    return order[priority] || 0;
  };

  const getStatusOrder = (status: string): number => {
    const order: Record<string, number> = {
      'open': 1,
      'assigned': 2,
      'in_progress': 3,
      'resolved': 4,
      'closed': 5
    };
    return order[status] || 0;
  };

  // The server applies search and date range now, so the received page is
  // already the result set. Sorting below still runs on it.
  const getFilteredTickets = () => tickets;

  const getSortedTickets = () => {
    const filtered = getFilteredTickets();
    if (!sortField || !sortDirection) return filtered;

    return [...filtered].sort((a, b) => {
      let comparison = 0;

      switch (sortField) {
        case 'subject':
          comparison = a.subject.localeCompare(b.subject, 'es');
          break;
        case 'user':
          comparison = (a.creator?.name || '').localeCompare(b.creator?.name || '', 'es');
          break;
        case 'category':
          comparison = a.category.localeCompare(b.category, 'es');
          break;
        case 'priority':
          comparison = getPriorityOrder(a.priority) - getPriorityOrder(b.priority);
          break;
        case 'status':
          comparison = getStatusOrder(a.status) - getStatusOrder(b.status);
          break;
        case 'date':
          comparison = new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
          break;
      }

      return sortDirection === 'asc' ? comparison : -comparison;
    });
  };

  const SortIcon = ({ field }: { field: SortField }) => {
    if (sortField !== field) {
      return <ArrowUpDown className="w-4 h-4 opacity-40" />;
    }
    return sortDirection === 'asc'
      ? <ArrowUp className="w-4 h-4" />
      : <ArrowDown className="w-4 h-4" />;
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-sky-600"></div>
      </div>
    );
  }

  return (
    <div>
      {/* Real-time Alert */}
      {realtimeAlert && (
        <div className="mb-4 p-4 bg-yellow-100 dark:bg-yellow-900/30 border border-yellow-200 dark:border-yellow-800 rounded-lg flex items-center gap-3 animate-pulse">
          <Bell className="h-5 w-5 text-yellow-600 dark:text-yellow-400" />
          <span className="text-yellow-800 dark:text-yellow-200 font-medium">{realtimeAlert}</span>
        </div>
      )}

      <div className="mb-8 flex justify-between items-start">
        <div>
          <div className="flex items-center gap-3 mb-2">
            <h1 className="text-3xl font-bold text-gray-900 dark:text-white">Tickets de Soporte</h1>
            <span className={`flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium ${
              isConnected
                ? 'bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400'
                : 'bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-400'
            }`}>
              {isConnected ? <Wifi className="h-3 w-3" /> : <WifiOff className="h-3 w-3" />}
              {isConnected ? 'Live' : 'Offline'}
            </span>
          </div>
          <p className="text-gray-600 dark:text-gray-400">
            Gestiona consultas y problemas de usuarios. Los usuarios crean tickets desde su panel.
          </p>
        </div>
        <Link
          to="/admin/tickets/create"
          className="flex items-center gap-2 px-4 py-2 bg-sky-600 hover:bg-sky-700 text-white rounded-lg transition shadow-md hover:shadow-lg"
        >
          <Plus className="h-5 w-5" />
          Crear Ticket
        </Link>
      </div>

      {/* Stats cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        {[
          // Cada tarjeta cuenta y filtra por el MISMO grupo de estados (shared/tickets/estadosDelTicket.ts): un ticket cerrado es un ticket resuelto.
          { label: "Abiertos", status: "open", value: resumen.abiertos, icon: Inbox, color: "text-blue-600 dark:text-blue-400", bg: "bg-blue-50 dark:bg-blue-900/20", onClick: () => setStatusFilter("open") },
          { label: "En curso", status: "en_curso", value: resumen.enCurso, icon: Clock, color: "text-yellow-600 dark:text-yellow-400", bg: "bg-yellow-50 dark:bg-yellow-900/20", onClick: () => setStatusFilter("en_curso") },
          { label: "Esperando respuesta", status: "esperando", value: resumen.esperando, icon: XCircle, color: "text-slate-500 dark:text-slate-400", bg: "bg-slate-50 dark:bg-slate-700/30", onClick: () => setStatusFilter("esperando") },
          { label: "Resueltos (con los cerrados)", status: "terminados", value: resumen.resueltos, icon: CheckCircle, color: "text-green-600 dark:text-green-400", bg: "bg-green-50 dark:bg-green-900/20", onClick: () => setStatusFilter("terminados") },
        ].map(card => (
          <button
            key={card.label}
            onClick={card.onClick}
            className={`${card.bg} rounded-xl p-4 text-left border cursor-pointer transform hover:scale-105 hover:shadow-lg transition-all duration-200 ${statusFilter === card.status ? "border-slate-400 dark:border-slate-500 ring-2 ring-slate-400/60" : "border-transparent hover:border-slate-200 dark:hover:border-slate-700"}`}
          >
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">{card.label}</span>
              <card.icon className={`h-4 w-4 ${card.color}`} />
            </div>
            <p className={`text-2xl font-bold ${card.color}`}>{card.value}</p>
          </button>
        ))}
      </div>

      {/* Filters */}
      <div className="mb-6 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-6 gap-3">
        <div className="relative lg:col-span-2">
          <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-gray-400" />
          <input
            type="text"
            placeholder="Buscar por ID, número o asunto..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-9 pr-4 py-2 bg-white dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-sky-500 focus:border-transparent text-sm text-gray-900 dark:text-white placeholder-gray-400"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3 py-2 bg-white dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-sky-500 focus:border-transparent text-sm text-gray-900 dark:text-white"
        >
          <option value="">Todos los estados</option>
          <option value="open">Abiertos</option>
          <option value="en_curso">En curso (asignados y en progreso)</option>
          <option value="esperando">Esperando respuesta</option>
          <option value="terminados">Resueltos y cerrados</option>
          <option value="assigned">Solo asignados</option>
          <option value="in_progress">Solo en progreso</option>
          <option value="resolved">Solo resueltos</option>
          <option value="closed">Solo cerrados</option>
        </select>
        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="px-3 py-2 bg-white dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-sky-500 focus:border-transparent text-sm text-gray-900 dark:text-white"
        >
          <option value="">Todas las categorías</option>
          <option value="bug">Bug</option>
          <option value="feature">Feature</option>
          <option value="support">Soporte</option>
          <option value="report_user">Denuncia usuario</option>
          <option value="report_contract">Denuncia contrato</option>
          <option value="payment">Pago</option>
          <option value="other">Otro</option>
        </select>
        <div className="flex items-center gap-1.5 min-w-0 lg:col-span-2">
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            className="flex-1 min-w-0 px-2 py-2 bg-white dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-sky-500 focus:border-transparent text-xs text-gray-900 dark:text-white"
          />
          <span className="text-gray-400 shrink-0">—</span>
          <input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            className="flex-1 min-w-0 px-2 py-2 bg-white dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-sky-500 focus:border-transparent text-xs text-gray-900 dark:text-white"
          />
        </div>
      </div>

      {/* Priority filter (chips like the dispute priority distribution) */}
      <div className="flex flex-wrap items-center gap-2 mb-6">
        <span className="text-xs font-medium text-slate-500 dark:text-slate-400 mr-1">Prioridad:</span>
        {([
          { key: "", label: "Todas", cls: "text-slate-700 dark:text-slate-300" },
          { key: "urgent", label: "Urgente", cls: "text-red-700 dark:text-red-300" },
          { key: "high", label: "Alta", cls: "text-orange-700 dark:text-orange-300" },
          { key: "medium", label: "Media", cls: "text-blue-700 dark:text-blue-300" },
          { key: "low", label: "Baja", cls: "text-slate-600 dark:text-slate-400" },
        ] as const).map((p) => {
          const count = p.key ? tickets.filter((tk) => (tk as any).priority === p.key).length : tickets.length;
          const active = priorityFilter === p.key;
          return (
            <button
              key={p.key || "all"}
              onClick={() => setPriorityFilter(p.key)}
              className={`px-3 py-1.5 rounded-full text-sm font-medium border transition-all ${
                active
                  ? "border-sky-500 ring-2 ring-sky-400/50 bg-sky-50 dark:bg-sky-900/20"
                  : "border-slate-200 dark:border-slate-700 bg-white dark:bg-gray-800 hover:border-slate-300 dark:hover:border-slate-600"
              }`}
            >
              <span className={p.cls}>{p.label}</span>
              <span className="ml-1 text-slate-400">({count})</span>
            </button>
          );
        })}
      </div>

      {/* Tickets List */}
      <div className="bg-white dark:bg-gray-800 rounded-lg shadow overflow-hidden">
        <table className="min-w-full divide-y divide-gray-200 dark:divide-gray-700">
          <thead className="bg-gray-50 dark:bg-gray-900">
            <tr>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                ID
              </th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                Ticket
              </th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                <button
                  onClick={() => handleSort('subject')}
                  className="flex items-center gap-1 hover:text-gray-700 dark:hover:text-gray-300 transition-colors"
                >
                  Asunto
                  <SortIcon field="subject" />
                </button>
              </th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                <button
                  onClick={() => handleSort('category')}
                  className="flex items-center gap-1 hover:text-gray-700 dark:hover:text-gray-300 transition-colors"
                >
                  Categoría
                  <SortIcon field="category" />
                </button>
              </th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                <button
                  onClick={() => handleSort('priority')}
                  className="flex items-center gap-1 hover:text-gray-700 dark:hover:text-gray-300 transition-colors"
                >
                  Prioridad
                  <SortIcon field="priority" />
                </button>
              </th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                <button
                  onClick={() => handleSort('status')}
                  className="flex items-center gap-1 hover:text-gray-700 dark:hover:text-gray-300 transition-colors"
                >
                  Estado
                  <SortIcon field="status" />
                </button>
              </th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                <button
                  onClick={() => handleSort('date')}
                  className="flex items-center gap-1 hover:text-gray-700 dark:hover:text-gray-300 transition-colors"
                >
                  Creado
                  <SortIcon field="date" />
                </button>
              </th>
            </tr>
          </thead>
          <tbody className="bg-white dark:bg-gray-800 divide-y divide-gray-200 dark:divide-gray-700">
            {getSortedTickets().map((ticket) => (
              <tr key={ticket.id} className="hover:bg-gray-50 dark:hover:bg-gray-700/50">
                <td className="px-6 py-4">
                  <div className="text-xs font-mono text-gray-600 dark:text-gray-400" title={ticket.id}>
                    {(ticket.id || '').slice(-8).toUpperCase()}
                  </div>
                </td>
                <td className="px-6 py-4 whitespace-nowrap">
                  <Link
                    to={`/admin/tickets/${ticket.id}`}
                    className="text-sm font-medium text-sky-600 hover:text-sky-900 dark:text-sky-400 dark:hover:text-sky-300"
                  >
                    {ticket.ticketNumber}
                  </Link>
                </td>
                <td className="px-6 py-4">
                  <div className="text-sm text-gray-900 dark:text-white">{ticket.subject}</div>
                  <div className="text-xs text-gray-500 dark:text-gray-400">
                    Por {ticket.creator?.name || ticket.user?.name || 'N/A'}
                    {(ticket as any).premium && (
                      <span className="ml-1.5 inline-flex items-center rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-900/40 dark:text-amber-300" title="Membresía PRO: prioridad de soporte">PRO</span>
                    )}
                  </div>
                </td>
                <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500 dark:text-gray-400">
                  {({ bug: "Bug", feature: "Feature", support: "Soporte", report_user: "Denuncia usuario", report_contract: "Denuncia contrato", payment: "Pago", dispute: "Disputa", other: "Otro" } as Record<string, string>)[ticket.category] || ticket.category}
                </td>
                <td className="px-6 py-4 whitespace-nowrap">
                  <span
                    className={`px-2 inline-flex text-xs leading-5 font-semibold rounded-full ${getPriorityColor(
                      ticket.priority
                    )}`}
                  >
                    {ticket.priority}
                  </span>
                </td>
                <td className="px-6 py-4 whitespace-nowrap">
                  <span
                    className={`px-2 inline-flex text-xs leading-5 font-semibold rounded-full ${getStatusColor(
                      ticket.status
                    )}`}
                  >
                    {ticket.status}
                  </span>
                </td>
                <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500 dark:text-gray-400">
                  <div>{new Date(ticket.createdAt).toLocaleDateString('es-AR')}</div>
                  <div className="text-xs">{new Date(ticket.createdAt).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })}</div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {tickets.length === 0 && (
        <div className="text-center py-12 bg-white dark:bg-gray-800 rounded-lg shadow mt-6">
          <p className="text-gray-500 dark:text-gray-400">No hay tickets para mostrar</p>
        </div>
      )}
    </div>
  );
}
