import { Link, useNavigate } from "react-router-dom";
import { getImageUrl } from '@/utils/imageUrl';
import { useTranslation } from "react-i18next";
import { useAuth } from "../../hooks/useAuth";
import { useSocket, useEventoEnVivo, useRecargaJuntada } from "../../hooks/useSocket";
import { features } from "../../../shared/featureFlags";
import {
  LogOut,
  User as UserIcon,
  PlusCircle,
  LayoutDashboard,
  Settings,
  ChevronDown,
  MessageCircle,
  Shield,
  HelpCircle,
  Gift,
  FileText,
  Briefcase,
  Heart,
  Network,
} from "lucide-react";
import { useState, useRef, useEffect, useCallback, useMemo, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { useTheme } from "../../hooks/useTheme";
import { Sun, Moon, Globe } from "lucide-react";
import InvitationCodesModal from "../InvitationCodesModal";
import NotificationDropdown from "../NotificationDropdown";
import AttentionDot from "../AttentionDot";
import { usePendingTasks } from "../../hooks/usePendingTasks";
import analytics from "../../utils/analytics";
import { COMMISSION_RATES } from "../../../shared/constants/membershipPricing";

export default function Header() {
  const { t, i18n } = useTranslation();
  const { user, logout, token } = useAuth();
  const { isDark, toggleTheme } = useTheme();
  const { registerUnreadUpdateHandler } = useSocket();
  const { hasPending, pending, highestPriority } = usePendingTasks();
  const navigate = useNavigate();
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [showInvitationModal, setShowInvitationModal] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const menuListRef = useRef<HTMLDivElement>(null);

  const handleLogout = useCallback(async () => {
    await logout();
    navigate("/");
    setIsMenuOpen(false);
  }, [logout, navigate]);

  const toggleMenu = useCallback(() => {
    setIsMenuOpen((prev) => !prev);
  }, []);

  const closeMenu = useCallback(() => {
    setIsMenuOpen(false);
  }, []);

  const handleNavClick = useCallback((dest: string) => {
    analytics.navClick(dest, 'header');
    setIsMenuOpen(false);
  }, []);

  const fetchUnreadCount = useCallback(async () => {
    if (!token) return;
    try {
      const response = await fetch("/api/chat/unread-count", {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await response.json();
      if (data.success) {
        setUnreadCount(data.unreadConversations || 0);
      }
    } catch (error) {
      console.error("Error fetching unread count:", error);
    }
  }, [token]);

  // Reclamos míos que siguen abiertos: el menú lo avisa con un globo rojo en «Ayuda y Soporte», que lleva a «Mis disputas» (pedido del dueño, 2026-11-22).
  const [disputasAbiertas, setDisputasAbiertas] = useState(0);
  const contarDisputas = useCallback(async () => {
    if (!token) return;
    try {
      const response = await fetch("/api/disputes/my-disputes", { headers: { Authorization: `Bearer ${token}` } });
      const data = await response.json();
      if (data.success && Array.isArray(data.data)) {
        setDisputasAbiertas(data.data.filter((d: { status?: string }) => d.status && !d.status.startsWith("resolved") && d.status !== "cancelled").length);
      }
    } catch {
      /* sin red: el globo queda como estaba */
    }
  }, [token]);
  // Dependen de que haya sesión, no del objeto `user`: refrescar los datos de la persona (lo hace «Mis trabajos» al entrar) no tiene que volver
  // a contar los chats y los reclamos (dueño, 2026-12-23: «se actualiza 3 veces la pantalla»).
  const haySesion = !!user;
  useEffect(() => {
    if (haySesion) contarDisputas(); // eslint-disable-line react-hooks/set-state-in-effect -- async fetch, not direct setState
    else setDisputasAbiertas(0);
  }, [haySesion, contarDisputas]);
  const recontarDisputas = useRecargaJuntada(() => {
    if (user) contarDisputas();
  });
  useEventoEnVivo(["dispute:updated", "contract:updated", "socket:reconectado"], recontarDisputas);

  // Fetch initial unread count
  useEffect(() => {
    if (haySesion) {
      fetchUnreadCount(); // eslint-disable-line react-hooks/set-state-in-effect -- async fetch, not direct setState
    }
  }, [haySesion, fetchUnreadCount]);

  // Register real-time unread count updates
  useEffect(
    () =>
      registerUnreadUpdateHandler((count: number) => {
        setUnreadCount(count);
      }),
    [registerUnreadUpdateHandler],
  );

  // Un mensaje nuevo (también los de sistema: contrato, pago, trabajo) o una conversación cambiada vuelve a contar los chats sin leer.
  const recontarChats = useRecargaJuntada(() => {
    if (user) fetchUnreadCount();
  });
  useEventoEnVivo(["chat:actualizado", "socket:reconectado"], recontarChats);

  // Cerrar menú cuando se hace clic fuera o con Escape
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setIsMenuOpen(false);
      }
    };

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && isMenuOpen) {
        setIsMenuOpen(false);
        // Al cerrar con teclado el foco vuelve al botón que abrió el menú (informe UX 2026-12-05, hallazgo 1).
        menuButtonRef.current?.focus();
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [isMenuOpen]);

  // Al abrir, el foco entra al primer ítem; las flechas recorren el menú.
  useEffect(() => {
    if (!isMenuOpen) return;
    const primero = menuListRef.current?.querySelector<HTMLElement>('[role="menuitem"]');
    primero?.focus();
  }, [isMenuOpen]);

  const onMenuKeyDown = useCallback((e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!["ArrowDown", "ArrowUp", "Home", "End", "Tab"].includes(e.key)) return;
    const items = Array.from(menuListRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []);
    if (items.length === 0) return;
    if (e.key === "Tab") {
      // Salir del menú con Tab lo cierra, como un menú nativo.
      setIsMenuOpen(false);
      return;
    }
    e.preventDefault();
    const i = items.indexOf(document.activeElement as HTMLElement);
    let j = 0;
    if (e.key === "ArrowDown") j = i < 0 ? 0 : (i + 1) % items.length;
    else if (e.key === "ArrowUp") j = i <= 0 ? items.length - 1 : i - 1;
    else if (e.key === "End") j = items.length - 1;
    items[j]?.focus();
  }, []);

  // Memoize free contracts badge calculation
  const contractsBadge = useMemo(() => {
    if (!user) return null;

    // En la beta no se cobra comisión, pero la persona ve igual lo que le corresponde: sus contratos libres o la comisión de su perfil (regla del dueño, 2026-11-11:
    // «cambiar por los contratos gratis disponibles / comisión del perfil»; no hace falta cambiar de fase). El cartel avisa con un texto que ahora no se cobra.
    const enBeta = !!(user as any).platform?.isBeta;
    // En la beta la web sube a todos al nivel PRO (`withBetaTier`): la comisión del PERFIL es la del plan que la persona realmente tiene (el contratado), no la de la beta.
    // El dueño tiene PRO permanente (no es de la beta): para él vale el nivel efectivo.
    const planDelPerfil: string | undefined =
      (user as any).membershipIsFromBeta && !(user as any).membershipIsFromOwner ? ((user as any).realMembershipTier ?? 'free') : user.membershipTier;

    // Los contratos libres de comisión que puede usar ahora: el del mes (primeras cuentas o PRO) más los de premios. El servidor ya los suma.
    const freeContractsRemaining = user.freeContractsRemaining || 0;
    const totalFreeRemaining = freeContractsRemaining;
    const isFreeUser = !planDelPerfil || planDelPerfil === "free";

    // El Plan Familia (0% de comisión permanente) manda sobre el contador de contratos libres: quien lo tiene ve «PLAN FAMILIAR 0% COMISIONES» (pedido del dueño, 2026-11-12).
    if (user.hasFamilyPlan) {
      return { type: "family" as const, enBeta };
    }

    if (totalFreeRemaining > 0) {
      return {
        type: "free" as const,
        enBeta,
        totalFreeRemaining,
        freeContractsRemaining,
        isFreeUser,
      };
    }

    // La tasa sale de COMMISSION_RATES, la misma que cobra el servidor. Estaba
    // escrita acá como 8 / 3 / 1 (la tabla vieja), así que fuera de la beta la
    // pantalla le mostraba a la gente una comisión menor a la que se cobra.
    let commissionRate: number = COMMISSION_RATES.free;
    if (user.hasFamilyPlan) commissionRate = 0;
    else if (planDelPerfil === "super_pro") commissionRate = COMMISSION_RATES.super_pro;
    else if (planDelPerfil === "pro") commissionRate = COMMISSION_RATES.pro;

    if (user.hasFamilyPlan) {
      return { type: "family" as const, enBeta };
    }

    return {
      type: "commission" as const,
      enBeta,
      commissionRate,
      membershipTier: planDelPerfil,
    };
  }, [user]);

  return (
    <header className="sticky top-0 z-50 border-b transition-colors duration-300 border-slate-200/70 dark:border-slate-700/60 bg-white/85 dark:bg-slate-900/85 backdrop-blur-xl shadow-sm shadow-slate-200/40 dark:shadow-slate-900/40">
      {/* A 320 px el menú de usuario quedaba fuera de pantalla (x=319–391 con 314 útiles): el grupo de la
          derecha puede encogerse y en pantallas angostas «Publicar» queda en ícono, el acceso al panel pasa
          al menú y se oculta la flecha (informe UX 2026-12-05, hallazgo 1). */}
      <div className="w-full max-w-[100vw] mx-auto flex h-16 items-center justify-between gap-2 px-3 sm:px-4">
        <Link
          to="/"
          className="flex items-center gap-2 sm:gap-3 group flex-shrink-0"
          data-onboarding="logo"
        >
          {/* Logo SVG */}
          <img
            src="/logo.svg?v=7"
            alt="DOAPP"
            className="h-10 w-10 sm:h-12 sm:w-12 transition-transform duration-300 group-hover:scale-105"
          />
          {/* Beta tag under the logo: the phase is part of what the product is
              right now, so it travels with the name rather than living only in
              a banner someone scrolls past. */}
          {(user as any)?.platform?.isBeta && (
            <span className="self-end mb-1 -ml-1 px-1.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-wide bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300">
              Beta
            </span>
          )}
        </Link>



        <div className="flex min-w-0 items-center gap-1 sm:gap-2">
          {user ? (
            <>
              {/* Free Contracts Counter - memoized calculation. En la beta también se ve (con un texto que explica que ahora no se cobra comisión). */}
              {contractsBadge?.type === "free" && (
                <div
                  className="hidden lg:flex items-center gap-2 px-3 py-2 rounded-xl bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800"
                  title={contractsBadge.enBeta ? t('nav.betaHint', 'Ahora, en la beta, no se cobra comisión. Esto es lo que tenés para cuando termine.') : undefined}
                >
                  <FileText className="h-4 w-4 text-green-600 dark:text-green-400" />
                  <div className="flex flex-col">
                    {contractsBadge.isFreeUser ? (
                      <span className="text-xs font-semibold text-green-700 dark:text-green-300">
                        {contractsBadge.totalFreeRemaining} {contractsBadge.totalFreeRemaining === 1 ? t('nav.freeContractSingle', 'fee-free post available') : t('nav.freeContractPlural', 'fee-free posts available')}
                      </span>
                    ) : (
                      <>
                        <span className="text-xs font-semibold text-green-700 dark:text-green-300">
                          {contractsBadge.totalFreeRemaining} {contractsBadge.totalFreeRemaining === 1 ? t('nav.freeContractSingle', 'fee-free post available') : t('nav.freeContractPlural', 'fee-free posts available')}
                        </span>
                      </>
                    )}
                  </div>
                </div>
              )}
              {contractsBadge?.type === "family" && (
                <div
                  className="hidden lg:flex items-center gap-2 px-3 py-2 rounded-xl bg-pink-50 dark:bg-pink-900/20 border border-pink-200 dark:border-pink-800"
                  title={contractsBadge.enBeta ? t('nav.betaHint', 'Ahora, en la beta, no se cobra comisión. Esto es lo que tenés para cuando termine.') : undefined}
                >
                  <Heart className="h-4 w-4 text-pink-600 dark:text-pink-400 fill-pink-500" />
                  <div className="flex flex-col">
                    <span className="text-xs font-semibold text-pink-700 dark:text-pink-300">
                      {t('nav.familyPlan', 'PLAN FAMILIAR')}
                    </span>
                    <span className="text-[10px] text-pink-600 dark:text-pink-400">
                      {t('nav.familyZeroCommission', '0% COMISIONES')}
                    </span>
                  </div>
                </div>
              )}
              {contractsBadge?.type === "commission" && (
                <Link
                  to="/membership/pricing"
                  className="hidden lg:flex items-center gap-2 px-3 py-2 rounded-xl bg-orange-50 dark:bg-orange-900/20 border border-orange-200 dark:border-orange-800 hover:bg-orange-100 dark:hover:bg-orange-900/30 transition-colors cursor-pointer"
                  title={contractsBadge.enBeta ? t('nav.betaHint', 'Ahora, en la beta, no se cobra comisión. Esto es lo que tenés para cuando termine.') : undefined}
                >
                  <FileText className="h-4 w-4 text-orange-600 dark:text-orange-400" />
                  <div className="flex flex-col">
                    <span className="text-xs font-semibold text-orange-700 dark:text-orange-300">
                      {t('nav.commission')} {contractsBadge.commissionRate}%
                    </span>
                    <span className="text-[10px] text-orange-600 dark:text-orange-400">
                      {/* 'super_pro' es el nombre interno de las cuentas heredadas: hoy es PRO. */}
                      {contractsBadge.membershipTier === "super_pro" || contractsBadge.membershipTier === "pro"
                        ? "PRO"
                        : "Versión Gratis"}
                    </span>
                  </div>
                </Link>
              )}

              {/*
                Publicar un trabajo es LA acción de la que vive la plataforma:
                sin publicaciones no hay nada que hacer para nadie. Estaba en
                slate-900, que sobre el header oscuro desaparecía y quedaba por
                debajo del botón de admin —una herramienta interna— en peso
                visual. Ahora es el único botón lleno con color de marca.
              */}
              <Link
                to="/contracts/create"
                onClick={() => analytics.navClick('/contracts/create', 'header')}
                aria-label={t('nav.publishJob')}
                className="inline-flex h-10 min-w-[2.5rem] items-center justify-center gap-1 sm:gap-2 rounded-lg sm:rounded-xl bg-gradient-to-r from-sky-500 to-blue-600 px-2.5 sm:px-5 py-2 text-xs sm:text-sm font-semibold text-white shadow-lg shadow-sky-500/25 transition-all hover:from-sky-400 hover:to-blue-500 hover:shadow-sky-500/40 focus:outline-none focus:ring-2 focus:ring-sky-400 focus:ring-offset-2 dark:focus:ring-offset-slate-900 whitespace-nowrap"
                data-onboarding="create-job"
                data-testid="publicar-trabajo-cabecera"
                title={t('nav.publishJob')}
              >
                <PlusCircle className="h-4 w-4 sm:h-[18px] sm:w-[18px] flex-shrink-0" aria-hidden="true" />
                {/* En el celular va SOLO el ícono (pedido del dueño, 2026-12-08); el nombre queda en el `aria-label` y el texto vuelve desde `sm`. */}
                <span className="hidden sm:inline">{t('nav.publishJob')}</span>
              </Link>

              {/*
                El panel de admin es una herramienta interna que ve una persona
                por día: va como botón secundario para no competir con
                "Publicar trabajo", que es lo que tiene que mirar todo el mundo.
              */}
              {user.adminRole && (
                <Link
                  to="/admin"
                  aria-label={t('nav.adminPanel')}
                  className="hidden sm:inline-flex items-center justify-center gap-1 sm:gap-2 rounded-lg sm:rounded-xl border border-slate-300 dark:border-slate-600 bg-white/80 dark:bg-slate-800/80 px-2 sm:px-3 py-2 text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-200 transition-colors hover:bg-slate-100 dark:hover:bg-slate-700 focus:outline-none focus:ring-2 focus:ring-sky-500 focus:ring-offset-2 dark:focus:ring-offset-slate-900"
                  title="Panel de Administración"
                >
                  <Shield className="h-4 w-4 sm:h-5 sm:w-5" />
                  <span className="hidden lg:inline">{t('nav.adminPanel')}</span>
                </Link>
              )}
            </>
          ) : null}

          {/* Messages Button */}
          {user && features.chat && (
            <Link
              to="/messages"
              onClick={() => analytics.navClick('/messages', 'header')}
              className="relative flex flex-shrink-0 items-center justify-center w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
              aria-label={t('nav.messages')}
              data-onboarding="messages"
            >
              <MessageCircle className="h-5 w-5 text-slate-600 dark:text-slate-300" />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full bg-red-500 text-xs font-bold text-white animate-pulse">
                  {unreadCount > 9 ? "9+" : unreadCount}
                </span>
              )}
            </Link>
          )}

          {user && <NotificationDropdown />}

          {user ? (
            <div
              className="relative flex-shrink-0"
              ref={menuRef}
              data-onboarding="profile-menu"
            >
              <button
                ref={menuButtonRef}
                id="user-menu-button"
                type="button"
                onClick={toggleMenu}
                className="flex items-center gap-2 rounded-full bg-slate-100 dark:bg-slate-800 p-1 sm:p-2 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
                aria-label="Menú de usuario"
                data-guia="menu-usuario"
                aria-expanded={isMenuOpen}
                aria-haspopup="menu"
              >
                {user.avatar ? (
                  <img
                    src={getImageUrl(user.avatar)}
                    referrerPolicy="no-referrer"
                    alt={user.name}
                    className="h-8 w-8 rounded-full object-cover"
                    onError={(e) => {
                      (e.target as HTMLImageElement).style.display = "none";
                      (
                        e.target as HTMLImageElement
                      ).nextElementSibling?.classList.remove("hidden");
                    }}
                  />
                ) : null}
                <div
                  className={`h-8 w-8 rounded-full bg-sky-500 flex items-center justify-center text-white text-sm font-semibold ${user.avatar ? "hidden" : ""}`}
                >
                  {user.name?.charAt(0)?.toUpperCase() || "?"}
                </div>
                <span className="hidden font-medium text-slate-700 dark:text-slate-300 md:block">
                  {user.name}
                </span>
                <ChevronDown
                  className={`hidden sm:block h-4 w-4 text-slate-500 transition-transform ${
                    isMenuOpen ? "rotate-180" : ""
                  }`}
                  aria-hidden="true"
                />
              </button>

              {/* Un reclamo abierto: globo rojo también en el avatar (si ya hay otro aviso pendiente, ese ocupa el lugar). */}
              {!hasPending && disputasAbiertas > 0 && (
                <span aria-hidden="true" data-testid="globo-de-disputas-avatar" className="pointer-events-none absolute -right-0.5 -top-0.5 h-3 w-3 rounded-full bg-red-500 ring-2 ring-white dark:ring-slate-900" />
              )}

              {/* Start of the attention trail: avatar → Configuración → pestaña → sección */}
              {hasPending && (
                <AttentionDot
                  floating
                  priority={highestPriority}
                  label={`Tenés ${pending.length} ${pending.length === 1 ? "acción pendiente" : "acciones pendientes"} en tu perfil`}
                />
              )}

              {/* Menú desplegable */}
              {isMenuOpen && (
                <div
                  ref={menuListRef}
                  onKeyDown={onMenuKeyDown}
                  className="absolute right-0 mt-2 w-56 max-w-[calc(100vw-1.5rem)] max-h-[calc(100vh-5rem)] overflow-y-auto origin-top-right rounded-xl bg-white dark:bg-slate-800 shadow-lg ring-1 ring-black ring-opacity-5 focus:outline-none z-[100] animate-dropdownIn"
                  role="menu"
                  aria-orientation="vertical"
                  aria-labelledby="user-menu-button"
                >
                  <div className="py-1" role="none">
                    <Link
                      to="/dashboard"
                      onClick={() => handleNavClick('/dashboard')}
                      className="flex items-center gap-3 px-4 py-3 text-sm text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
                      role="menuitem"
                    >
                      <LayoutDashboard className="h-4 w-4" aria-hidden="true" />
                      Dashboard
                    </Link>
                    <Link
                      to={`/profile/${(user as any).username || user.id}`}
                      onClick={() => handleNavClick('/profile')}
                      className="flex items-center gap-3 px-4 py-3 text-sm text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
                      role="menuitem"
                    >
                      <UserIcon className="h-4 w-4" aria-hidden="true" />
                      {t('nav.profile')}
                    </Link>

                    <Link
                      to="/my-jobs"
                      data-guia="menu-mis-trabajos"
                      onClick={() => handleNavClick('/my-jobs')}
                      className="flex items-center gap-3 px-4 py-3 text-sm text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
                      role="menuitem"
                    >
                      <Briefcase className="h-4 w-4" aria-hidden="true" />
                      {t('jobs.myJobs')}
                    </Link>
                    <Link
                      to="/settings"
                      data-guia="menu-configuracion"
                      onClick={() => handleNavClick('/settings')}
                      className="flex items-center gap-3 px-4 py-3 text-sm text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
                      role="menuitem"
                    >
                      <Settings className="h-4 w-4" aria-hidden="true" />
                      <span className="flex-1">{t('nav.settings')}</span>
                      {hasPending && <AttentionDot priority={highestPriority} count={pending.length} />}
                    </Link>
                    <Link
                      to={disputasAbiertas > 0 ? "/help?tab=disputes" : "/help"}
                      onClick={() => handleNavClick('/help')}
                      className="flex items-center gap-3 px-4 py-3 text-sm text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
                      role="menuitem"
                    >
                      <HelpCircle className="h-4 w-4" aria-hidden="true" />
                      <span className="flex-1">{t('nav.helpAndSupport', 'Help & Support')}</span>
                      {disputasAbiertas > 0 && (
                        <span
                          data-testid="globo-de-disputas"
                          title={disputasAbiertas === 1 ? "Tenés 1 reclamo abierto" : `Tenés ${disputasAbiertas} reclamos abiertos`}
                          className="flex h-5 min-w-[1.25rem] items-center justify-center rounded-full bg-red-500 px-1.5 text-xs font-bold text-white"
                        >
                          {disputasAbiertas}
                        </span>
                      )}
                    </Link>
                    <Link
                      to="/sitemap"
                      onClick={() => handleNavClick('/sitemap')}
                      className="flex items-center gap-3 px-4 py-3 text-sm text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
                      role="menuitem"
                    >
                      <Network className="h-4 w-4" aria-hidden="true" />
                      {t('footer.sitemap', 'Mapa de trabajos')}
                    </Link>
                    <Link
                      to="/referrals"
                      onClick={() => handleNavClick('/referrals')}
                      className="flex w-full items-center gap-3 px-4 py-3 text-sm text-purple-600 dark:text-purple-400 hover:bg-purple-50 dark:hover:bg-purple-900/20 transition-colors"
                      role="menuitem"
                    >
                      <Gift className="h-4 w-4" aria-hidden="true" />
                      {t('nav.invitationCodes', 'Invitation Codes')}
                      {user.invitationCodesRemaining &&
                        user.invitationCodesRemaining > 0 && (
                          <span
                            className="ml-auto flex h-5 min-w-[20px] items-center justify-center rounded-full bg-purple-500 px-1.5 text-xs font-bold text-white"
                            aria-label={`${user.invitationCodesRemaining} códigos disponibles`}
                          >
                            {user.invitationCodesRemaining}
                          </span>
                        )}
                    </Link>
                    {user.adminRole && (
                      <>
                        <hr
                          className="my-1 border-slate-200 dark:border-slate-700"
                          role="separator"
                        />
                        <Link
                          to="/admin"
                          onClick={closeMenu}
                          className="flex items-center gap-3 px-4 py-3 text-sm text-sky-600 dark:text-sky-400 hover:bg-sky-50 dark:hover:bg-sky-900/20 transition-colors font-medium"
                          role="menuitem"
                        >
                          <Shield className="h-4 w-4" aria-hidden="true" />
                          {t('nav.adminPanel')}
                        </Link>
                      </>
                    )}
                    <hr
                      className="my-1 border-slate-200 dark:border-slate-700"
                      role="separator"
                    />
                    {/* Theme Toggle */}
                    <button
                      onClick={toggleTheme}
                      className="flex w-full items-center gap-3 px-4 py-3 text-sm text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
                      role="menuitem"
                    >
                      {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
                      {isDark ? t('nav.lightMode', 'Light Mode') : t('nav.darkMode', 'Dark Mode')}
                    </button>
                    {/* Language Toggle */}
                    <button
                      onClick={() => {
                        const next = i18n.language === 'es' ? 'en' : 'es';
                        i18n.changeLanguage(next);
                        localStorage.setItem('language', next);
                      }}
                      className="flex w-full items-center gap-3 px-4 py-3 text-sm text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
                      role="menuitem"
                    >
                      <Globe className="h-4 w-4" />
                      {i18n.language === 'es' ? 'English' : 'Español'}
                    </button>
                    <hr
                      className="my-1 border-slate-200 dark:border-slate-700"
                      role="separator"
                    />
                    <button
                      onClick={handleLogout}
                      className="flex w-full items-center gap-3 px-4 py-3 text-sm text-red-600 dark:text-red-400 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
                      role="menuitem"
                    >
                      <LogOut className="h-4 w-4" aria-hidden="true" />
                      {t('nav.logout')}
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="flex items-center gap-1 sm:gap-2">
              {/* Quien no tiene cuenta también elige modo claro u oscuro (antes la portada era siempre oscura y no había cómo cambiarlo). */}
              <button
                type="button"
                onClick={toggleTheme}
                className="rounded-full p-2 text-slate-600 transition-colors hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-marca-cielo-texto dark:focus-visible:ring-marca-cielo"
                title={isDark ? t('nav.lightMode', 'Modo claro') : t('nav.darkMode', 'Modo oscuro')}
                aria-label={isDark ? t('nav.lightMode', 'Modo claro') : t('nav.darkMode', 'Modo oscuro')}
                aria-pressed={isDark}
                data-testid="modo-claro-oscuro"
              >
                {isDark ? <Sun className="h-4 w-4" aria-hidden="true" /> : <Moon className="h-4 w-4" aria-hidden="true" />}
              </button>
              <Link
                to="/login"
                className="rounded-lg sm:rounded-xl px-2 sm:px-4 py-2 text-xs sm:text-sm font-medium whitespace-nowrap transition-colors text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                {t('nav.login')}
              </Link>
              <Link
                to="/register"
                className="rounded-lg sm:rounded-xl bg-marca-accion px-2 sm:px-4 py-2 text-xs sm:text-sm font-bold text-marca-noche hover:bg-marca-accion-hover transition-colors whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-marca-cielo-texto dark:focus-visible:ring-marca-cielo"
              >
                {t('nav.register')}
              </Link>
            </div>
          )}
        </div>
      </div>

      {/* Modal de Códigos de Invitación */}
      <InvitationCodesModal
        isOpen={showInvitationModal}
        onClose={() => setShowInvitationModal(false)}
      />
    </header>
  );
}
