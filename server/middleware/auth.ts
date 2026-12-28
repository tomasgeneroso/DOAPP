import { Response, NextFunction } from "express";
import jwt, { JwtPayload } from "jsonwebtoken";
import { config } from "../config/env.js";
import { User } from "../models/sql/User.model.js";
import type { AuthRequest } from "../types/index.js";
import { entrarComoUsuario } from "../db/contextoRls.js";
import { sesionVigente } from "../services/vigenciaDeSesion.js";
import { CODIGO_FALTA_LA_CLAVE, cerrarPoderesDeEquipo, tienePoderesDeEquipo } from "../services/claveDePanel.js";
import { bloqueoParaOperar, correoConfirmado, MENSAJE_CORREO_SIN_CONFIRMAR } from "../services/identidadDeclarada.js";
import { CODIGO_TERMINOS_NUEVOS, MENSAJE_TERMINOS_NUEVOS, RUTA_DE_ACEPTACION, debeAceptarTerminos, rutaLibreSinTerminos } from "../../shared/legal/aceptacionDeTerminos.js";
import { VERSION_DE_LOS_TERMINOS } from "../../shared/legal/version.js";

export type { AuthRequest };

interface DecodedToken extends JwtPayload {
  id: string;
}

/** ¿La cuenta está baneada AHORA? Un baneo con fecha de vencimiento ya pasada no cuenta. */
export function estaBaneadoAhora(user: { isBanned?: boolean; banExpiresAt?: Date | string | null } | null | undefined): boolean {
  if (!user?.isBanned) return false;
  if (user.banExpiresAt && Date.now() > new Date(user.banExpiresAt).getTime()) return false;
  return true;
}

/**
 * Lo único que puede hacer una cuenta baneada: ver su estado, cerrar sesión y apelar con un ticket.
 * Es lo que necesita la pantalla /banned. Todo lo demás (retirar saldo, tomar trabajos, escribir en un
 * chat, pagar) queda cerrado en el servidor: antes el baneo sólo lo hacía cumplir la pantalla
 * (Layout.tsx redirigía a /banned) y la API seguía respondiendo igual que a cualquiera.
 */
const RUTAS_PERMITIDAS_CON_BANEO: Array<{ metodo: string; ruta: RegExp }> = [
  { metodo: 'GET', ruta: /^\/api\/auth\/(me|profile)\/?$/ },
  { metodo: 'POST', ruta: /^\/api\/auth\/logout\/?$/ },
  { metodo: 'GET', ruta: /^\/api\/tickets(\/[0-9a-f-]{36})?\/?$/i },
  { metodo: 'POST', ruta: /^\/api\/tickets\/?$/ },
  { metodo: 'POST', ruta: /^\/api\/tickets\/[0-9a-f-]{36}\/messages\/?$/i },
];

function rutaPermitidaConBaneo(req: AuthRequest): boolean {
  const ruta = String(req.originalUrl || '').split('?')[0];
  const metodo = String(req.method || '').toUpperCase();
  return RUTAS_PERMITIDAS_CON_BANEO.some((r) => r.metodo === metodo && r.ruta.test(ruta));
}

/**
 * Los tokens que trae el pedido, en orden de preferencia: la cookie (más segura) y después el encabezado.
 *
 * Antes se usaba SOLO uno: si había cookie, el encabezado se ignoraba. Una cookie vencida o vieja (dura 30 días, el token menos)
 * hacía fallar con «token inválido» un pedido que traía, además, un token nuevo y bueno en el encabezado: justo lo que pasa al
 * volver de entrar con Google (la pantalla de retorno manda el token nuevo en el encabezado). Ahora se prueban los dos y vale el
 * primero que verifica; si ninguno verifica, es 401 igual que antes.
 */
export function tokensDelPedido(req: { cookies?: Record<string, any>; headers: Record<string, any> }): string[] {
  const tokens: string[] = [];
  const cookie = req.cookies?.token;
  if (typeof cookie === "string" && cookie) tokens.push(cookie);
  const auth = req.headers?.authorization;
  if (typeof auth === "string" && auth.startsWith("Bearer")) {
    const h = auth.split(" ")[1];
    if (h && !tokens.includes(h)) tokens.push(h);
  }
  return tokens;
}

/** Donde el rol se ve sin la clave de panel: la propia sesión (para saber que hay que pedirla), la pantalla de la clave y el latido de uso (no da ningún poder). */
const SIN_CLAVE_DE_PANEL = /^\/api\/(auth|clave-de-panel|actividad)(\/|$)/i;
const RUTAS_DEL_PANEL = /^\/api\/admin(\/|$)/i;
const rutaDe = (req: AuthRequest): string => String(req.originalUrl || '').split('?')[0];

export const protect = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const candidatos = tokensDelPedido(req as any);

    /**
     * Prioridad 1: la cookie httpOnly (más segura que el header).
     *
     * El `?.` no es decorativo: si `cookie-parser` no corrió antes que este
     * middleware, `req.cookies` es undefined y leerlo tiraba un TypeError que
     * caía en el catch de abajo y devolvía **500 "Error del servidor en
     * autenticación"** a un pedido que simplemente no estaba autenticado. Un
     * 500 donde corresponde un 401 se lee como "el servidor está roto", manda
     * al usuario a soporte en vez de a iniciar sesión, y ensucia las alertas.
     */
    // Prioridad 2: el header Authorization (para compatibilidad y para la app del celular).

    // Verificar que el token exista
    if (candidatos.length === 0) {
      res.status(401).json({
        success: false,
        message: "No autorizado para acceder a esta ruta",
      });
      return;
    }

    try {
      // Verificar token: vale el primero que verifica (ver tokensDelPedido)
      // Además de la firma, el token tiene que ser de SESIÓN (no uno de vincular cuenta) y no estar cerrado (`tokens_valid_after`): ver services/vigenciaDeSesion.ts.
      let decoded: DecodedToken | null = null;
      let usuarioDelToken: any = null;
      let firmaValidaSinUsuario = false;
      for (const candidato of candidatos) {
        try {
          const d = jwt.verify(candidato, config.jwtSecret) as DecodedToken;
          const u = await User.findByPk(d.id, { attributes: { exclude: ['password'] } });
          if (!u) { firmaValidaSinUsuario = true; continue; }
          if (!sesionVigente(d, u as any)) continue;
          decoded = d;
          usuarioDelToken = u;
          break;
        } catch {
          /* se prueba el siguiente */
        }
      }
      if (!decoded && !firmaValidaSinUsuario) throw new Error("token inválido");

      // Agregar usuario al request (PostgreSQL/Sequelize)
      req.user = usuarioDelToken;

      if (!req.user) {
        res.status(401).json({
          success: false,
          message: "Usuario no encontrado",
        });
        return;
      }

      // Para ejercer un rol hace falta la clave de panel. Sin ella, esta persona es un usuario común en todo DOAPP y el panel la rechaza.
      const conRol = req.user as any;
      if (conRol.adminRole && !SIN_CLAVE_DE_PANEL.test(rutaDe(req)) && !(await tienePoderesDeEquipo(req as any, conRol))) {
        if (RUTAS_DEL_PANEL.test(rutaDe(req))) {
          res.status(403).json({ success: false, code: CODIGO_FALTA_LA_CLAVE, message: "Ingresá tu clave de panel para usar la administración." });
          return;
        }
        cerrarPoderesDeEquipo(conRol);
      }

      // Desde acá las consultas de este pedido van como este usuario (Row Level Security: ve solo sus filas de las tablas de dinero).
      entrarComoUsuario(String((req.user as any).id), (req.user as any).adminRole || (req.user as any).role);

      // Una cuenta unificada con otra (la misma persona con dos documentos) no opera: la sesión que quedara abierta se cierra sola y se entra con la principal.
      if ((req.user as any).mergedIntoId) {
        res.status(403).json({
          success: false,
          code: 'CUENTA_UNIFICADA',
          message: "Esta cuenta se unificó con otra tuya. Iniciá sesión con tu cuenta principal.",
        });
        return;
      }

      // Una cuenta baneada no opera: sólo ve su estado, cierra sesión y apela.
      if (estaBaneadoAhora(req.user as any) && !rutaPermitidaConBaneo(req)) {
        res.status(403).json({
          success: false,
          code: 'ACCOUNT_BANNED',
          banned: true,
          message: (req.user as any).banReason
            ? `Tu cuenta ha sido suspendida: ${(req.user as any).banReason}`
            : 'Tu cuenta ha sido suspendida',
          banExpiresAt: (req.user as any).banExpiresAt ?? null,
        });
        return;
      }

      // Spec 009, T27 (R5): con otra versión de los Términos (o ninguna), solo se puede leerlos, aceptarlos, cerrar sesión, hablar con soporte o usar el panel.
      if (debeAceptarTerminos((req.user as any).termsVersion) && !rutaLibreSinTerminos(req.method, rutaDe(req))) {
        res.status(428).json({
          success: false,
          code: CODIGO_TERMINOS_NUEVOS,
          version: VERSION_DE_LOS_TERMINOS,
          pantalla: RUTA_DE_ACEPTACION,
          enlace: '/legal/terminos-y-condiciones',
          message: MENSAJE_TERMINOS_NUEVOS,
        });
        return;
      }

      next();
    } catch (error) {
      res.status(401).json({
        success: false,
        message: "Token inválido o expirado",
      });
      return;
    }
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Error del servidor en autenticación",
    });
  }
};

/**
 * Autenticación opcional: si hay token válido, carga req.user; si no, sigue
 * sin usuario y sin error.
 *
 * Para rutas públicas que devuelven MÁS a quien tiene derecho: el detalle de
 * un trabajo lo ve cualquiera, pero la dirección exacta de la casa la ve solo
 * el dueño y el trabajador contratado, y este último recién cerca del inicio.
 * Sin esto la ruta no puede distinguir a nadie y termina mostrando todo a
 * todos, que es lo que pasaba.
 */
export const optionalAuth = async (
  req: AuthRequest,
  _res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    let token: string | undefined;
    if (req.cookies?.token) token = req.cookies.token;
    else if (req.headers.authorization?.startsWith("Bearer")) token = req.headers.authorization.split(" ")[1];
    if (!token) return next();

    const decoded = jwt.verify(token, config.jwtSecret) as DecodedToken;
    req.user = await User.findByPk(decoded.id, { attributes: { exclude: ['password'] } });
    // Un token cerrado o de otro propósito se trata como visitante.
    if (req.user && !sesionVigente(decoded, req.user as any)) req.user = undefined as any;
    if (req.user && (req.user as any).adminRole && !(await tienePoderesDeEquipo(req as any, req.user))) cerrarPoderesDeEquipo(req.user);
    if (req.user) entrarComoUsuario(String((req.user as any).id), (req.user as any).adminRole || (req.user as any).role);
  } catch {
    // Token vencido o inválido: se trata como visitante. No es un error.
    req.user = undefined as any;
  }
  next();
};

// Middleware para verificar roles
/**
 * Gate an action behind identity verification (KYC). A user without a verified
 * identity can browse and use the blog, but cannot publish jobs, apply as a
 * Doer, or move money. Returns 403 with code KYC_REQUIRED so the client can
 * prompt the user to verify.
 */
export const requireKyc = (req: AuthRequest, res: Response, next: NextFunction): void => {
  if (!req.user) {
    res.status(401).json({ success: false, message: "Usuario no autenticado" });
    return;
  }
  // Primero el correo confirmado (regla del dueño, 2026-11-12) y después la identidad: verificada, o —con Didit apagado— registro completo con un DNI válido
  // (`services/identidadDeclarada.ts`: una sola regla y un solo texto para esta puerta, la publicación de trabajos y su pago).
  const bloqueo = bloqueoParaOperar(req.user as any);
  if (bloqueo) {
    res.status(403).json({ success: false, code: bloqueo.codigo, message: bloqueo.mensaje });
    return;
  }
  next();
};

/**
 * Solo pide el correo confirmado (sin la identidad): para aceptar un contrato. Quien trabaja o publica tiene que haber confirmado el correo (regla del dueño, 2026-11-12). Devuelve
 * 403 con el código EMAIL_REQUIRED.
 */
export const requireEmailConfirmado = (req: AuthRequest, res: Response, next: NextFunction): void => {
  if (!req.user) {
    res.status(401).json({ success: false, message: "Usuario no autenticado" });
    return;
  }
  if (!correoConfirmado(req.user as any)) {
    res.status(403).json({ success: false, code: "EMAIL_REQUIRED", message: MENSAJE_CORREO_SIN_CONFIRMAR });
    return;
  }
  next();
};

export const authorize = (...roles: string[]) => {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({
        success: false,
        message: "Usuario no autenticado",
      });
      return;
    }

    // Define admin roles that should check adminRole field
    const adminRoles = ['owner', 'super_admin', 'admin', 'support', 'marketing', 'dpo', 'moderator', 'analista'];

    // Check if all requested roles are admin roles
    const isAdminRoleCheck = roles.every(r => adminRoles.includes(r));

    // Verify role or adminRole depending on context
    const hasRole = isAdminRoleCheck
      ? (req.user.adminRole && roles.includes(req.user.adminRole))
      : roles.includes(req.user.role);

    if (!hasRole) {
      const currentRole = isAdminRoleCheck ? req.user.adminRole : req.user.role;
      res.status(403).json({
        success: false,
        message: `El rol ${currentRole || 'sin asignar'} no tiene permiso para acceder a esta ruta`,
      });
      return;
    }

    next();
  };
};

/**
 * Middleware that blocks requests from banned users.
 * Apply after `protect` on any route that should be blocked for banned users.
 */
export const checkNotBanned = (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): void => {
  if (req.user?.isBanned) {
    const message = req.user.banReason
      ? `Tu cuenta ha sido suspendida: ${req.user.banReason}`
      : 'Tu cuenta ha sido suspendida';
    res.status(403).json({ success: false, message, banned: true });
    return;
  }
  next();
};

// Middleware específico para verificar roles de administrador
export const requireAdminRole = (...roles: string[]) => {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({
        success: false,
        message: "Usuario no autenticado",
      });
      return;
    }

    // Verificar que el usuario tenga un rol de admin
    if (!req.user.adminRole) {
      res.status(403).json({
        success: false,
        message: "Acceso denegado: se requiere rol de administrador",
      });
      return;
    }

    // Si se especificaron roles, verificar que coincida
    if (roles.length > 0 && !roles.includes(req.user.adminRole)) {
      res.status(403).json({
        success: false,
        message: `Acceso denegado: se requiere rol ${roles.join(' o ')}`,
      });
      return;
    }

    next();
  };
};
