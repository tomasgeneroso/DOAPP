import express, { NextFunction, Request, Response } from "express";
import { avisarEnDoapp } from '../services/avisarPorTodosLados.js';
import { leerSignedRequestDeFacebook } from '../utils/facebookSignedRequest.js';
import { body, validationResult } from "express-validator";
import jwt, { Secret, SignOptions } from "jsonwebtoken";
import { User } from "../models/sql/User.model.js";
import { Referral } from "../models/sql/Referral.model.js";
import { FamilyCode } from "../models/sql/FamilyCode.model.js";
import { activarCodigoDeFamilia, esCodigoDeFamiliaDisponible } from "../services/codigoDeFamilia.js";
import { otorgarContratosLibres, contratosLibresDisponibles } from "../services/exencionDeComision.js";
import { sequelize } from "../config/database.js";
import { config } from "../config/env.js";
import { protect } from "../middleware/auth.js";
import type { AuthRequest } from "../types/index.js";
import passport from "../config/passport.js";
import {
  generateAccessToken,
  generateRefreshToken,
  refreshAccessToken,
  revokeRefreshToken,
  revokeAllUserTokens,
} from "../utils/tokens.js";
import { authLimiter, limitadoresDeCorreos } from "../middleware/security.js";
import { sanitizeEmail } from "../utils/sanitizer.js";
import { PasswordResetToken } from "../models/sql/PasswordResetToken.model.js";
import { BannedIdentity } from "../models/sql/BannedIdentity.model.js";
import { Op } from "sequelize";
import emailService from "../services/email.js";
import anomalyDetection from "../services/anomalyDetection.js";
import { createAuditLog, getClientIp, getUserAgent } from "../utils/auditLogger.js";
import { logEvento } from "../utils/auditLog.js";
import { canjearInvitacion } from "../services/invitacionesInfluencer.js";
import {
  guardarArchivoDeMatricula, borrarArchivoDeMatricula, tipoDeContenido, presentarArchivosDeLaMatricula,
  type LadoDeLaMatricula,
} from "../services/matricula.js";
import { uploadAvatar, uploadCover, uploadDniPhotos, uploadMatricula, uploadInsuranceDocument, getFileUrl, verifyMagicBytes } from "../middleware/upload.js";
import { sendWhatsAppCode, getWhatsAppStatus } from "../services/whatsapp.js";
import { getPhaseInfo, isBetaPhase, getEffectiveTier } from "../services/platformPhase.js";
import { aplicarIdentidadDeDidit, controlarCoincidencia } from "../services/identidadDeDidit.js";
import { completarRegistro, datosDelRegistro, usuarioProvisorio } from "../services/registroEnPasos.js";
import { canjearCodigoDeApp, emitirCodigoDeApp, esDesafioValido, estadoDeLaApp, leerEstadoDeLaApp } from "../services/ingresoDesdeApp.js";
import { emitirCodigoDeClave, verificarCodigoDeClave } from "../services/codigoDeCambioDeClave.js";
import { COOKIE_DE_VINCULO, canjearVinculoPendiente, emitirVinculo, emitirVinculoDeApp, esProveedorVinculable, guardarVinculoPendiente, leerVinculo, leerVinculoDeApp, vincularCuenta } from "../services/vincularCuentaSocial.js";
import { motivoDeClaveDebil } from "../../shared/seguridad/clave.js";
import { debeAceptarTerminos } from "../../shared/legal/aceptacionDeTerminos.js";
import { VERSION_DE_LOS_TERMINOS } from "../../shared/legal/version.js";
import { cuilCoincideConDni, cuilValido, dniValido, explicarCuilInvalido, formatearCuil, motivoDeDniImposible, normalizarDni } from "../../shared/identidad/documentos.js";
import { MENSAJE_TELEFONO_EN_BETA, telefonoCuentaParaLaCredibilidad, telefonoSePuedeVerificar } from "../services/verificacionDeTelefono.js";
import { isDiditConfigured, diditEnUso, verificacionConDiditActiva, diditConfigProblem, createDiditSession, getDiditDecision, verifyDiditWebhook, applyKycStatus, isManualKycUnlocked, getKycMaxAttempts } from "../services/didit.js";
import { identidadSuficiente, correoConfirmado } from "../services/identidadDeclarada.js";
import twitterOAuth from "../services/twitterOAuth.js";
import { sanearRubros, sanearZonas, sanearRadio, sanearPunto, rolDeLaCuenta, esTrabajador } from "../../shared/perfiles/zonaDeTrabajo.js";

/** Contraseña nueva: al menos 6 caracteres y un símbolo (shared/seguridad/clave.ts; las claves que ya existen no se tocan). */
const claveNueva = (valor: unknown): true => {
  const motivo = motivoDeClaveDebil(valor);
  if (motivo) throw new Error(motivo);
  return true;
};

const router = express.Router();

// LoginDevice is not yet implemented in the SQL migration
const LoginDevice: any = null;

// ── Email verification helper ─────────────────────────────────────────────────
import crypto from 'crypto';
import { fallaDe } from "../services/avisarFalla.js";
import { huellaDeDni } from '../utils/dniCifrado.js';

function generateVerificationToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

async function sendVerificationEmailToUser(user: User): Promise<void> {
  const token = generateVerificationToken();
  user.verificationToken = token;
  user.verificationTokenExpiry = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24h
  await user.save();
  const url = `${config.clientUrl || 'http://localhost:5173'}/verify-email?token=${token}`;
  await emailService.sendVerificationEmail(user.email, user.name, url).catch(() => {});
}

// Generar JWT Token (legacy - para compatibilidad)
const generateToken = (id: string): string => {
  const options: SignOptions = {
    expiresIn: config.jwtExpire as unknown as number | `${number}${"ms" | "s" | "m" | "h" | "d"}`,
  };

  return jwt.sign({ id }, config.jwtSecret as Secret, options);
};

/**
 * Deja la sesión del ingreso social en una cookie httpOnly (la página no la puede leer). Antes también viajaba en la dirección de retorno
 * (`/auth/callback?token=<sesión>`), y una dirección queda escrita en los registros de nginx y de Cloudflare, en el historial del navegador y en lo que mida
 * cualquier script de un tercero: quien la leyera podía entrar como esa persona. Mismos atributos que la cookie del ingreso con correo.
 */
function guardarSesionEnCookie(res: Response, token: string): void {
  res.cookie('token', token, {
    httpOnly: true,
    secure: config.nodeEnv === 'production',
    sameSite: 'lax',
    maxAge: 30 * 24 * 60 * 60 * 1000, // 30 días
  });
}

/** A dónde vuelve la persona después de Google, Facebook o X: la pantalla de retorno, sin ningún dato de la sesión en la dirección. */
function direccionDeRetornoSocial(necesitaCompletarElRegistro: boolean): string {
  return `${config.clientUrl}/auth/callback${necesitaCompletarElRegistro ? '?needsDni=true' : ''}`;
}

/** ¿Están libres este correo y este usuario? Lo comparten el POST (el dato viaja en el cuerpo) y el GET viejo (en la dirección). */
async function comprobarDisponibilidad(emailEntrada: unknown, usernameEntrada: unknown, res: Response): Promise<void> {
  try {
    const email = typeof emailEntrada === 'string' ? emailEntrada.trim().toLowerCase() : undefined;
    const username = typeof usernameEntrada === 'string' ? usernameEntrada.trim().toLowerCase() : undefined;

    const result: { emailAvailable?: boolean; usernameAvailable?: boolean } = {};
    if (email) {
      const exists = await User.findOne({ where: { email }, attributes: ['id'] });
      result.emailAvailable = !exists;
    }
    if (username) {
      const exists = await User.findOne({ where: { username }, attributes: ['id'] });
      result.usernameAvailable = !exists;
    }
    res.json({ success: true, ...result });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
}

// @route   POST /api/auth/check-availability
// @desc    Chequeo en vivo de disponibilidad de email/username para el registro. El correo va en el CUERPO: en la dirección
//          quedaba en los registros de nginx y de Cloudflare por cada correo que alguien empezó a escribir.
// @access  Public (rate-limited por el apiLimiter global)
router.post("/check-availability", async (req: Request, res: Response): Promise<void> => {
  await comprobarDisponibilidad(req.body?.email, req.body?.username, res);
});

// @route   GET /api/auth/check-availability
// @desc    Lo usan las pestañas abiertas antes del cambio a POST. Se puede borrar en la próxima versión: ninguna pantalla lo llama.
// @access  Public
router.get("/check-availability", async (req: Request, res: Response): Promise<void> => {
  await comprobarDisponibilidad(req.query.email, req.query.username, res);
});

// @route   POST /api/auth/register
// @desc    Registrar nuevo usuario
// @access  Public
router.post(
  "/register",
  authLimiter,
  ...limitadoresDeCorreos,
  [
    // En el registro en pasos (`pasos: true`) solo se piden correo, contraseña y términos: el nombre, el usuario y el DNI salen del
    // documento (Didit) y se completan después.
    body("name").if((_v: any, { req }: any) => req.body?.pasos !== true).trim().notEmpty().withMessage("El nombre es requerido"),
    body("username")
      .if((_v: any, { req }: any) => req.body?.pasos !== true)
      .trim()
      .notEmpty()
      .withMessage("El nombre de usuario es requerido")
      .isLength({ min: 3, max: 30 })
      .withMessage("El nombre de usuario debe tener entre 3 y 30 caracteres")
      .matches(/^[a-zA-Z0-9._]+$/)
      .withMessage("El nombre de usuario solo puede contener letras, números, puntos y guiones bajos")
      .not()
      .matches(/^[._]|[._]$/)
      .withMessage("El nombre de usuario no puede empezar ni terminar con punto o guión bajo")
      .not()
      .matches(/[._]{2,}/)
      .withMessage("El nombre de usuario no puede tener puntos o guiones bajos consecutivos"),
    body("email").isEmail().withMessage("Email inválido"),
    body("password").custom(claveNueva),
    body("dni")
      .if((_v: any, { req }: any) => req.body?.pasos !== true)
      .trim()
      .notEmpty()
      .withMessage("El DNI es requerido")
      .isLength({ min: 7, max: 9 })
      .withMessage("El DNI debe tener entre 7 y 9 dígitos")
      .isNumeric()
      .withMessage("El DNI debe contener solo números"),
    body("termsAccepted", "Debes aceptar los términos y condiciones")
      .custom((value) => value === true)
      .withMessage("Debes aceptar los términos y condiciones"),
  ],
  async (req: Request, res: Response): Promise<void> => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json({
          success: false,
          message: errors.array().map((e: any) => String(e.msg)).filter((v, i, a) => v && a.indexOf(v) === i).join('. ') || 'Datos inválidos',
          errors: errors.array(),
        });
        return;
      }

      const { name: nombreCrudo, username: usuarioCrudo, email: emailCrudo, password, phone, dni, termsAccepted, referralCode, cbu, invitationCode, accountType, workCategories, workAnyCategory } = req.body;
      const registroEnPasos = req.body?.pasos === true;
      // Paso 1 del registro en pasos: datos provisorios, que la persona completa al terminar la verificación de identidad.
      const name: string = registroEnPasos ? 'Nuevo usuario' : nombreCrudo;
      const username: string = registroEnPasos ? await usuarioProvisorio() : usuarioCrudo;
      // El correo se compara y se guarda en minúscula y sin espacios: el modelo ya lo pasaba a minúscula al crear, pero
      // esta búsqueda no, así que "Juan@x.com" pasaba el control de duplicados y el INSERT chocaba después con el
      // índice único (un 500 con el mensaje de la base).
      const email = sanitizeEmail(emailCrudo);

      // Verificar si el usuario ya existe por email
      const existingUser = await User.findOne({ where: { email } });
      if (existingUser) {
        res.status(400).json({
          success: false,
          message: "El email ya está registrado",
        });
        return;
      }

      // Verificar si el username ya existe
      const existingUsername = await User.findOne({ where: { username: username.toLowerCase() } });
      if (existingUsername) {
        res.status(400).json({
          success: false,
          message: "El nombre de usuario ya está en uso",
        });
        return;
      }

      // El DNI es la clave de la cuenta: no se repite. Se guarda solo el número (sin puntos ni espacios).
      const dniLimpio = dni ? normalizarDni(dni) : dni;
      if (dniLimpio) {
        // Control mínimo del número escrito a mano (nadie de 99 años o más, nada de números de relleno).
        const imposible = motivoDeDniImposible(dniLimpio);
        if (imposible) {
          res.status(400).json({ success: false, code: 'DNI_NO_VALIDO', field: 'dni', message: imposible });
          return;
        }
        const dniUsado = await User.findOne({ where: { dniHash: huellaDeDni(dniLimpio) } as any, attributes: ['id'] });
        if (dniUsado) {
          res.status(400).json({
            success: false,
            code: 'DNI_EN_USO',
            field: 'dni',
            message: "Este DNI ya está registrado en otra cuenta. Si es tuyo, iniciá sesión; si creés que es un error, escribinos desde el Centro de ayuda.",
          });
          return;
        }
      }

      // Bloquear el re-registro con una identidad (email o DNI) baneada.
      // El registro persiste para la historia de la app; recuperar la cuenta va por soporte.
      try {
        const bannedWhere: any[] = [{ email: (email || '').toLowerCase().trim() }];
        if (dniLimpio) bannedWhere.push({ dniHash: huellaDeDni(dniLimpio) });
        const bannedIdentity = await BannedIdentity.findOne({
          where: { isActive: true, [Op.or]: bannedWhere },
        });
        if (bannedIdentity) {
          res.status(403).json({
            success: false,
            code: 'IDENTITY_BANNED',
            message: "Esta identidad está suspendida en DOAPP. Si creés que es un error o querés recuperar tu cuenta, escribí a soporte.",
          });
          return;
        }
      } catch (e: any) {
        console.warn('[register] banned-identity check skipped:', e?.message);
      }

      // Verificar código de referido si se proporcionó
      // El mismo campo sirve para el código de un referido (8 letras y números) y para un código de FAMILIA (FAM-…, con o sin el prefijo): primero se mira si es de un
      // referido; si no, si es un código de familia que se puede usar. Solo si no es ninguno de los dos se rechaza.
      let referrer = null;
      let usaCodigoDeFamilia = false;
      if (referralCode) {
        referrer = await User.findOne({ where: { referralCode: String(referralCode).trim().toUpperCase() } });
        if (!referrer) {
          usaCodigoDeFamilia = await esCodigoDeFamiliaDisponible(referralCode);
          if (!usaCodigoDeFamilia) {
            res.status(400).json({
              success: false,
              field: "referralCode",
              message: "Ese código no es válido o ya no se puede usar. Si es de familia, revisalo: son 8 letras y números, con o sin «FAM-» adelante.",
            });
            return;
          }
        }
      }

      // Validar CBU si se proporcionó (debe tener 22 dígitos)
      let bankingInfo = undefined;
      if (cbu) {
        const cleanCbu = cbu.replace(/\D/g, '');
        if (cleanCbu.length === 22) {
          bankingInfo = {
            cbu: cleanCbu,
          };
        }
        // Si el CBU no tiene 22 dígitos, simplemente lo ignoramos (es opcional)
      }

      // Crear usuario
      const user = await User.create({
        name,
        username: username.toLowerCase(),
        email,
        password,
        phone,
        dni: dniLimpio,
        termsAccepted,
        termsAcceptedAt: termsAccepted ? new Date() : undefined,
        referredBy: referrer?.id,
        bankingInfo,
        registrationPending: registroEnPasos,
        // «Quiero…»: cliente, trabajador o ambos; el trabajador elige sus rubros (o «cualquier rubro»). Sin elegir, cliente.
        ...(accountType ? { role: rolDeLaCuenta(accountType) } : {}),
        ...(accountType && esTrabajador(rolDeLaCuenta(accountType)) ? { workCategories: sanearRubros(workCategories), workAnyCategory: workAnyCategory === true } : {}),
      });
      // Contratos libres de comisión de lanzamiento (las primeras cuentas). No frena el alta si falla.
      await otorgarContratosLibres(String(user.id));

      // Código de familia (0% de comisión): se activa con la cuenta recién creada. Si alguien lo usó justo en el medio, la cuenta queda creada y se le cuenta.
      let familia: { aplicada: boolean; mensaje: string } | undefined;
      if (usaCodigoDeFamilia) {
        const r = await activarCodigoDeFamilia(String(user.id), referralCode);
        familia = r.ok ? { aplicada: true, mensaje: 'Plan Familia activado: 0% de comisión en tus contratos.' } : { aplicada: false, mensaje: `No se pudo activar el código de familia: ${r.message}. Podés probar de nuevo desde Configuración.` };
      }

      // Crear registro de referido si existe
      if (referrer) {
        await Referral.create({
          referrerId: referrer.id,
          referredUserId: user.id,
          referralCode: referralCode.toUpperCase(),
          usedCode: referralCode.toUpperCase(),
          status: "registered",
          registeredAt: new Date(),
          metadata: {
            ipAddress: getClientIp(req),
            userAgent: req.headers["user-agent"],
          },
        });

        // Incrementar contador de referidos del referrer
        referrer.totalReferrals += 1;
        await referrer.save();
      }

      // Invitación de un creador de contenido (T&C 7.11): se canjea con la cuenta recién creada. Si no sirve, la cuenta queda
      // creada igual y se le cuenta el motivo (el enlace ya se validó antes de llegar acá, pero pudo usarse mientras tanto).
      let invitacion: { aplicada: boolean; mensaje: string; hasta?: Date } | undefined;
      if (invitationCode) {
        try {
          const r = await canjearInvitacion(String(user.id), invitationCode);
          invitacion = r.ok === false
            ? { aplicada: false, mensaje: r.mensaje }
            : { aplicada: true, hasta: r.hasta, mensaje: `Invitación aplicada: no pagás comisión por tus contratos como Cliente hasta el ${r.hasta.toLocaleDateString('es-AR')}.` };
        } catch (e: any) {
          console.error('[register] no se pudo canjear la invitación:', e?.message);
          invitacion = { aplicada: false, mensaje: 'No pudimos aplicar la invitación. Probá canjearla de nuevo desde el enlace con tu sesión iniciada.' };
        }
      }

      // Send email verification (non-blocking)
      await sendVerificationEmailToUser(user);

      // La web pide `sinSesion`: el ingreso con correo exige el correo verificado, así que registrarse NO deja la sesión abierta.
      // Antes quedaba la cookie puesta aunque la pantalla pidiera revisar el correo, y con volver atrás la persona entraba sin haber
      // verificado nada. (La app del celular sigue recibiendo la sesión: su flujo de bienvenida la necesita.)
      if (req.body?.sinSesion === true && !registroEnPasos) {
        res.status(201).json({
          success: true,
          requiresEmailVerification: true,
          invitacion,
          familia,
          user: { id: user.id, name: user.name, username: user.username, email: user.email },
        });
        return;
      }

      // Generar token
      const token = generateToken(user.id.toString());

      // Set token in httpOnly cookie
      res.cookie('token', token, {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        maxAge: 30 * 24 * 60 * 60 * 1000 // 30 días
      });

      res.status(201).json({
        success: true,
        token, // Mantener para compatibilidad temporal
        requiresEmailVerification: true,
        invitacion,
        familia,
        user: {
          id: user.id, // Alias for compatibility
          name: user.name,
          username: user.username,
          email: user.email,
          phone: user.phone,
          avatar: user.avatar,
          rating: user.rating,
          reviewsCount: user.reviewsCount,
          completedJobs: user.completedJobs,
          role: user.role,
          adminRole: user.adminRole,
          permissions: user.permissions,
          membershipTier: user.membershipTier,
          hasMembership: user.hasMembership,
          balance: user.balanceArs,
          registrationPending: !!(user as any).registrationPending,
          // El cliente guarda ESTE usuario sin volver a pedirlo: sin esto, la pantalla de «completar registro» no sabía si Didit está apagado y pedía verificar (2026-11-11).
          capabilities: {
            verificacionConDidit: verificacionConDiditActiva(),
            identidadSuficiente: identidadSuficiente(user as any),
            correoConfirmado: correoConfirmado(user as any),
            manualKyc: isManualKycUnlocked(user as any),
          },
        },
      });
    } catch (error: any) {
      res.status(500).json({
        success: false,
        message: error.message || "Error del servidor",
      });
    }
  }
);

// @route   POST /api/auth/login
// @desc    Login de usuario
// @access  Public
router.post(
  "/login",
  authLimiter,
  [
    // Se entra con el correo O con el nombre de usuario (pedido del dueño, 2026-11-12). El campo se sigue llamando `email` por las apps ya instaladas.
    body("email").isString().trim().notEmpty().withMessage("Ingresá tu usuario o tu email"),
    body("password").notEmpty().withMessage("La contraseña es requerida"),
  ],
  async (req: Request, res: Response): Promise<void> => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json({
          success: false,
          message: errors.array().map((e: any) => String(e.msg)).filter((v, i, a) => v && a.indexOf(v) === i).join('. ') || 'Datos inválidos',
          errors: errors.array(),
        });
        return;
      }

      const { email: emailCrudo, password, deviceFingerprint } = req.body;
      // Con «@» es un correo; sin «@», un nombre de usuario (los usuarios se guardan en minúsculas y no llevan «@»).
      const identificador = sanitizeEmail(emailCrudo);
      const where = identificador.includes('@') ? { email: identificador } : { username: identificador };

      // Buscar usuario con password
      const user = await User.scope('withSecrets').findOne({
        where,
        attributes: { include: ['password'] }
      });

      const bcrypt = await import('bcryptjs');
      // UN solo mensaje para "no existe la cuenta", "la cuenta no tiene contraseña" y "contraseña incorrecta". Antes
      // decía "No existe una cuenta con este email" o "Contraseña incorrecta" según el caso: cualquiera podía
      // averiguar qué correos tienen cuenta. Y se compara SIEMPRE contra un hash (el de un usuario falso si no hay
      // cuenta): sin eso, una cuenta inexistente respondía en milisegundos y una existente tardaba lo de bcrypt, y
      // el tiempo de respuesta delataba lo mismo.
      const HASH_DE_RELLENO = '$2b$12$hQ4it2sPDyqqRplaqoVA6.p6ARkmZktpF9qwN9RVR.TpYg1rUa6Nu';
      const hashAComparar = user?.password || HASH_DE_RELLENO;
      const isMatch = await bcrypt.compare(String(password), hashAComparar).catch(() => false);

      if (!user || !user.password || !isMatch) {
        res.status(401).json({
          success: false,
          message: "Usuario/email o contraseña incorrectos",
          field: "password"
        });
        return;
      }

      // Una cuenta unificada con otra (la misma persona con dos documentos) no inicia sesión: se entra con la principal. Va DESPUÉS de comprobar la
      // contraseña: antes, el mensaje le diría a cualquiera qué correos tienen cuenta.
      if ((user as any).mergedIntoId) {
        res.status(403).json({
          success: false,
          code: 'CUENTA_UNIFICADA',
          message: "Esta cuenta se unificó con otra tuya. Iniciá sesión con tu cuenta principal.",
        });
        return;
      }

      // Verificar que el email esté verificado
      if (!user.isVerified) {
        res.status(403).json({
          success: false,
          message: "Debés verificar tu email antes de ingresar. Revisá tu casilla de correo.",
          emailNotVerified: true,
          email: user.email,
        });
        return;
      }

      // Registrar dispositivo y login
      const clientIp = getClientIp(req);
      const userAgent = req.headers["user-agent"] || "unknown";

      // TODO: Temporarily disabled LoginDevice and anomalyDetection during debugging
      /*
      if (deviceFingerprint) {
        await (LoginDevice as any).recordLogin(
          user.id,
          deviceFingerprint,
          clientIp,
          userAgent
        );
      }

      // Detectar login anómalo
      const anomalyResult = await anomalyDetection.detectAnomalousLogin({
        userId: user.id as any,
        ipAddress: clientIp,
        userAgent,
        deviceFingerprint,
        timestamp: new Date(),
        success: true,
      });

      // Si es altamente sospechoso, bloquear
      if (anomalyResult.shouldBlock) {
        res.status(403).json({
          success: false,
          message: "Login bloqueado por actividad sospechosa. Revisa tu email para más detalles.",
          code: "SUSPICIOUS_LOGIN_BLOCKED",
        });
        return;
      }
      */

      // Actualizar último login
      user.lastLogin = new Date();
      user.lastLoginIp = clientIp;
      await user.save();

      // Generar token
      const token = generateToken(user.id.toString());

      // Set token in httpOnly cookie (más seguro que localStorage)
      res.cookie('token', token, {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        maxAge: 30 * 24 * 60 * 60 * 1000 // 30 días
      });

      const userData = {
        id: user.id,
        name: user.name,
        username: user.username,
        email: user.email,
        phone: user.phone,
        avatar: user.avatar,
        rating: user.rating,
        reviewsCount: user.reviewsCount,
        completedJobs: user.completedJobs,
        role: user.role,
        adminRole: user.adminRole,
        permissions: user.permissions,
        isVerified: user.isVerified,
        debeAceptarTerminos: debeAceptarTerminos((user as any).termsVersion),
        onboardingCompleted: user.onboardingCompleted,
        interests: user.interests,
        workCategories: user.workCategories,
        workAnyCategory: user.workAnyCategory,
        workZones: user.workZones,
        workRadiusKm: user.workRadiusKm,
        workLatitude: user.workLatitude,
        workLongitude: user.workLongitude,
        membershipType: user.membershipTier,   // alias para frontend
        membershipTier: user.membershipTier,
        hasMembership: user.hasMembership,
        isPremiumVerified: user.isPremiumVerified,
        // Cuántos contratos libres de comisión puede usar ahora (el del mes de las primeras cuentas + los premios) y hasta cuándo dura el del mes.
        freeContractsRemaining: contratosLibresDisponibles(user as any).total,
        contratosLibres: contratosLibresDisponibles(user as any),
        registrationPending: !!(user as any).registrationPending,
        referralDiscountActive: (user as any).referralDiscountActive,
        monthlyContractsUsed: user.proContractsUsedThisMonth,
        monthlyFreeContractsLimit: (user as any).monthlyFreeContractsLimit,
        balance: user.balanceArs,
        bankingInfo: user.bankingInfo ? {
          accountHolder: user.bankingInfo.accountHolder,
          bankType: user.bankingInfo.bankType,
          bankName: user.bankingInfo.bankName,
          accountType: user.bankingInfo.accountType,
          cbu: user.bankingInfo.cbu ? user.getMaskedCBU() : undefined,
          alias: user.bankingInfo.alias,
        } : undefined,
        notificationPreferences: user.notificationPreferences,
        referralCode: user.referralCode,
        hasFamilyPlan: user.hasFamilyPlan,
        availabilitySchedule: user.availabilitySchedule,
        isAvailabilityPublic: user.isAvailabilityPublic,
        // Same phase/capability block /auth/me returns.
        //
        // Without it the first session after signing in had no beta banner, no
        // beta tag, and withBetaTier() in useAuth had nothing to key off — so a
        // user was not SUPER PRO until they happened to reload. The moment
        // someone logs in is exactly when the beta has to be legible.
        platform: await getPhaseInfo(),
        effectiveMembershipTier: await getEffectiveTier(user.membershipTier, (user as any).adminRole),
        capabilities: {
          phoneVerification: await telefonoSePuedeVerificar(),
          manualKyc: isManualKycUnlocked(user as any),
          // Verificación con documento y selfie (Didit) encendida o apagada, y si esta cuenta ya puede publicar/postularse/cobrar (verificada, o con DNI mientras está apagada).
          verificacionConDidit: verificacionConDiditActiva(),
          identidadSuficiente: identidadSuficiente(user as any),
          correoConfirmado: correoConfirmado(user as any),
        },
        kycStatus: (user as any).kycStatus,
        kycAttempts: (user as any).kycAttempts ?? 0,
        kycMaxAttempts: getKycMaxAttempts(),
        dniVerified: (user as any).dniVerified,
        phoneVerified: (user as any).phoneVerified,
        credibility: user.getCredibilityInfo?.({ exigeTelefono: await telefonoCuentaParaLaCredibilidad() }),
      };

      const response: any = {
        success: true,
        token, // Mantener para compatibilidad temporal
        user: userData,
      };

      // Añadir advertencia si hay anomalía
      // TODO: Temporarily disabled during debugging
      /*
      if (anomalyResult.isAnomalous) {
        response.warning = {
          message: "Hemos detectado actividad inusual en este login",
          riskLevel: anomalyResult.riskLevel,
        };
      }
      */

      res.json(response);
    } catch (error: any) {
      res.status(500).json({
        success: false,
        message: error.message || "Error del servidor",
      });
    }
  }
);

// @route   POST /api/auth/aceptar-terminos
// @desc    Spec 009, T27 (R5): acepta la versión vigente de los Términos. Tiene que mandar esa versión: si cambió mientras la leía, 409.
// @access  Private (libre aunque falte aceptar)
router.post("/aceptar-terminos", protect, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const version = typeof req.body?.version === 'string' ? req.body.version : '';
    if (version !== VERSION_DE_LOS_TERMINOS) {
      res.status(409).json({
        success: false,
        code: 'VERSION_DISTINTA',
        version: VERSION_DE_LOS_TERMINOS,
        message: 'Los Términos cambiaron mientras los leías. Volvé a cargar la página para ver la versión vigente.',
      });
      return;
    }
    const ahora = new Date();
    await User.update({ termsVersion: VERSION_DE_LOS_TERMINOS, termsAccepted: true, termsAcceptedAt: ahora } as any, { where: { id: req.user.id } });
    // Quien acepta ya leyó el cambio: el cartel de ese cambio no se le muestra después.
    try {
      const { cambioVigente, claveDelCambio } = await import('../../shared/legal/cambiosDePoliticas.js');
      const { marcarVisto } = await import('../services/momentos.js');
      await marcarVisto(String(req.user.id), claveDelCambio(cambioVigente().version), ahora);
    } catch (e: any) {
      console.warn('[aceptar-terminos] no se marcó el cartel como visto:', e?.message);
    }
    res.json({ success: true, data: { version: VERSION_DE_LOS_TERMINOS, aceptadoEl: ahora.toISOString() } });
  } catch (error: any) {
    console.error('[aceptar-terminos]', error?.message);
    res.status(500).json({ success: false, message: 'No pudimos guardar tu aceptación. Probá de nuevo en un momento.' });
  }
});

// @route   GET /api/auth/me
// @desc    Obtener usuario actual
// @access  Private
router.get("/me", protect, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const user = await User.findByPk(req.user.id as string);

    // Antes cada llamada fabricaba un token nuevo de 7 días y lo devolvía en el cuerpo (para el tiempo real): quedaba al alcance de cualquier script de la página.
    // Ahora no se devuelve ninguno: la web usa solo la cookie httpOnly, también en el socket (auditoría de seguridad, 2026-11-24).
    res.json({
      success: true,
      user: {
        id: (user?.id as unknown as string), // Alias for compatibility
        name: user?.name,
        username: user?.username,
        email: user?.email,
        phone: user?.phone,
        avatar: user?.avatar,
        bio: user?.bio,
        rating: user?.rating,
        reviewsCount: user?.reviewsCount,
        completedJobs: user?.completedJobs,
        puntualidadRating: user?.puntualidadRating,
        presencialidadRating: user?.presencialidadRating,
        comoPersonaRating: user?.comoPersonaRating,
        precioJustoRating: user?.precioJustoRating,
        calidadTrabajoRating: user?.calidadTrabajoRating,
        profesionalidadRating: user?.profesionalidadRating,
        doerRating: user?.doerRating,
        doerReviewsCount: user?.doerReviewsCount,
        clientRating: user?.clientRating,
        clientReviewsCount: user?.clientReviewsCount,
        ratingBreakdown: user?.ratingBreakdown,
        role: user?.role,
        adminRole: user?.adminRole,
        permissions: user?.permissions,
        isVerified: user?.isVerified,
        termsVersion: (user as any)?.termsVersion ?? null,
        debeAceptarTerminos: debeAceptarTerminos((user as any)?.termsVersion),
        interests: user?.interests,
        workCategories: user?.workCategories,
        workAnyCategory: user?.workAnyCategory,
        workZones: user?.workZones,
        workRadiusKm: user?.workRadiusKm,
        workLatitude: user?.workLatitude,
        workLongitude: user?.workLongitude,
        onboardingCompleted: user?.onboardingCompleted,
        address: user?.address,
        bankingInfo: user?.bankingInfo ? {
          accountHolder: user.bankingInfo.accountHolder,
          bankType: user.bankingInfo.bankType,
          bankName: user.bankingInfo.bankName,
          accountType: user.bankingInfo.accountType,
          // Return masked CBU for security
          cbu: user.bankingInfo.cbu ? user.getMaskedCBU() : undefined,
          alias: user.bankingInfo.alias,
        } : undefined,
        dontAskBankingInfo: user?.dontAskBankingInfo,
        // Escalera de cancelaciones (T&C 9.4). Al propio usuario se le muestra
        // siempre: tiene que saber que esta suspendido ANTES de intentar
        // postularse, no descubrirlo con un 403.
        cancellationMarkUntil: (user as any)?.cancellationMarkUntil ?? null,
        suspendedFromApplyingUntil: (user as any)?.suspendedFromApplyingUntil ?? null,
        // Owner's own data → return the DNI/CUIT decrypted (it's stored encrypted)
        legalInfo: user?.legalInfo
          ? { ...user.legalInfo, idNumber: user.getDecryptedIdNumber?.() ?? user.legalInfo.idNumber }
          : undefined,
        notificationPreferences: user?.notificationPreferences,
        referralCode: user?.referralCode,
        freeContractsRemaining: user ? contratosLibresDisponibles(user as any).total : undefined,
        contratosLibres: user ? contratosLibresDisponibles(user as any) : undefined,
        totalReferrals: user?.totalReferrals,
        membershipTier: user?.membershipTier,
        hasMembership: user?.hasMembership,
        isPremiumVerified: user?.isPremiumVerified,
        balance: user?.balanceArs,
        hasFamilyPlan: user?.hasFamilyPlan,
        familyCodeId: user?.familyCodeId,
        dni: user?.dni,
        dniVerified: (user as any)?.dniVerified,
        // Owner-only: lets Configuración show which documents are already on file.
        dniPhotoFront: (user as any)?.dniPhotoFront,
        dniPhotoBack: (user as any)?.dniPhotoBack,
        needsDni: !user?.dni && (!!user?.googleId || !!user?.facebookId), // True if OAuth user without DNI
        registrationPending: !!(user as any)?.registrationPending, // falta verificar la identidad y completar los datos
        availabilitySchedule: user?.availabilitySchedule,
        isAvailabilityPublic: user?.isAvailabilityPublic,
        profession: user?.profession,
        licenseNumber: user?.licenseNumber,
        licenseCategory: user?.licenseCategory,
        licenseCertNumber: user?.licenseCertNumber,
        // Nunca la referencia interna: sólo las direcciones por las que el dueño puede abrir sus archivos encriptados.
        ...presentarArchivosDeLaMatricula(user as any, true),
        licenseVerified: user?.licenseVerified,
        licenseVerificationStatus: (user as any)?.licenseVerificationStatus,
        licenseRejectedReason: (user as any)?.licenseRejectedReason,
        personalPairingCode: (user as any)?.personalPairingCode,
        // Credibility ladder
        selfieUrl: (user as any)?.selfieUrl,
        phoneVerified: (user as any)?.phoneVerified,
        insuranceDocumentUrl: (user as any)?.insuranceDocumentUrl,
        insuranceVerified: (user as any)?.insuranceVerified,
        insuranceVerificationStatus: (user as any)?.insuranceVerificationStatus,
        insuranceRejectedReason: (user as any)?.insuranceRejectedReason,
        kycStatus: (user as any)?.kycStatus,
        credibility: user?.getCredibilityInfo({ exigeTelefono: await telefonoCuentaParaLaCredibilidad() }),
        // Channels the deployment can actually deliver on. The clients gate
        // pending-task prompts on these so a task is never shown as required
        // while the backend has no way to let the user complete it.
        capabilities: {
          phoneVerification: await telefonoSePuedeVerificar(),
          // Manual document upload stays hidden until Didit has actually failed
          // this user as many times as the Didit workflow allows.
          manualKyc: isManualKycUnlocked(user as any),
          // Verificación con documento y selfie (Didit) encendida o apagada, y si esta cuenta ya puede publicar/postularse/cobrar (verificada, o con DNI mientras está apagada).
          verificacionConDidit: verificacionConDiditActiva(),
          identidadSuficiente: identidadSuficiente(user as any),
          correoConfirmado: correoConfirmado(user as any),
        },
        kycAttempts: (user as any)?.kycAttempts ?? 0,
        kycMaxAttempts: getKycMaxAttempts(),
        // Platform phase. Exposed on the user payload rather than a separate
        // call so every screen that renders pricing already has it, and the
        // beta notice cannot be forgotten on one of them.
        platform: await getPhaseInfo(),
        // During the beta everyone gets SUPER PRO features. The stored tier is
        // left untouched — this is what the UI should gate on, so that when the
        // beta ends people fall back to what they actually pay for.
        effectiveMembershipTier: await getEffectiveTier(user?.membershipTier, (user as any)?.adminRole),
      },
    });
  } catch (error: any) {
    console.error('❌ Error in GET /auth/me for user', req.user?.id, ':', error);
    res.status(500).json({
      success: false,
      message: error.message || "Error del servidor",
    });
  }
});

// @route   PUT /api/auth/complete-registration
// @desc    Completar registro con DNI (para usuarios de OAuth)
// @access  Private
router.put("/complete-registration", protect, [
  body("dni").notEmpty().withMessage("DNI es requerido")
    .custom((v) => dniValido(v)).withMessage("El DNI debe tener entre 7 y 9 dígitos, solo números"),
], async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      res.status(400).json({
        success: false,
        message: errors.array().map((e: any) => String(e.msg)).filter((v, i, a) => v && a.indexOf(v) === i).join('. ') || 'Datos inválidos',
        errors: errors.array(),
      });
      return;
    }

    const dni = normalizarDni(req.body.dni);

    // Control mínimo del número escrito a mano (nadie de 99 años o más, nada de números de relleno).
    const imposible = motivoDeDniImposible(dni);
    if (imposible) {
      res.status(400).json({ success: false, code: "DNI_NO_VALIDO", field: "dni", message: imposible });
      return;
    }

    // Check if DNI is already in use
    const existingUser = await User.findOne({ where: { dniHash: huellaDeDni(dni) } as any });
    if (existingUser && existingUser.id !== req.user.id) {
      res.status(400).json({
        success: false,
        code: "DNI_EN_USO",
        field: "dni",
        message: "Este DNI ya está registrado en otra cuenta",
      });
      return;
    }

    const user = await User.findByPk(req.user.id as string);
    if (!user) {
      res.status(404).json({
        success: false,
        message: "Usuario no encontrado",
      });
      return;
    }

    // Verificado con Didit, el DNI no se cambia desde acá (igual que en Configuración).
    if ((user as any).dniVerified && user.dni && String(user.dni) !== dni) {
      res.status(400).json({
        success: false,
        code: "DNI_VERIFICADO",
        message: "Tu DNI ya está verificado con Didit y no se puede cambiar desde acá.",
      });
      return;
    }

    await user.update({ dni });

    res.json({
      success: true,
      message: "DNI registrado exitosamente",
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        dni: user.dni,
        needsDni: false,
      },
    });
  } catch (error: any) {
    res.status(500).json({
      success: false,
      message: error.message || "Error del servidor",
    });
  }
});

// @route   PUT /api/auth/update
// @desc    Actualizar perfil de usuario
// @access  Private
router.put("/update", protect, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { name, phone, bio, avatar, username, address } = req.body;

    const user = await User.findByPk(req.user.id as string);
    if (!user) {
      res.status(404).json({ success: false, message: "Usuario no encontrado" });
      return;
    }

    // Validate username uniqueness if changing
    if (username && username !== user.username) {
      const existing = await User.findOne({ where: { username: username.toLowerCase() } });
      if (existing) {
        res.status(400).json({ success: false, message: "El nombre de usuario ya está en uso" });
        return;
      }
    }

    const updateData: any = { name, phone, bio };
    if (avatar !== undefined) updateData.avatar = avatar;
    if (username) updateData.username = username.toLowerCase().trim();
    if (address) updateData.address = address;

    await user.update(updateData);

    res.json({
      success: true,
      user: {
        id: (user?.id as unknown as string),
        name: user?.name,
        username: user?.username,
        email: user?.email,
        phone: user?.phone,
        avatar: user?.avatar,
        bio: user?.bio,
        address: user?.address,
        rating: user?.rating,
        reviewsCount: user?.reviewsCount,
        completedJobs: user?.completedJobs,
        role: user?.role,
      },
    });
  } catch (error: any) {
    res.status(500).json({
      success: false,
      message: error.message || "Error del servidor",
    });
  }
});

// @route   POST /api/auth/onboarding
// @desc    Completar onboarding y guardar intereses del usuario
// @access  Private
router.post("/onboarding", protect, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { interests, onboardingCompleted } = req.body;

    const user = await User.findByPk(req.user.id as string);
    if (user) {
      await user.update({
        interests: interests || [],
        onboardingCompleted: onboardingCompleted || true
      });
    }

    res.json({
      success: true,
      user: {
        id: (user?.id as unknown as string), // Alias for compatibility
        name: user?.name,
        email: user?.email,
        interests: user?.interests,
        onboardingCompleted: user?.onboardingCompleted,
      },
    });
  } catch (error: any) {
    res.status(500).json({
      success: false,
      message: error.message || "Error del servidor",
    });
  }
});

// @route   POST /api/auth/onboarding-tooltips
// @desc    Guardar progreso del tutorial de tooltips
// @access  Private
router.post("/onboarding-tooltips", protect, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { completed, skipped } = req.body;

    // For now, we just acknowledge - the actual state is stored in localStorage
    // This endpoint can be extended to save tooltip progress in DB if needed

    res.json({
      success: true,
      message: completed ? 'Tutorial completado' : 'Tutorial saltado',
      data: {
        completed,
        skipped,
      },
    });
  } catch (error: any) {
    res.status(500).json({
      success: false,
      message: error.message || "Error del servidor",
    });
  }
});

// @route   PUT /api/auth/settings
// @desc    Actualizar configuración completa del usuario con audit logs
// @access  Private
router.put("/settings", protect, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const {
      name,
      username,
      phone,
      bio,
      address,
      bankingInfo,
      dontAskBankingInfo,
      legalInfo,
      dni,
      interests,
      notificationPreferences,
      availabilitySchedule,
      isAvailabilityPublic,
      profession,
      licenseNumber,
      licenseCategory,
      licenseCertNumber,
      workCategories,
      workAnyCategory,
      workZones,
      workRadiusKm,
      workLatitude,
      workLongitude,
    } = req.body;

    // La biografía: texto de hasta 500 caracteres (el límite estaba solo en la pantalla; el cuerpo admite 10 MB y la ven otras personas). Auditoría 2026-11-24.
    if (bio !== undefined && bio !== null && (typeof bio !== 'string' || bio.length > 500)) {
      res.status(400).json({ success: false, code: 'BIO_MUY_LARGA', message: 'La biografía puede tener hasta 500 caracteres.' });
      return;
    }

    // Obtener usuario actual para comparar cambios
    const oldUser = await User.findByPk(req.user.id as string, {
      attributes: { include: ['bankingInfo'] }
    });

    if (!oldUser) {
      res.status(404).json({
        success: false,
        message: "Usuario no encontrado",
      });
      return;
    }

    // Preparar cambios para audit log
    const changes: { field: string; oldValue: any; newValue: any }[] = [];

    if (name && name !== oldUser.name) {
      changes.push({ field: "name", oldValue: oldUser.name, newValue: name });
    }
    if (phone && phone !== oldUser.phone) {
      changes.push({ field: "phone", oldValue: oldUser.phone || "N/A", newValue: phone });
    }
    if (bio && bio !== oldUser.bio) {
      changes.push({ field: "bio", oldValue: oldUser.bio || "N/A", newValue: bio });
    }
    if (address) {
      if (JSON.stringify(address) !== JSON.stringify(oldUser.address)) {
        changes.push({ field: "address", oldValue: oldUser.address || {}, newValue: address });
      }
    }
    if (bankingInfo) {
      changes.push({
        field: "bankingInfo",
        oldValue: "***", // No registrar datos sensibles en logs
        newValue: "***",
      });
    }
    if (legalInfo) {
      if (JSON.stringify(legalInfo) !== JSON.stringify(oldUser.legalInfo)) {
        changes.push({
          field: "legalInfo",
          oldValue: oldUser.legalInfo || {},
          newValue: legalInfo,
        });
      }
    }
    if (interests && JSON.stringify(interests) !== JSON.stringify(oldUser.interests)) {
      changes.push({ field: "interests", oldValue: oldUser.interests || [], newValue: interests });
    }
    if (notificationPreferences && JSON.stringify(notificationPreferences) !== JSON.stringify(oldUser.notificationPreferences)) {
      changes.push({
        field: "notificationPreferences",
        oldValue: oldUser.notificationPreferences || {},
        newValue: notificationPreferences,
      });
    }

    // DNI (la clave de la cuenta) y CUIL/CUIT. El DNI no se repite y, verificado con Didit, no se cambia a mano.
    let dniFinal: string | null = oldUser.dni ? String(oldUser.dni) : null;
    const errorDeDocumento = (message: string, code: string) => res.status(400).json({ success: false, code, message });
    let nuevoDni: string | undefined;
    if (dni !== undefined && dni !== null) {
      const limpio = normalizarDni(dni);
      // Algo escrito que no es un DNI (por ejemplo letras) se rechaza: no se ignora en silencio.
      if (String(dni).trim() !== '' && !dniValido(dni)) {
        errorDeDocumento('El DNI debe tener entre 7 y 9 dígitos, solo números.', 'DNI_INVALIDO');
        return;
      }
      if (limpio !== (dniFinal || '')) {
        if ((oldUser as any).dniVerified) {
          errorDeDocumento('Tu DNI ya está verificado con Didit y no se puede cambiar desde acá. Si hay un error, escribinos desde el Centro de ayuda.', 'DNI_VERIFICADO');
          return;
        }
        if (!dniValido(limpio)) {
          errorDeDocumento('El DNI debe tener entre 7 y 9 dígitos, solo números.', 'DNI_INVALIDO');
          return;
        }
        const imposible = motivoDeDniImposible(limpio);
        if (imposible) {
          errorDeDocumento(imposible, 'DNI_NO_VALIDO');
          return;
        }
        const usado = await User.findOne({ where: { dniHash: huellaDeDni(limpio), id: { [Op.ne]: oldUser.id } } as any, attributes: ['id'] });
        if (usado) {
          errorDeDocumento('Este DNI ya está registrado en otra cuenta.', 'DNI_EN_USO');
          return;
        }
        changes.push({ field: 'dni', oldValue: dniFinal || 'N/A', newValue: limpio });
        nuevoDni = limpio;
        dniFinal = limpio;
      }
    }
    let legalFinal: any = legalInfo;
    if (legalInfo && typeof legalInfo === 'object') {
      legalFinal = { ...legalInfo };
      const taxId = legalFinal.taxId === undefined || legalFinal.taxId === null ? undefined : String(legalFinal.taxId).trim();
      if (taxId) {
        if (!cuilValido(taxId)) {
          errorDeDocumento(explicarCuilInvalido(taxId) || 'El CUIL/CUIT no es válido: revisá los números.', 'CUIL_INVALIDO');
          return;
        }
        if (!cuilCoincideConDni(taxId, dniFinal)) {
          errorDeDocumento('El CUIL no coincide con tu DNI: el CUIL lleva adentro el número de DNI.', 'CUIL_NO_COINCIDE');
          return;
        }
        legalFinal.taxId = formatearCuil(taxId);
      } else if (taxId === '') {
        legalFinal.taxId = '';
      }
      // El documento de identidad de la cuenta es el DNI: no queda otro número de documento suelto en la información legal.
      legalFinal.idType = 'dni';
      if (dniFinal) legalFinal.idNumber = dniFinal;
    }

    // Actualizar usuario
    const updateData: any = {};
    if (nuevoDni) updateData.dni = nuevoDni;
    if (name) updateData.name = name;
    if (username && username !== oldUser.username) updateData.username = username.toLowerCase().trim();
    if (phone !== undefined) updateData.phone = phone;
    if (bio !== undefined) updateData.bio = bio;
    if (address) updateData.address = address;
    if (bankingInfo) {
      // Merge bankingInfo - preserve existing CBU if not provided in update
      updateData.bankingInfo = {
        ...(oldUser.bankingInfo || {}), // Keep existing values
        ...bankingInfo, // Override with new values
      };
      // If CBU wasn't provided, keep the existing one
      if (!bankingInfo.cbu && oldUser.bankingInfo?.cbu) {
        updateData.bankingInfo.cbu = oldUser.bankingInfo.cbu;
      }

      /**
       * Se sella el cambio de cuenta de destino para el enfriamiento.
       *
       * Sólo cuando el CBU cambia de verdad: corregir el nombre del titular o
       * el alias no habilita a nadie a sacar plata a otro lado, y bloquear
       * retiros por eso sería castigar a quien está ordenando sus datos.
       */
      const cbuAnterior = oldUser.bankingInfo?.cbu;
      const cbuNuevo = updateData.bankingInfo.cbu;
      // Lemon se cobra con el $lemontag, el alias o el CVU: cambiar cualquiera de los tres cambia a dónde va la plata.
      const { esLemon: esDeLemon, normalizarLemonTag, huellaDelDestino: huella } = await import('../../shared/pagos/destinoDeRetiro.js');
      let cambioElDestinoDeLemon = false;
      if (esDeLemon(updateData.bankingInfo.bankName)) {
        const bi = updateData.bankingInfo;
        const tag = bi.lemonTag ? normalizarLemonTag(bi.lemonTag) : '';
        if (tag && !/^\$[a-z0-9._-]{3,30}$/.test(tag)) {
          res.status(400).json({ success: false, message: 'El $lemontag tiene que empezar con $ y tener entre 3 y 30 letras, números, punto, guion o guion bajo.' });
          return;
        }
        if (!tag && !bi.alias && !bi.cbu) {
          res.status(400).json({ success: false, message: 'Para cobrar en Lemon cargá tu $lemontag, tu alias o tu CVU.' });
          return;
        }
        updateData.bankingInfo.lemonTag = tag || undefined;
        const anterior = oldUser.bankingInfo || {};
        cambioElDestinoDeLemon = huella({ bankName: 'Lemon', cbu: bi.cbu, alias: bi.alias, lemonTag: tag }) !== huella({ bankName: anterior.bankName, cbu: anterior.cbu, alias: anterior.alias, lemonTag: anterior.lemonTag });
      }
      if ((cbuNuevo && cbuNuevo !== cbuAnterior) || cambioElDestinoDeLemon) {
        updateData.bankingInfoUpdatedAt = new Date();

        const { logMoneyEvent } = await import('../utils/auditLog.js');
        await logMoneyEvent({
          action: 'BANKING_INFO_CHANGED',
          actor: `user:${oldUser.id}`,
          severity: 'high',
          description:
            'El usuario cambió su cuenta bancaria de destino. Los retiros quedan en enfriamiento.',
          userId: String(oldUser.id),
          cuentas: {
            // Sólo los últimos cuatro dígitos: alcanzan para reconocer la cuenta
            // en una discusión y no convierten al registro en una lista de CBUs.
            cbuAnteriorUlt4: cbuAnterior ? String(cbuAnterior).slice(-4) : null,
            cbuNuevoUlt4: cbuNuevo ? String(cbuNuevo).slice(-4) : null,
          },
          metadata: { ip: req.ip, userAgent: req.get('user-agent') },
        });
      }
    }
    if (dontAskBankingInfo !== undefined) updateData.dontAskBankingInfo = dontAskBankingInfo;
    if (legalInfo) updateData.legalInfo = legalFinal;
    if (interests) updateData.interests = interests;
    // Rubros y zona de trabajo (se sanean: solo rubros que existen, zonas con nombre, radios razonables).
    if (workCategories !== undefined) updateData.workCategories = sanearRubros(workCategories);
    if (workAnyCategory !== undefined) updateData.workAnyCategory = workAnyCategory === true;
    if (workZones !== undefined) updateData.workZones = sanearZonas(workZones);
    if (workRadiusKm !== undefined) updateData.workRadiusKm = sanearRadio(workRadiusKm);
    if (workLatitude !== undefined || workLongitude !== undefined) {
      const punto = sanearPunto(workLatitude, workLongitude);
      updateData.workLatitude = punto?.lat ?? null;
      updateData.workLongitude = punto?.lng ?? null;
    }
    if (notificationPreferences) updateData.notificationPreferences = notificationPreferences;
    if (availabilitySchedule !== undefined) updateData.availabilitySchedule = availabilitySchedule;
    if (isAvailabilityPublic !== undefined) updateData.isAvailabilityPublic = isAvailabilityPublic;
    if (profession !== undefined) updateData.profession = profession || null;
    if (licenseNumber !== undefined) updateData.licenseNumber = licenseNumber || null;
    if (licenseCategory !== undefined) updateData.licenseCategory = licenseCategory || null;
    if (licenseCertNumber !== undefined) updateData.licenseCertNumber = licenseCertNumber || null;

    const user = await User.findByPk(req.user.id as string);
    if (user) {
      await user.update(updateData);
    }

    // Crear audit log si hubo cambios
    if (changes.length > 0) {
      await (createAuditLog as any)({
        userId: req.user.id,
        action: "user.settings_updated",
        entity: "user",
        entityId: (req.user.id as any).toString(),
        description: `User updated their settings (${changes.length} changes)`,
        ipAddress: getClientIp(req),
        userAgent: getUserAgent(req),
        changes,
        metadata: {
          changedFields: changes.map(c => c.field),
        },
      });
    }

    // Get fresh user data to return
    const updatedUser = await User.findByPk(req.user.id as string);

    res.json({
      success: true,
      user: {
        id: (updatedUser?.id as unknown as string), // Alias for compatibility
        name: updatedUser?.name,
        email: updatedUser?.email,
        phone: updatedUser?.phone,
        bio: updatedUser?.bio,
        avatar: updatedUser?.avatar,
        rating: updatedUser?.rating,
        reviewsCount: updatedUser?.reviewsCount,
        completedJobs: updatedUser?.completedJobs,
        role: updatedUser?.role,
        address: updatedUser?.address,
        bankingInfo: updatedUser?.bankingInfo ? {
          accountHolder: updatedUser.bankingInfo.accountHolder,
          bankType: updatedUser.bankingInfo.bankType,
          bankName: updatedUser.bankingInfo.bankName,
          accountType: updatedUser.bankingInfo.accountType,
          // Return masked CBU for security
          cbu: updatedUser.bankingInfo.cbu ? updatedUser.getMaskedCBU() : undefined,
          alias: updatedUser.bankingInfo.alias,
        } : undefined,
        dontAskBankingInfo: updatedUser?.dontAskBankingInfo,
        legalInfo: updatedUser?.legalInfo,
        interests: updatedUser?.interests,
        workCategories: updatedUser?.workCategories,
        workAnyCategory: updatedUser?.workAnyCategory,
        workZones: updatedUser?.workZones,
        workRadiusKm: updatedUser?.workRadiusKm,
        workLatitude: updatedUser?.workLatitude,
        workLongitude: updatedUser?.workLongitude,
        notificationPreferences: updatedUser?.notificationPreferences,
        availabilitySchedule: updatedUser?.availabilitySchedule,
        isAvailabilityPublic: updatedUser?.isAvailabilityPublic,
      },
    });
  } catch (error: any) {
    res.status(500).json({
      success: false,
      message: error.message || "Error del servidor",
    });
  }
});

// PUT /api/auth/mode – toggle worker/client mode on user role
router.put('/mode', protect, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { mode } = req.body; // 'doer' | 'client' | 'both'
    const validModes = ['doer', 'client', 'both'];
    if (!mode || !validModes.includes(mode)) {
      res.status(400).json({ success: false, message: 'Modo inválido. Usa: doer, client, both' });
      return;
    }

    const user = await User.findByPk(req.user.id as string);
    if (!user) {
      res.status(404).json({ success: false, message: 'Usuario no encontrado' });
      return;
    }

    await user.update({ role: mode });

    res.json({ success: true, message: 'Modo actualizado correctamente', role: mode });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// --- Rutas de Autenticación Social ---

// Google
// `?origen=app` lo manda la app del celular: el ingreso se hace en el navegador y al terminar se le entrega un código de un solo
// uso para canjear por la sesión (ver services/ingresoDesdeApp.ts). Sin eso, todo sigue igual que para la web.
router.get("/google", (req: Request, res: Response, next: NextFunction) => {
  const opciones: Record<string, unknown> = { scope: ["profile", "email"] };
  if (req.query.origen === "app") opciones.state = estadoDeLaApp(req.query.desafio);
  // Enlazar Google a la cuenta actual (desde Configuración → Seguridad): el token firmado viaja en `state` (ver services/vincularCuentaSocial.ts).
  else if (typeof req.query.vincular === "string" && req.query.vincular) opciones.state = `link:${req.query.vincular}`;
  passport.authenticate("google", opciones)(req, res, next);
});

router.get(
  "/google/callback",
  passport.authenticate("google", {
    failureRedirect: `${config.clientUrl}/login?error=social_failed`,
    session: false,
  }),
  // Si algo falla al buscar o vincular la cuenta, la persona vuelve al ingreso con una explicación (antes veía el JSON de un 500 en
  // la dirección del servidor). El detalle queda en el registro del servidor.
  (err: any, req: Request, res: Response, _next: NextFunction) => {
    console.error('❌ Google callback:', err?.name, err?.message);
    fallaDe('ingreso', `Google: ${err?.message || err?.name || 'error al volver del ingreso'}`);
    const base = `${config.clientUrl}/login?error=social_failed&motivo=servidor`;
    res.redirect(leerEstadoDeLaApp(req.query.state).esApp ? `${base}&origen=app` : base);
  },
  async (req: Request, res: Response) => {
    const user = req.user as any;

    // Enlazar Google a una cuenta existente: no es un ingreso, no se emite ninguna sesión.
    if (user?.__vincular) {
      res.clearCookie(COOKIE_DE_VINCULO, { path: "/" });
      // Desde la app: no se enlaza acá; se deja un código para que la app lo confirme con su sesión.
      if (user.__app) {
        const puente = `${config.clientUrl}/auth/app-return`;
        res.redirect(user.userId ? `${puente}?vinculo=${guardarVinculoPendiente(String(user.userId), "google", String(user.googleId), user.avatar)}&proveedor=google` : `${puente}?vinculo_error=vencido`);
        return;
      }
      const base = `${config.clientUrl}/settings?tab=security`;
      if (!user.userId) { res.redirect(`${base}&vinculo_error=vencido`); return; }
      try {
        const r = await vincularCuenta(user.userId, "google", user.googleId, { avatar: user.avatar });
        res.redirect(r === "ok" || r === "ya_vinculada" ? `${base}&vinculado=google` : `${base}&vinculo_error=${r}`);
      } catch (e: any) {
        console.error("❌ Enlazar Google:", e?.message);
        res.redirect(`${base}&vinculo_error=servidor`);
      }
      return;
    }

    // Desde la app: no se pone la sesión en ningún enlace, se entrega un código de un solo uso a una página puente.
    const desdeLaApp = leerEstadoDeLaApp(req.query.state);
    if (desdeLaApp.esApp) {
      res.redirect(`${config.clientUrl}/auth/app-return?codigo=${emitirCodigoDeApp(String(user.id), Date.now(), desdeLaApp.desafio)}`);
      return;
    }

    // La sesión viaja en una cookie httpOnly, NO en la dirección (queda en los registros del servidor y de Cloudflare).
    guardarSesionEnCookie(res, generateToken((user.id as unknown as string)));
    res.redirect(direccionDeRetornoSocial(!user.dni));
  }
);

// @route   POST /api/auth/app-login-code
// @desc    La app canjea el código de un solo uso (que le dejó el ingreso con Google/X) por su sesión
// @access  Public (el código es la credencial: 2 minutos, un solo uso)
router.post("/app-login-code", authLimiter, async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = canjearCodigoDeApp(req.body?.codigo, Date.now(), req.body?.verificador);
    if (!userId) {
      res.status(400).json({ success: false, message: "El ingreso venció o ya se usó. Volvé a intentarlo." });
      return;
    }
    const user = await User.findByPk(userId);
    if (!user || (user as any).isBanned) {
      res.status(400).json({ success: false, message: "No se pudo iniciar sesión con esta cuenta." });
      return;
    }
    res.json({ success: true, token: generateToken(String(user.id)), needsDni: !user.dni });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// Facebook
router.get(
  "/facebook",
  passport.authenticate("facebook", { scope: ["email", "public_profile"] })
);

router.get(
  "/facebook/callback",
  passport.authenticate("facebook", {
    failureRedirect: `${config.clientUrl}/login?error=social_failed`,
    session: false,
  }),
  (req: Request, res: Response) => {
    const user = req.user as any;
    // Igual que Google y X: la sesión va en una cookie httpOnly, no en la dirección.
    guardarSesionEnCookie(res, generateToken((user.id as unknown as string)));
    res.redirect(direccionDeRetornoSocial(!user.dni));
  }
);

// Facebook Token Authentication (for SDK login)
router.post("/facebook/token", async (req: Request, res: Response): Promise<void> => {
  try {
    const { accessToken, userID } = req.body;

    if (!accessToken || !userID) {
      res.status(400).json({
        success: false,
        message: "Access token y userID son requeridos",
      });
      return;
    }

    // Verify the token with Facebook Graph API
    const response = await fetch(
      `https://graph.facebook.com/me?fields=id,name,email,picture&access_token=${accessToken}`
    );

    const fbUser = await response.json() as any;

    if (fbUser.error || fbUser.id !== userID) {
      res.status(401).json({
        success: false,
        message: "Token de Facebook inválido",
      });
      return;
    }

    // Check if user exists
    let user = await User.findOne({ where: { facebookId: fbUser.id } });

    if (!user) {
      // Create new user
      user = await User.create({
        facebookId: fbUser.id,
        name: fbUser.name,
        email: fbUser.email,
        avatar: fbUser.picture?.data?.url,
        isVerified: true,
        termsAccepted: true,
        termsAcceptedAt: new Date(),
      });
      await otorgarContratosLibres(String(user.id));
    }

    // Update last login
    user.lastLogin = new Date();
    user.lastLoginIp = getClientIp(req);
    await user.save();

    // Generate tokens
    const token = generateAccessToken((user.id as unknown as string));
    const refreshToken = await generateRefreshToken(
      (user.id as unknown as string),
      getClientIp(req),
      req.headers["user-agent"]
    );

    // La web usa la cookie httpOnly; la app, el token del cuerpo.
    guardarSesionEnCookie(res, token);
    res.json({
      success: true,
      token,
      refreshToken,
      user: {
        id: (user as any).id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        avatar: user.avatar,
        rating: user.rating,
        reviewsCount: user.reviewsCount,
        completedJobs: user.completedJobs,
        role: user.role,
      },
    });
  } catch (error: any) {
    res.status(500).json({
      success: false,
      message: error.message || "Error del servidor",
    });
  }
});

// ============================================
// Twitter/X OAuth 2.0
// ============================================

// @route   GET /api/auth/twitter
// @desc    Initiate Twitter OAuth 2.0 flow
// @access  Public
router.get("/twitter", (req: Request, res: Response): void => {
  try {
    if (!twitterOAuth.isTwitterOAuthConfigured()) {
      fallaDe('ingreso', 'X: no se pudo completar el ingreso.');
      res.redirect(`${config.clientUrl}/login?error=twitter_not_configured`);
      return;
    }

    const { url, state } = twitterOAuth.generateAuthUrl();

    console.log('🐦 Twitter OAuth initiated, state:', state.substring(0, 8) + '...');

    // Store state in cookie for verification
    // Use sameSite: 'none' with secure: true for cross-site redirects
    res.cookie('twitter_oauth_state', state, {
      httpOnly: true,
      secure: true, // Required for sameSite: 'none'
      sameSite: 'none', // Required for cross-site cookie
      maxAge: 10 * 60 * 1000, // 10 minutes
      path: '/',
    });
    // Desde la app del celular se entrega un código de un solo uso en vez de la sesión (ver services/ingresoDesdeApp.ts).
    if (typeof req.query.vincular === 'string' && req.query.vincular) {
      res.cookie('twitter_oauth_vincular', req.query.vincular, { httpOnly: true, secure: true, sameSite: 'none', maxAge: 10 * 60 * 1000, path: '/' });
    } else {
      res.clearCookie('twitter_oauth_vincular', { path: '/' });
    }
    if (req.query.origen === 'app') {
      res.cookie('twitter_oauth_origen', 'app', { httpOnly: true, secure: true, sameSite: 'none', maxAge: 10 * 60 * 1000, path: '/' });
      // El desafío de la app (hash de su secreto) viaja en una cookie de este mismo recorrido: ver services/ingresoDesdeApp.ts.
      if (esDesafioValido(req.query.desafio)) res.cookie('twitter_oauth_desafio', req.query.desafio, { httpOnly: true, secure: true, sameSite: 'none', maxAge: 10 * 60 * 1000, path: '/' });
      else res.clearCookie('twitter_oauth_desafio', { path: '/' });
    } else {
      res.clearCookie('twitter_oauth_origen', { path: '/' });
      res.clearCookie('twitter_oauth_desafio', { path: '/' });
    }

    res.redirect(url);
  } catch (error: any) {
    console.error('Twitter OAuth initiation error:', error);
    fallaDe('ingreso', 'X: no se pudo completar el ingreso.');
    res.redirect(`${config.clientUrl}/login?error=twitter_oauth_failed`);
  }
});

// @route   GET /api/auth/twitter/callback
// @desc    Twitter OAuth 2.0 callback
// @access  Public
router.get("/twitter/callback", async (req: Request, res: Response): Promise<void> => {
  try {
    const { code, state, error: oauthError } = req.query;

    // Check for OAuth error
    if (oauthError) {
      console.error('Twitter OAuth error:', oauthError);
      res.redirect(`${config.clientUrl}/login?error=twitter_oauth_denied`);
      return;
    }

    // Verify state to prevent CSRF
    const storedState = req.cookies?.twitter_oauth_state;
    console.log('🐦 Twitter callback - state from URL:', state ? (state as string).substring(0, 8) + '...' : 'MISSING');
    console.log('🐦 Twitter callback - state from cookie:', storedState ? storedState.substring(0, 8) + '...' : 'MISSING');
    console.log('🐦 Twitter callback - all cookies:', Object.keys(req.cookies || {}));

    if (!state || state !== storedState) {
      console.error('🐦 State mismatch! URL state:', state, 'Cookie state:', storedState);
      res.redirect(`${config.clientUrl}/login?error=twitter_oauth_state_mismatch`);
      return;
    }

    // Clear the state cookie
    res.clearCookie('twitter_oauth_state');

    if (!code || typeof code !== 'string') {
      res.redirect(`${config.clientUrl}/login?error=twitter_oauth_no_code`);
      return;
    }

    // Exchange code for tokens
    const tokens = await twitterOAuth.exchangeCodeForTokens(code, state as string);

    // Get user profile
    const twitterUser = await twitterOAuth.getUserProfile(tokens.accessToken);

    // Enlazar X a una cuenta existente (desde Configuración → Seguridad): no es un ingreso y no se crea ninguna cuenta.
    const vinculo = req.cookies?.twitter_oauth_vincular;
    if (vinculo) {
      res.clearCookie('twitter_oauth_vincular', { path: '/' });
      res.clearCookie(COOKIE_DE_VINCULO, { path: '/' });
      // Desde la app: no hay cookie del navegador; se deja un código que la app confirma con su sesión.
      const quienApp = leerVinculoDeApp(vinculo, 'twitter');
      if (quienApp) {
        res.redirect(`${config.clientUrl}/auth/app-return?vinculo=${guardarVinculoPendiente(quienApp, 'twitter', String(twitterUser.id), twitterUser.profileImageUrl)}&proveedor=twitter`);
        return;
      }
      const base = `${config.clientUrl}/settings?tab=security`;
      const quien = leerVinculo(vinculo, req.cookies?.[COOKIE_DE_VINCULO], 'twitter');
      if (!quien) { res.redirect(`${base}&vinculo_error=vencido`); return; }
      const r = await vincularCuenta(quien, 'twitter', String(twitterUser.id), { avatar: twitterUser.profileImageUrl });
      res.redirect(r === 'ok' || r === 'ya_vinculada' ? `${base}&vinculado=twitter` : `${base}&vinculo_error=${r}`);
      return;
    }

    // Find or create user
    let user = await User.findOne({ where: { twitterId: twitterUser.id } });

    if (!user) {
      // Generate a unique username based on Twitter username
      let username = twitterUser.username.toLowerCase();
      const existingUsername = await User.findOne({ where: { username } });
      if (existingUsername) {
        username = `${username}_${Date.now().toString(36)}`;
      }

      // Create new user
      user = await User.create({
        twitterId: twitterUser.id,
        name: twitterUser.name,
        username,
        email: '', // Twitter doesn't provide email in v2 API without additional permissions
        avatar: twitterUser.profileImageUrl,
        isVerified: true,
        termsAccepted: true,
        termsAcceptedAt: new Date(),
        registrationPending: true, // falta verificar la identidad y completar los datos (también el correo)
      });
      await otorgarContratosLibres(String(user.id));

      console.log(`✅ New user created via Twitter: ${user.id}`);
    } else {
      // Update avatar if changed
      if (twitterUser.profileImageUrl && twitterUser.profileImageUrl !== user.avatar) {
        user.avatar = twitterUser.profileImageUrl;
      }
    }

    // Update last login
    user.lastLogin = new Date();
    user.lastLoginIp = getClientIp(req);
    await user.save();

    if (req.cookies?.twitter_oauth_origen === 'app') {
      res.clearCookie('twitter_oauth_origen', { path: '/' });
      const desafioDeLaApp = req.cookies?.twitter_oauth_desafio;
      res.clearCookie('twitter_oauth_desafio', { path: '/' });
      res.redirect(`${config.clientUrl}/auth/app-return?codigo=${emitirCodigoDeApp(String(user.id), Date.now(), esDesafioValido(desafioDeLaApp) ? desafioDeLaApp : undefined)}`);
      return;
    }

    // La sesión va en una cookie httpOnly, no en la dirección ni en el registro (antes se escribían los primeros caracteres del token).
    guardarSesionEnCookie(res, generateToken(user.id as string));
    res.redirect(direccionDeRetornoSocial(!user.dni));
  } catch (error: any) {
    console.error('Twitter OAuth callback error:', error);
    fallaDe('ingreso', 'X: no se pudo completar el ingreso.');
    res.redirect(`${config.clientUrl}/login?error=twitter_oauth_failed`);
  }
});

// ============================================
// Facebook GDPR Compliance Endpoints
// ============================================

// @route   POST /api/auth/facebook/data-deletion
// @desc    Handle Facebook data deletion request (GDPR)
// @access  Public (called by Facebook)
router.post("/facebook/data-deletion", async (req: Request, res: Response): Promise<void> => {
  try {
    const { signed_request } = req.body;

    if (!signed_request) {
      res.status(400).json({ error: "signed_request is required" });
      return;
    }

    // La firma se VERIFICA con el secreto de la app (antes se descartaba): cualquiera que conociera el
    // facebookId de alguien podía desvincularle la cuenta con un POST anónimo.
    const data = leerSignedRequestDeFacebook(signed_request, process.env.FACEBOOK_APP_SECRET);
    if (!data) {
      res.status(400).json({ error: "invalid signed_request" });
      return;
    }
    const userId = data.user_id;

    if (!userId) {
      res.status(400).json({ error: "user_id not found in request" });
      return;
    }

    // Find user by Facebook ID
    const user = await User.findOne({ where: { facebookId: userId } });

    // Generate confirmation code for Facebook
    const confirmationCode = `DOAPP_DEL_${Date.now()}_${userId.slice(-6)}`;

    if (user) {
      // Clear Facebook-related data (but keep user for audit trail)
      // null y no undefined: Sequelize IGNORA los undefined al guardar, y la columna nunca se limpiaba.
      (user as any).facebookId = null;
      await user.save();

      console.log(`[GDPR] Facebook data deleted for user: ${user.id}`);

      try {
        await createAuditLog({
          userId: user.id as string,
          action: "data_deletion_request",
          entity: "user",
          entityId: user.id as string,
          metadata: {
            facebookId: userId,
            confirmationCode,
            timestamp: new Date().toISOString(),
            source: "facebook",
          },
          ipAddress: getClientIp(req),
          userAgent: getUserAgent(req),
        } as any);
      } catch (auditError) {
        // La auditoría no debe impedir que Facebook reciba su confirmación.
        console.error("[GDPR] No se pudo registrar la auditoría:", auditError);
      }

      if (user.email) {
        try {
          await emailService.sendEmail({
            to: user.email,
            subject: "Tu cuenta de Facebook fue desvinculada - DOAPP",
            html: `<p>Hola ${user.name}, procesamos tu solicitud de eliminación de datos de Facebook. Código de confirmación: <strong>${confirmationCode}</strong></p><p>Fecha: ${new Date().toLocaleDateString("es-AR")}</p>`,
          });
          // El código de confirmación va solo en el correo.
          await avisarEnDoapp({ userId: String(user.id), titulo: 'Tu cuenta de Facebook fue desvinculada', mensaje: 'Procesamos tu pedido de eliminación de los datos de Facebook. El código de confirmación está en el correo.', ruta: '/settings', categoria: 'user' });
        } catch (emailError) {
          console.error("[GDPR] No se pudo enviar el correo de confirmación:", emailError);
        }
      }
    }

    // Facebook expects this specific response format
    res.json({
      url: `${config.clientUrl}/data-deletion?code=${confirmationCode}`,
      confirmation_code: confirmationCode
    });
  } catch (error: any) {
    console.error("[GDPR] Facebook data deletion error:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

// @route   POST /api/auth/facebook/deauthorize
// @desc    Handle Facebook deauthorize callback
// @access  Public (called by Facebook)
router.post("/facebook/deauthorize", async (req: Request, res: Response): Promise<void> => {
  try {
    const { signed_request } = req.body;

    if (!signed_request) {
      res.status(400).json({ error: "signed_request is required" });
      return;
    }

    // Misma verificación de firma que en data-deletion.
    const data = leerSignedRequestDeFacebook(signed_request, process.env.FACEBOOK_APP_SECRET);
    if (!data) {
      res.status(400).json({ error: "invalid signed_request" });
      return;
    }
    const userId = data.user_id;

    if (userId) {
      // Find user by Facebook ID and clear the connection
      const user = await User.findOne({ where: { facebookId: userId } });

      if (user) {
        (user as any).facebookId = null; // null, no undefined (Sequelize ignora undefined al guardar)
        await user.save();

        console.log(`[OAuth] Facebook deauthorized for user: ${user.id}`);
      }
    }

    // Facebook just needs a 200 OK response
    res.status(200).json({ success: true });
  } catch (error: any) {
    console.error("[OAuth] Facebook deauthorize error:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

// @route   POST /api/auth/refresh
// @desc    Renovar access token con refresh token
// @access  Public
router.post("/refresh", authLimiter, async (req: Request, res: Response): Promise<void> => {
  try {
    const { refreshToken: token } = req.body;

    if (!token) {
      res.status(400).json({
        success: false,
        message: "Refresh token es requerido",
      });
      return;
    }

    const tokens = await refreshAccessToken(token, getClientIp(req));

    if (!tokens) {
      res.status(401).json({
        success: false,
        message: "Refresh token inválido o expirado",
      });
      return;
    }

    res.json({
      success: true,
      token: tokens.accessToken,
      refreshToken: tokens.refreshToken,
    });
  } catch (error: any) {
    res.status(500).json({
      success: false,
      message: error.message || "Error del servidor",
    });
  }
});

// @route   POST /api/auth/logout
// @desc    Cerrar sesión (revocar refresh token)
// @access  Private
router.post("/logout", protect, async (req: AuthRequest, res: Response): Promise<void> => {
  res.clearCookie("panel", { path: "/" });
  try {
    const { refreshToken: token } = req.body ?? {};

    if (token) {
      await revokeRefreshToken(token, getClientIp(req), "Logged out");
    }

    // Clear httpOnly cookie
    res.clearCookie('token', {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax'
    });

    res.json({
      success: true,
      message: "Sesión cerrada correctamente",
    });
  } catch (error: any) {
    res.status(500).json({
      success: false,
      message: error.message || "Error del servidor",
    });
  }
});

// @route   POST /api/auth/logout-all
// @desc    Cerrar todas las sesiones
// @access  Private
router.post("/logout-all", protect, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    await revokeAllUserTokens(req.user.id, "Logged out from all devices");
    // Este dispositivo también queda afuera: sin sus cookies, como en el cierre de sesión de uno solo.
    res.clearCookie("panel", { path: "/" });
    res.clearCookie('token', { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax' });

    res.json({
      success: true,
      message: "Todas las sesiones cerradas correctamente",
    });
  } catch (error: any) {
    res.status(500).json({
      success: false,
      message: error.message || "Error del servidor",
    });
  }
});

// @route   GET /api/auth/verify-email
// @desc    Verificar email con token
// @access  Public
router.get("/verify-email", async (req: Request, res: Response): Promise<void> => {
  try {
    const { token } = req.query as { token: string };
    if (!token) { res.status(400).json({ success: false, message: "Token requerido" }); return; }

    const user = await User.findOne({ where: { verificationToken: token } });
    if (!user) { res.status(400).json({ success: false, message: "Token inválido o expirado" }); return; }
    if (user.verificationTokenExpiry && new Date() > user.verificationTokenExpiry) {
      res.status(400).json({ success: false, message: "El token expiró. Solicitá uno nuevo." }); return;
    }

    user.isVerified = true;
    user.verificationToken = undefined;
    user.verificationTokenExpiry = undefined;
    await user.save();
    // El beneficio de lanzamiento pide el correo confirmado: quien terminó el registro y recién ahora lo confirma lo recibe en este momento (no hace nada si no corresponde).
    await otorgarContratosLibres(String(user.id));

    res.json({ success: true, message: "Email verificado correctamente. Ya podés iniciar sesión." });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// @route   POST /api/auth/resend-verification
// @desc    Reenviar email de verificación
// @access  Public
router.post("/resend-verification",
  // Sin límite: cualquiera podía mandarle correos de verificación a cualquier casilla, sin tope.
  ...limitadoresDeCorreos,
  [body("email").isEmail().withMessage("Email inválido")],
  async (req: Request, res: Response): Promise<void> => {
    try {
      const email = sanitizeEmail(req.body.email);
      const user = await User.findOne({ where: { email } });
      if (!user) {
        // Don't reveal if user exists
        res.json({ success: true, message: "Si el email está registrado, te enviamos un nuevo enlace." });
        return;
      }
      if (user.isVerified) {
        res.json({ success: true, message: "Tu email ya está verificado." });
        return;
      }
      await sendVerificationEmailToUser(user);
      res.json({ success: true, message: "Te enviamos un nuevo enlace de verificación." });
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message });
    }
  }
);

// @route   POST /api/auth/forgot-password
// @desc    Solicitar reset de contraseña
// @access  Public
router.post(
  "/forgot-password",
  authLimiter,
  ...limitadoresDeCorreos,
  [
    body("email").isEmail().withMessage("Email inválido"),
  ],
  async (req: Request, res: Response): Promise<void> => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json({
          success: false,
          message: errors.array().map((e: any) => String(e.msg)).filter((v, i, a) => v && a.indexOf(v) === i).join('. ') || 'Datos inválidos',
          errors: errors.array(),
        });
        return;
      }

      const email = sanitizeEmail(req.body.email);

      // Buscar usuario
      const user = await User.findOne({ where: { email } });
      if (!user) {
        // Por seguridad, no revelamos si el email existe o no
        res.json({
          success: true,
          message: "Si el email existe, recibirás un enlace de recuperación",
        });
        return;
      }

      // Generar token de reset
      const resetData = await (PasswordResetToken as any).generateToken(
        user.id,
        getClientIp(req),
        req.headers["user-agent"]
      );

      // Enviar email con link de reset (solo pasar el token, el email service construye la URL)
      await emailService.sendPasswordResetEmail(
        user.email,
        user.name,
        resetData.token
      );

      res.json({
        success: true,
        message: "Si el email existe, recibirás un enlace de recuperación",
      });
    } catch (error: any) {
      console.error("Error en forgot-password:", error);
      res.status(500).json({
        success: false,
        message: "Error al procesar la solicitud",
      });
    }
  }
);

// @route   POST /api/auth/reset-password
// @desc    Reset de contraseña con token
// @access  Public
router.post(
  "/reset-password",
  authLimiter,
  [
    body("token").notEmpty().withMessage("Token es requerido"),
    body("newPassword").custom(claveNueva),
  ],
  async (req: Request, res: Response): Promise<void> => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json({
          success: false,
          message: errors.array().map((e: any) => String(e.msg)).filter((v, i, a) => v && a.indexOf(v) === i).join('. ') || 'Datos inválidos',
          errors: errors.array(),
        });
        return;
      }

      const { token, newPassword } = req.body;

      // Sin registrar el token ni datos de otros tokens (regla 6: los tokens no se escriben en registros).

      // Verificar token
      const resetToken = await (PasswordResetToken as any).verifyToken(token);

      if (!resetToken) {
        res.status(400).json({
          success: false,
          message: "Token inválido o expirado",
        });
        return;
      }

      // Obtener usuario
      const user = await User.findByPk(resetToken.userId);
      if (!user) {
        res.status(404).json({
          success: false,
          message: "Usuario no encontrado",
        });
        return;
      }

      // El token se gasta ANTES de cambiar la clave y en un solo paso: con dos pedidos a la vez con el mismo enlace, el segundo ya no lo encuentra sin usar.
      const [gastados] = await PasswordResetToken.update({ used: true, usedAt: new Date() } as any, { where: { id: resetToken.id, used: false } as any });
      if (!gastados) {
        res.status(400).json({ success: false, message: "Token inválido o expirado" });
        return;
      }

      // Actualizar contraseña
      user.password = newPassword;
      await user.save();

      // Revocar todas las sesiones activas por seguridad
      await revokeAllUserTokens(user.id as any, "Password reset");

      // Enviar email de confirmación
      await emailService.sendPasswordChangedEmail(user.email, user.name);
      await avisarEnDoapp({ userId: String(user.id), titulo: 'Se cambió tu contraseña', mensaje: 'La contraseña de tu cuenta se cambió. Si no fuiste vos, escribinos desde el Centro de ayuda.', ruta: '/help', tipo: 'warning', categoria: 'user' });

      res.json({
        success: true,
        message: "Contraseña actualizada correctamente",
      });
    } catch (error: any) {
      console.error("Error en reset-password:", error);
      res.status(500).json({
        success: false,
        message: "Error al procesar la solicitud",
      });
    }
  }
);

// @route   POST /api/auth/set-password
// @desc    Establecer contraseña para usuarios OAuth (Google, etc.)
// @access  Private
router.post(
  "/set-password",
  protect,
  authLimiter,
  [
    body("newPassword").custom(claveNueva),
    // Sin contraseña actual que pedir, lo que prueba que es la dueña es el código que llega al correo de la cuenta.
    body("code").matches(/^\d{6}$/).withMessage("El código tiene 6 números: está en el correo que te enviamos."),
  ],
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json({ success: false, errors: errors.array() });
        return;
      }

      const user = await User.scope('withSecrets').findByPk(req.user.id);
      if (!user) {
        res.status(404).json({ success: false, message: "Usuario no encontrado" });
        return;
      }

      // Check if user already has a password
      if (user.password && user.password.length > 0) {
        res.status(400).json({
          success: false,
          message: "Ya tienes una contraseña configurada. Usa 'cambiar contraseña' en su lugar.",
        });
        return;
      }

      // Check user has OAuth provider
      if (!user.googleId && !user.facebookId && !user.twitterId) {
        res.status(400).json({
          success: false,
          message: "Esta función es solo para usuarios registrados con redes sociales.",
        });
        return;
      }

      const verificado = verificarCodigoDeClave(String(user.id), req.body.code);
      if (verificado !== "ok") {
        const mensajes = {
          incorrecto: "El código no es correcto.",
          sin_codigo: "El código venció o no pediste uno. Pedí un código nuevo.",
          bloqueado: "Te equivocaste demasiadas veces: el código se anuló. Pedí uno nuevo.",
        } as const;
        res.status(400).json({ success: false, code: verificado.toUpperCase(), message: mensajes[verificado] });
        return;
      }

      const { newPassword } = req.body;
      user.password = newPassword; // BeforeUpdate hook will hash it
      await user.save();

      res.json({
        success: true,
        message: "Contraseña establecida correctamente. Ahora puedes iniciar sesión con email y contraseña.",
      });
    } catch (error: any) {
      console.error("Error en set-password:", error);
      res.status(500).json({ success: false, message: "Error al establecer la contraseña" });
    }
  }
);

// @route   POST /api/auth/change-password
// @desc    Cambiar contraseña (requiere contraseña actual)
// @access  Private
router.post(
  "/change-password",
  protect,
  [
    body("currentPassword").notEmpty().withMessage("Contraseña actual requerida"),
    body("newPassword").custom(claveNueva),
  ],
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json({ success: false, errors: errors.array() });
        return;
      }

      const user = await User.scope('withSecrets').findByPk(req.user.id);
      if (!user) {
        res.status(404).json({ success: false, message: "Usuario no encontrado" });
        return;
      }

      if (!user.password) {
        res.status(400).json({ success: false, message: "No tienes contraseña. Usa 'establecer contraseña'." });
        return;
      }

      const isMatch = await user.comparePassword(req.body.currentPassword);
      if (!isMatch) {
        res.status(400).json({ success: false, message: "La contraseña actual es incorrecta" });
        return;
      }

      user.password = req.body.newPassword;
      await user.save();

      res.json({ success: true, message: "Contraseña actualizada correctamente" });
    } catch (error: any) {
      console.error("Error en change-password:", error);
      res.status(500).json({ success: false, message: "Error al cambiar la contraseña" });
    }
  }
);

// @route   POST /api/auth/social/link-start
// @desc    Empieza el enlace de Google o X con la cuenta actual (Configuración → Seguridad). Devuelve la dirección a abrir.
// @access  Private
router.post("/social/link-start", protect, authLimiter, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const proveedor = req.body?.provider;
    if (!esProveedorVinculable(proveedor)) {
      res.status(400).json({ success: false, message: "Proveedor no válido." });
      return;
    }
    const user = await User.findByPk(req.user.id, { attributes: ["id", "googleId", "twitterId"] });
    if (!user) { res.status(404).json({ success: false, message: "Usuario no encontrado" }); return; }
    if ((proveedor === "google" ? user.googleId : user.twitterId)) {
      res.status(400).json({ success: false, message: "Esa cuenta ya está enlazada." });
      return;
    }
    const disponible = proveedor === "google" ? !!(config.googleClientId && config.googleClientSecret) : twitterOAuth.isTwitterOAuthConfigured();
    if (!disponible) {
      res.status(503).json({ success: false, message: "Este ingreso no está disponible por ahora." });
      return;
    }
    // Desde la app: sin cookie (el navegador del teléfono no la tiene); el enlace se confirma después con la sesión de la app.
    if (req.body?.origen === "app") {
      res.json({ success: true, url: `${config.serverUrl}/api/auth/${proveedor}?vincular=${encodeURIComponent(emitirVinculoDeApp(String(user.id), proveedor))}` });
      return;
    }
    const { token, nonce } = emitirVinculo(String(user.id), proveedor);
    // La cookie ata el enlace al navegador que lo empezó: sin ella (otra persona con el mismo enlace) no se enlaza nada.
    res.cookie(COOKIE_DE_VINCULO, nonce, { httpOnly: true, secure: config.nodeEnv === "production", sameSite: "lax", maxAge: 10 * 60 * 1000, path: "/" });
    res.json({ success: true, url: `${config.serverUrl}/api/auth/${proveedor}?vincular=${encodeURIComponent(token)}` });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// @route   POST /api/auth/social/link-confirm
// @desc    La app confirma el enlace de Google o X que se hizo en el navegador del teléfono (código de un solo uso, 5 minutos).
// @access  Private
router.post("/social/link-confirm", protect, authLimiter, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const p = canjearVinculoPendiente(req.body?.codigo, String(req.user.id));
    if (!p) {
      res.status(400).json({ success: false, message: "El enlace venció, ya se usó o no es de esta cuenta. Volvé a intentarlo desde Seguridad." });
      return;
    }
    const r = await vincularCuenta(String(req.user.id), p.proveedor, p.idExterno, { avatar: p.avatar });
    const nombre = p.proveedor === "google" ? "Google" : "X";
    if (r === "ok" || r === "ya_vinculada") {
      res.json({ success: true, proveedor: p.proveedor, message: `Listo: enlazaste ${nombre} a tu cuenta.` });
      return;
    }
    const mensajes: Record<string, string> = {
      en_uso: `Esa cuenta de ${nombre} ya está enlazada a otra cuenta de DOAPP.`,
      otra_cuenta_vinculada: `Tu cuenta ya tiene otra cuenta de ${nombre} enlazada.`,
      sin_usuario: "No encontramos tu cuenta.",
    };
    res.status(409).json({ success: false, code: r, message: mensajes[r] || "No se pudo enlazar la cuenta." });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// @route   POST /api/auth/password/send-code
// @desc    «No recuerdo mi contraseña actual»: manda un código de 6 números al correo de la cuenta
// @access  Private
router.post("/password/send-code", protect, authLimiter, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const user = await User.findByPk(req.user.id);
    if (!user) { res.status(404).json({ success: false, message: "Usuario no encontrado" }); return; }
    // Sirve tanto para cambiar la contraseña sin la actual como para ESTABLECER la primera (cuentas de Google/X): en los dos casos
    // lo que prueba que es la dueña es el acceso al correo.
    if (!user.email) {
      res.status(400).json({ success: false, message: "Tu cuenta no tiene un correo para enviarte el código." });
      return;
    }
    const r = emitirCodigoDeClave(String(user.id));
    if ("esperarSegundos" in r) {
      res.status(429).json({ success: false, message: `Ya te enviamos un código. Podés pedir otro en ${r.esperarSegundos} segundos.`, esperarSegundos: r.esperarSegundos });
      return;
    }
    await emailService.sendPasswordCodeEmail(user.email, user.name, r.codigo);
    const [local, dominio] = String(user.email).split("@");
    res.json({ success: true, message: `Te enviamos un código a ${local.slice(0, 2)}***@${dominio}. Vale 5 minutos.` });
  } catch (error: any) {
    console.error("Error en password/send-code:", error);
    res.status(500).json({ success: false, message: "No pudimos enviar el código. Probá de nuevo en un momento." });
  }
});

// @route   POST /api/auth/password/change-with-code
// @desc    Cambia la contraseña con el código que llegó al correo (sin pedir la actual); cierra todas las sesiones
// @access  Private
router.post(
  "/password/change-with-code",
  protect,
  authLimiter,
  [
    body("code").matches(/^\d{6}$/).withMessage("El código tiene 6 números"),
    body("newPassword").custom(claveNueva),
  ],
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        res.status(400).json({ success: false, message: errors.array()[0].msg, errors: errors.array() });
        return;
      }
      const user = await User.scope('withSecrets').findByPk(req.user.id);
      if (!user) { res.status(404).json({ success: false, message: "Usuario no encontrado" }); return; }
      if (!user.password) {
        res.status(400).json({ success: false, message: "Todavía no tenés contraseña: usá «Establecer contraseña»." });
        return;
      }

      const r = verificarCodigoDeClave(String(user.id), req.body.code);
      if (r !== "ok") {
        const mensajes = {
          incorrecto: "El código no es correcto.",
          sin_codigo: "El código venció o no pediste uno. Pedí un código nuevo.",
          bloqueado: "Te equivocaste demasiadas veces: el código se anuló. Pedí uno nuevo.",
        } as const;
        res.status(400).json({ success: false, code: r.toUpperCase(), message: mensajes[r] });
        return;
      }

      user.password = req.body.newPassword;
      await user.save();
      await revokeAllUserTokens(user.id as any, "Password change with email code");
      await emailService.sendPasswordChangedEmail(user.email, user.name);
      await avisarEnDoapp({ userId: String(user.id), titulo: 'Se cambió tu contraseña', mensaje: 'La contraseña de tu cuenta se cambió. Si no fuiste vos, escribinos desde el Centro de ayuda.', ruta: '/help', tipo: 'warning', categoria: 'user' });
      res.json({ success: true, message: "Contraseña actualizada. Por seguridad cerramos todas tus sesiones: volvé a iniciar sesión.", logout: true });
    } catch (error: any) {
      console.error("Error en password/change-with-code:", error);
      res.status(500).json({ success: false, message: "Error al cambiar la contraseña" });
    }
  },
);

// @route   GET /api/auth/has-password
// @desc    Check if user has a password set
// @access  Private
router.get("/has-password", protect, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const user = await User.scope('withSecrets').findByPk(req.user.id, { attributes: ['password', 'googleId', 'facebookId', 'twitterId'] });
    res.json({
      success: true,
      hasPassword: !!(user?.password && user.password.length > 0),
      isOAuth: !!(user?.googleId || user?.facebookId || user?.twitterId),
      linked: { google: !!user?.googleId, twitter: !!user?.twitterId, facebook: !!user?.facebookId },
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// @route   GET /api/auth/devices
// @desc    Obtener dispositivos de login del usuario
// @access  Private
router.get("/devices", protect, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const devices = await ((LoginDevice as any) ?? { getUserDevices: async () => [] }).getUserDevices(req.user.id);

    res.json({
      success: true,
      devices: devices.map((device: any) => ({
        id: device.id,
        deviceType: device.deviceType,
        browser: device.browser,
        os: device.os,
        ipAddress: device.ipAddress,
        country: device.country,
        city: device.city,
        lastLoginAt: device.lastLoginAt,
        loginCount: device.loginCount,
        isTrusted: device.isTrusted,
        createdAt: device.createdAt,
      })),
    });
  } catch (error: any) {
    res.status(500).json({
      success: false,
      message: error.message || "Error del servidor",
    });
  }
});

// @route   POST /api/auth/devices/:id/trust
// @desc    Marcar dispositivo como confiable
// @access  Private
router.post("/devices/:id/trust", protect, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const device = await ((LoginDevice as any) ?? { findOne: () => null }).findOne({
      where: {
        id: req.params.id,
        userId: req.user.id,
      }
    });

    if (!device) {
      res.status(404).json({
        success: false,
        message: "Dispositivo no encontrado",
      });
      return;
    }

    device.isTrusted = !device.isTrusted;
    await device.save();

    res.json({
      success: true,
      message: device.isTrusted ? "Dispositivo marcado como confiable" : "Dispositivo desmarcado como confiable",
      device: {
        id: device.id,
        isTrusted: device.isTrusted,
      },
    });
  } catch (error: any) {
    res.status(500).json({
      success: false,
      message: error.message || "Error del servidor",
    });
  }
});

// @route   POST /api/auth/upload-avatar
// @desc    Upload user avatar
// @access  Private
router.post(
  "/upload-avatar",
  protect,
  uploadAvatar,
  verifyMagicBytes,
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      if (!req.file) {
        res.status(400).json({
          success: false,
          message: "No se proporcionó ninguna imagen",
        });
        return;
      }

      const avatarUrl = `/uploads/avatars/${req.file.filename}`;

      // Update user avatar
      const user = await User.findByPk(req.user.id);
      if (user) {
        await user.update({ avatar: avatarUrl });
      }

      res.json({
        success: true,
        avatar: avatarUrl,
        message: "Avatar actualizado exitosamente",
      });
    } catch (error: any) {
      res.status(500).json({
        success: false,
        message: error.message || "Error al subir avatar",
      });
    }
  }
);

// @route   POST /api/auth/upload-cover
// @desc    Upload user cover image
// @access  Private
router.post(
  "/upload-cover",
  protect,
  uploadCover,
  verifyMagicBytes,
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      if (!req.file) {
        res.status(400).json({
          success: false,
          message: "No se proporcionó ninguna imagen",
        });
        return;
      }

      const coverUrl = `/uploads/avatars/${req.file.filename}`;

      // Update user cover image
      const user = await User.findByPk(req.user.id);
      if (user) {
        await user.update({ coverImage: coverUrl });
      }

      res.json({
        success: true,
        coverImage: coverUrl,
        message: "Imagen de portada actualizada exitosamente",
      });
    } catch (error: any) {
      res.status(500).json({
        success: false,
        message: error.message || "Error al subir imagen de portada",
      });
    }
  }
);

// ============================================
// Facebook Data Privacy Callbacks
// ============================================

// @route   POST /api/auth/facebook/deauthorize
// @desc    Handle Facebook app deauthorization
// @access  Public
router.post("/facebook/deauthorize", async (req: Request, res: Response): Promise<void> => {
  try {
    const { signed_request } = req.body;

    if (!signed_request) {
      res.status(400).json({
        success: false,
        message: "signed_request is required",
      });
      return;
    }

    // Parse the signed request (Facebook sends user_id in the payload)
    const [encodedSig, payload] = signed_request.split(".");
    const data = JSON.parse(Buffer.from(payload, "base64").toString("utf-8"));

    const facebookUserId = data.user_id;

    if (facebookUserId) {
      // Find user by Facebook ID
      const user = await User.findOne({ where: { facebookId: facebookUserId } });

      if (user) {
        // Log the deauthorization
        await (createAuditLog as any)({
          userId: user.id as string,
          action: "facebook_deauthorize",
          description: "Facebook app deauthorized",
          entity: "user",
          entityId: user.id as string,
          metadata: {
            facebookId: facebookUserId,
            timestamp: new Date().toISOString(),
          },
          ipAddress: getClientIp(req),
          userAgent: getUserAgent(req),
        });

        // Optional: Mark user as needing to re-authenticate
        // user.facebookId = null;
        // await user.save();

        console.log(`✅ User ${user.id} deauthorized Facebook app`);
      }
    }

    res.json({
      success: true,
      message: "Deauthorization processed",
    });
  } catch (error: any) {
    console.error("❌ Facebook deauthorization error:", error);
    res.status(500).json({
      success: false,
      message: error.message || "Error processing deauthorization",
    });
  }
});

// @route   POST /api/auth/activate-family-code
// @desc    Activar un código familia
// @access  Private
router.post("/activate-family-code", protect, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { code } = req.body;
    if (!code) {
      res.status(400).json({ success: false, message: "El código es requerido" });
      return;
    }
    // Con o sin «FAM-», en mayúsculas o minúsculas; el código se bloquea en la base (dos a la vez: sale uno solo).
    const r = await activarCodigoDeFamilia(String(req.user.id), code);
    if (!r.ok) {
      res.status(r.status).json({ success: false, message: r.message });
      return;
    }
    res.json({
      success: true,
      message: `¡Plan Familia activado! Ahora disfrutas de 0% comisión en todos tus contratos.`,
      data: { hasFamilyPlan: true, commissionRate: 0 },
    });
  } catch (error: any) {
    console.error("Error activating family code:", error);
    res.status(error.status || 500).json({ success: false, message: error.message || "Error del servidor" });
  }
});

// @route   GET /api/auth/family-plan-status
// @desc    Obtener estado del plan familia del usuario
// @access  Private
router.get("/family-plan-status", protect, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const user = await User.findByPk(req.user.id, {
      attributes: ['id', 'hasFamilyPlan', 'familyCodeId'],
    });

    if (!user) {
      res.status(404).json({
        success: false,
        message: "Usuario no encontrado",
      });
      return;
    }

    let familyCodeInfo = null;
    if (user.familyCodeId) {
      const familyCode = await FamilyCode.findByPk(user.familyCodeId, {
        attributes: ['id', 'firstName', 'lastName', 'code', 'expiresAt', 'usedAt'],
      });
      if (familyCode) {
        familyCodeInfo = {
          code: familyCode.code,
          activatedAt: familyCode.usedAt,
          expiresAt: familyCode.expiresAt,
          beneficiaryName: `${familyCode.firstName} ${familyCode.lastName}`,
        };
      }
    }

    res.json({
      success: true,
      data: {
        hasFamilyPlan: user.hasFamilyPlan,
        familyCode: familyCodeInfo,
      },
    });
  } catch (error: any) {
    console.error("Error fetching family plan status:", error);
    res.status(500).json({
      success: false,
      message: error.message || "Error del servidor",
    });
  }
});

// @route   POST /api/auth/dni-photos
// @desc    Upload DNI front/back photos (images or PDF) — manual fallback only
// @access  Private, and only once the Didit attempts are exhausted
router.post("/dni-photos", protect, async (req: AuthRequest, res: Response): Promise<void> => {
  // Identity is Didit-only until the automated flow has genuinely failed for
  // this user. Enforced here and not just in the UI: hiding a button is not a
  // control, and this endpoint writes the documents the whole ladder rests on.
  const gateUser = await User.findByPk(req.user!.id, { attributes: ['id', 'kycAttempts', 'dniVerified'] });
  if (!gateUser) { res.status(404).json({ success: false, message: "Usuario no encontrado" }); return; }
  if (!verificacionConDiditActiva()) {
    res.status(403).json({ success: false, code: 'VERIFICACION_APAGADA', message: 'Por ahora no hace falta cargar fotos del documento: alcanza con tu número de DNI.' });
    return;
  }
  if (!isManualKycUnlocked(gateUser as any)) {
    res.status(403).json({
      success: false,
      message: `La verificación de identidad se hace con el sistema automático. La carga manual se habilita después de ${getKycMaxAttempts()} intentos rechazados.`,
      code: 'MANUAL_KYC_LOCKED',
    });
    return;
  }

  uploadDniPhotos(req as any, res, async (err) => {
    if (err) {
      res.status(400).json({ success: false, message: err.message });
      return;
    }

    verifyMagicBytes(req as any, res, async () => {
    try {
      const files = (req as any).files as Record<string, Express.Multer.File[]> | undefined;

      if (!files || (!files.dniPhotoFront && !files.dniPhotoBack && !files.selfie)) {
        res.status(400).json({ success: false, message: "Debés subir al menos una foto" });
        return;
      }

      const user = await User.findByPk(req.user!.id);
      if (!user) {
        res.status(404).json({ success: false, message: "Usuario no encontrado" });
        return;
      }

      const updates: Record<string, string> = {};
      if (files.dniPhotoFront?.[0]) {
        updates.dniPhotoFront = `/uploads/dni/${files.dniPhotoFront[0].filename}`;
      }
      if (files.dniPhotoBack?.[0]) {
        updates.dniPhotoBack = `/uploads/dni/${files.dniPhotoBack[0].filename}`;
      }
      if (files.selfie?.[0]) {
        updates.selfieUrl = `/uploads/dni/${files.selfie[0].filename}`;
      }

      await user.update(updates);

      res.json({
        success: true,
        message: "Fotos enviadas correctamente. Serán verificadas por el equipo.",
        dniPhotoFront: (user as any).dniPhotoFront,
        dniPhotoBack: (user as any).dniPhotoBack,
        selfieUrl: (user as any).selfieUrl,
      });
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message });
    }
    });
  });
});

// @route   POST /api/auth/license-document
// @desc    Subir la matrícula: hasta dos archivos, `licenseDocument` (frente) y `licenseDocumentBack` (reverso). Imagen o PDF.
//          Se validan por contenido y se guardan ENCRIPTADOS: el original no se escribe en disco.
// @access  Private
router.post("/license-document", protect, (req: AuthRequest, res: Response): void => {
  uploadMatricula(req as any, res, async (err: any) => {
    if (err) {
      res.status(400).json({ success: false, message: err.message });
      return;
    }
    try {
      const archivos = ((req as any).files || {}) as Record<string, Express.Multer.File[]>;
      const frente = archivos.licenseDocument?.[0];
      const dorso = archivos.licenseDocumentBack?.[0];
      if (!frente && !dorso) {
        res.status(400).json({ success: false, message: "Debés subir al menos un archivo (imagen o PDF)" });
        return;
      }
      for (const a of [frente, dorso]) {
        if (a && !tipoDeContenido(a.buffer)) {
          res.status(400).json({ success: false, message: "Archivo inválido: el contenido no coincide con una imagen (JPG, PNG, WEBP) ni un PDF." });
          return;
        }
      }
      const user = await User.findByPk(req.user!.id);
      if (!user) {
        res.status(404).json({ success: false, message: "Usuario no encontrado" });
        return;
      }
      if (dorso && !frente && !user.licenseDocumentUrl) {
        res.status(400).json({ success: false, message: "Subí primero el frente de la matrícula" });
        return;
      }

      const anteriores = { frente: user.licenseDocumentUrl, dorso: user.licenseDocumentBackUrl };
      const cambios: Record<string, string> = {};
      if (frente) cambios.licenseDocumentUrl = await guardarArchivoDeMatricula(frente.buffer);
      if (dorso) cambios.licenseDocumentBackUrl = await guardarArchivoDeMatricula(dorso.buffer);
      await user.update(cambios);

      // Los archivos reemplazados se borran recién cuando los nuevos ya quedaron guardados.
      if (frente && anteriores.frente) await borrarArchivoDeMatricula(anteriores.frente);
      if (dorso && anteriores.dorso) await borrarArchivoDeMatricula(anteriores.dorso);
      await logEvento({
        action: "LICENSE_DOCUMENT_UPLOADED",
        actor: `user:${user.id}`,
        category: "user",
        severity: "low",
        description: `${user.email} subió ${[frente && "el frente", dorso && "el reverso"].filter(Boolean).join(" y ")} de su matrícula (encriptado)`,
        performedBy: String(user.id),
        targetModel: "User",
        targetId: String(user.id),
        targetIdentifier: user.email,
        metadata: { frente: !!frente, reverso: !!dorso, reemplazoFrente: !!(frente && anteriores.frente), reemplazoReverso: !!(dorso && anteriores.dorso) },
      });

      res.json({
        success: true,
        message: "Documento de matrícula subido correctamente.",
        ...presentarArchivosDeLaMatricula(user as any, true),
      });
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message });
    }
  });
});

// @route   DELETE /api/auth/license-document/:lado   (lado = front | back)
// @desc    Quitar un archivo de la matrícula propia. El frente sólo se puede quitar si no hay reverso.
// @access  Private
router.delete("/license-document/:lado", protect, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const lado = req.params.lado as LadoDeLaMatricula;
    if (lado !== "front" && lado !== "back") {
      res.status(400).json({ success: false, message: "El lado tiene que ser front o back" });
      return;
    }
    const user = await User.findByPk(req.user!.id);
    if (!user) {
      res.status(404).json({ success: false, message: "Usuario no encontrado" });
      return;
    }
    const campo = lado === "front" ? "licenseDocumentUrl" : "licenseDocumentBackUrl";
    const ref = (user as any)[campo];
    if (!ref) {
      res.status(404).json({ success: false, message: "No hay un archivo cargado de ese lado" });
      return;
    }
    if (lado === "front" && user.licenseDocumentBackUrl) {
      res.status(400).json({ success: false, message: "Quitá primero el reverso" });
      return;
    }
    await user.update({ [campo]: null } as any);
    await borrarArchivoDeMatricula(ref);
    await logEvento({
      action: "LICENSE_DOCUMENT_REMOVED",
      actor: `user:${user.id}`,
      category: "user",
      severity: "low",
      description: `${user.email} quitó ${lado === "front" ? "el frente" : "el reverso"} de su matrícula`,
      performedBy: String(user.id),
      targetModel: "User",
      targetId: String(user.id),
      targetIdentifier: user.email,
      changes: [{ field: campo, oldValue: "archivo encriptado", newValue: null }],
    });
    res.json({ success: true, message: "Archivo quitado.", ...presentarArchivosDeLaMatricula(user as any, true) });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// @route   POST /api/auth/insurance-document
// @desc    Upload seguro del profesional (imagen o PDF)
// @access  Private
router.post("/insurance-document", protect, (req: AuthRequest, res: Response): void => {
  uploadInsuranceDocument(req as any, res, async (err: any) => {
    if (err) {
      res.status(400).json({ success: false, message: err.message });
      return;
    }
    verifyMagicBytes(req as any, res, async () => {
    try {
      const file = (req as any).file as Express.Multer.File | undefined;
      if (!file) {
        res.status(400).json({ success: false, message: "Debés subir un documento (imagen o PDF)" });
        return;
      }
      const user = await User.findByPk(req.user!.id);
      if (!user) {
        res.status(404).json({ success: false, message: "Usuario no encontrado" });
        return;
      }
      const docUrl = `/uploads/licenses/${file.filename}`;
      // New upload resets verification so the admin re-reviews it.
      await user.update({
        insuranceDocumentUrl: docUrl,
        insuranceVerified: false,
        insuranceVerificationStatus: 'pending',
        insuranceRejectedReason: null as any,
      });
      res.json({
        success: true,
        message: "Documento del seguro subido correctamente. Será verificado por el equipo.",
        insuranceDocumentUrl: docUrl,
      });
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message });
    }
    });
  });
});

// @route   POST /api/auth/phone/send-code
// @desc    Send a 6-digit verification code to the user's phone via WhatsApp (solo con la versión real; en la beta, 403)
// @access  Private
router.post("/phone/send-code", protect, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (await isBetaPhase()) {
      res.status(403).json({ success: false, code: "PHONE_VERIFICATION_NOT_IN_BETA", message: MENSAJE_TELEFONO_EN_BETA });
      return;
    }
    const user = await User.scope('withSecrets').findByPk(req.user!.id);
    if (!user) { res.status(404).json({ success: false, message: "Usuario no encontrado" }); return; }

    const phone = ((req.body?.phone as string) || user.phone || '').trim();
    if (!phone) { res.status(400).json({ success: false, message: "Ingresá un número de teléfono" }); return; }
    if (user.phoneVerified && phone === user.phone) {
      res.status(400).json({ success: false, message: "Tu teléfono ya está verificado" }); return;
    }

    // Basic rate-limit: block a resend within 60s of the previous one.
    if (user.phoneVerificationCode && user.phoneVerificationExpires) {
      const sentAgoMs = 10 * 60 * 1000 - (new Date(user.phoneVerificationExpires).getTime() - Date.now());
      if (sentAgoMs >= 0 && sentAgoMs < 60 * 1000) {
        res.status(429).json({ success: false, message: "Esperá un momento antes de pedir otro código" }); return;
      }
    }

    const code = String(Math.floor(100000 + Math.random() * 900000));
    await user.update({
      phone,
      phoneVerified: false,
      phoneVerificationCode: code,
      phoneVerificationExpires: new Date(Date.now() + 10 * 60 * 1000),
    });

    const isProduction = process.env.NODE_ENV === 'production';
    let result;
    try {
      result = await sendWhatsAppCode(phone, code);
    } catch (e: any) {
      console.warn('[phone/send-code] WhatsApp failed:', e?.message);
      // Outside production a broken channel must not block testing the rest of
      // the flow: fall through to the dev code the same way an unconfigured
      // channel does. In production there is no code to hand out, so it fails.
      if (isProduction) {
        res.status(502).json({ success: false, message: "No pudimos enviar el código por WhatsApp. Probá de nuevo en un momento." });
        return;
      }
      result = { sent: false, dev: true };
    }

    /**
     * En producción, un canal no configurado es un error y se dice como tal.
     *
     * Antes respondía success:true con "Código generado (modo prueba)" y no
     * mandaba nada: el usuario veía un éxito y se quedaba esperando un mensaje
     * que no iba a llegar. Un error honesto -- "esto todavía no funciona" --
     * es mucho mejor que un éxito falso: al menos no le hace revisar el
     * teléfono cinco veces.
     */
    if (isProduction && !result.sent) {
      const { reason } = getWhatsAppStatus();
      console.error(`[phone/send-code] canal de WhatsApp no operativo en producción: ${reason}`);
      res.status(503).json({
        success: false,
        message:
          "La verificación por WhatsApp todavía no está habilitada. Podés seguir usando la plataforma sin verificar el teléfono por ahora.",
      });
      return;
    }

    res.json({
      success: true,
      message: result.sent ? "Te enviamos un código por WhatsApp." : "Código generado (modo prueba).",
      // Only exposed in non-production when WhatsApp isn't usable yet, for testing.
      devCode: (result.dev && !isProduction) ? code : undefined,
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// @route   POST /api/auth/phone/verify-code
// @desc    Verify the code the user pasted; marks the phone as verified
// @access  Private
router.post("/phone/verify-code", protect, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (await isBetaPhase()) {
      res.status(403).json({ success: false, code: "PHONE_VERIFICATION_NOT_IN_BETA", message: MENSAJE_TELEFONO_EN_BETA });
      return;
    }
    const code = String(req.body?.code || '').trim();
    if (!code) { res.status(400).json({ success: false, message: "Ingresá el código" }); return; }

    const user = await User.scope('withSecrets').findByPk(req.user!.id);
    if (!user) { res.status(404).json({ success: false, message: "Usuario no encontrado" }); return; }

    if (!user.phoneVerificationCode || !user.phoneVerificationExpires) {
      res.status(400).json({ success: false, message: "Pedí un código primero" }); return;
    }
    if (new Date() > new Date(user.phoneVerificationExpires)) {
      res.status(400).json({ success: false, message: "El código venció. Pedí uno nuevo." }); return;
    }
    if (code !== user.phoneVerificationCode) {
      res.status(400).json({ success: false, message: "Código incorrecto" }); return;
    }

    await user.update({
      phoneVerified: true,
      phoneVerifiedAt: new Date(),
      phoneVerificationCode: null as any,
      phoneVerificationExpires: null as any,
    });

    res.json({ success: true, message: "¡Teléfono verificado!", credibility: user.getCredibilityInfo({ exigeTelefono: await telefonoCuentaParaLaCredibilidad() }) });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// @route   POST /api/auth/kyc/start
// @desc    Start a Didit KYC session; returns the URL to redirect the user to
// @access  Private
router.post("/kyc/start", protect, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    // Apagada (regla del dueño, 2026-11-11): por ahora el registro pide solo el número de DNI, sin documento ni selfie. Una pestaña vieja que insiste recibe esto, no una sesión de Didit.
    if (!verificacionConDiditActiva()) {
      res.status(409).json({ success: false, code: 'VERIFICACION_APAGADA', message: 'Por ahora no hace falta verificar tu identidad con documento: alcanza con tu número de DNI.' });
      return;
    }
    const configProblem = diditConfigProblem();
    if (configProblem) {
      // The user gets the neutral message; the reason goes to the log, where
      // it is actionable. "No está disponible" with no trace anywhere cost a
      // round of guessing before.
      console.warn('[kyc/start] Didit no configurado:', configProblem);
      res.status(503).json({ success: false, message: "La verificación de identidad no está disponible por el momento." });
      return;
    }
    const user = await User.findByPk(req.user!.id);
    if (!user) { res.status(404).json({ success: false, message: "Usuario no encontrado" }); return; }

    const callback = `${config.clientUrl || 'https://doapparg.com'}/kyc/callback`;
    const session = await createDiditSession(String(user.id), callback);

    await user.update({ diditSessionId: session.session_id, kycStatus: session.status || 'In Progress' });
    res.json({ success: true, url: session.url, sessionId: session.session_id });
  } catch (error: any) {
    console.warn('[kyc/start]', error?.message);
    // Didit sin créditos: no es una caída ni algo que se arregle reintentando. Se le dice a la persona la verdad y se le avisa al dueño (antes: «502, probá de nuevo» y nadie se enteraba).
    const { esFalloDeCreditos, avisarQueDiditNoTieneCreditos, MENSAJE_PARA_LA_PERSONA } = await import('../services/diditSinCreditos.js');
    if (esFalloDeCreditos(error)) {
      void avisarQueDiditNoTieneCreditos();
      res.status(503).json({ success: false, code: 'VERIFICACION_NO_DISPONIBLE', message: MENSAJE_PARA_LA_PERSONA });
      return;
    }
    res.status(502).json({ success: false, message: "No pudimos iniciar la verificación. Probá de nuevo." });
  }
});

// @route   GET /api/auth/registro/datos
// @desc    Registro en pasos, paso 3: lo que Didit leyó del documento y lo que falta completar
// @access  Private
router.get("/registro/datos", protect, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const user = await User.findByPk(req.user!.id);
    if (!user) { res.status(404).json({ success: false, message: "Usuario no encontrado" }); return; }
    res.json({ success: true, data: await datosDelRegistro(user) });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// @route   PUT /api/auth/registro/completar
// @desc    Registro en pasos, paso 3: confirma o corrige los datos del documento y completa lo que falta
// @access  Private
router.put("/registro/completar", protect, authLimiter, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const user = await User.findByPk(req.user!.id);
    if (!user) { res.status(404).json({ success: false, message: "Usuario no encontrado" }); return; }
    // Hay que haber pasado por Didit (salvo que la verificación no esté disponible: ahí no se puede dejar a nadie sin poder registrarse).
    // Con Didit apagado (`VERIFICACION_CON_DIDIT`) no hay paso de documento: alcanza con el DNI del formulario.
    if (user.registrationPending && !['Approved', 'In Review'].includes(String(user.kycStatus)) && diditEnUso()) {
      res.status(409).json({ success: false, code: 'IDENTIDAD_PENDIENTE', message: 'Primero verificá tu identidad con Didit.' });
      return;
    }
    const r = await completarRegistro(user, req.body ?? {});
    if (r.ok === false) {
      res.status(r.estado).json({ success: false, code: r.code, field: r.field, message: r.message });
      return;
    }
    const recargado = await User.findByPk(user.id);
    // El correo se escribió recién ahora (cuenta de X): se manda el enlace para confirmarlo (hace falta para publicar o trabajar).
    if (r.correoNuevo && recargado) await sendVerificationEmailToUser(recargado);
    res.json({
      success: true,
      verificada: r.verificada,
      enRevision: r.enRevision,
      message: r.enRevision
        ? 'Tu registro quedó completo. Como los datos que corregiste no coinciden con tu documento, un administrador va a revisar tu identidad antes de verificarla.'
        : 'Tu registro está completo.',
      user: { id: recargado?.id, name: recargado?.name, username: recargado?.username, email: recargado?.email, dni: recargado?.dni, dniVerified: recargado?.dniVerified, registrationPending: false },
    });
  } catch (error: any) {
    console.error('Error en registro/completar:', error?.message);
    res.status(500).json({ success: false, message: 'No pudimos completar tu registro. Probá de nuevo.' });
  }
});

// @route   GET /api/auth/kyc/status
// @desc    Current KYC status for the user (re-syncs from Didit if pending)
// @access  Private
router.get("/kyc/status", protect, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const user = await User.findByPk(req.user!.id);
    if (!user) { res.status(404).json({ success: false, message: "Usuario no encontrado" }); return; }

    // If there's a session but it's not resolved yet, re-fetch the decision.
    if (user.diditSessionId && user.kycStatus !== 'Approved' && isDiditConfigured()) {
      try {
        const decision = await getDiditDecision(user.diditSessionId);
        const status = decision?.status || decision?.decision?.status;
        const updates: any = {
          kycData: decision,
          ...applyKycStatus(user.kycStatus, status, user.kycAttempts),
        };
        // El documento tiene que ser de quien se registró: si el nombre o el DNI no coinciden, no se aprueba sola (queda en revisión).
        await controlarCoincidencia(user, updates, decision);
        await user.update(updates);
      } catch (e: any) {
        console.warn('[kyc/status] decision fetch failed:', e?.message);
      }
    }

    // Aprobada: se completan el DNI y el CUIL con lo que Didit leyó (también para quien ya estaba aprobado y no los tenía).
    if (user.kycStatus === 'Approved' && (user as any).kycData) {
      try { await aplicarIdentidadDeDidit(user, (user as any).kycData); } catch (e: any) { console.warn('[kyc/status] no se pudo completar la identidad:', e?.message); }
    }

    res.json({ success: true, kycStatus: user.kycStatus, dniVerified: user.dniVerified, credibility: user.getCredibilityInfo({ exigeTelefono: await telefonoCuentaParaLaCredibilidad() }) });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// @route   POST /api/auth/kyc/webhook
// @desc    Didit webhook — verifies the signature and updates the user's KYC
// @access  Public (signed)
router.post("/kyc/webhook", async (req: Request, res: Response): Promise<void> => {
  try {
    const signature = (req.headers['x-signature-simple'] as string) || '';
    const timestamp = (req.headers['x-timestamp'] as string) || '';
    const payload = req.body || {};

    if (!verifyDiditWebhook({ signature, timestamp }, payload)) {
      res.status(401).json({ success: false, message: "Firma inválida" });
      return;
    }

    const userId = payload.vendor_data as string;
    const status = payload.status as string;
    if (userId) {
      const user = await User.findByPk(userId);
      if (user) {
        // La sesión de Didit va atada a la cuenta que la abrió (kyc/start la guarda). Un aviso de una sesión que NO es la actual de la
        // cuenta (una anterior, de un reintento, o ajena) no puede aprobarla ni rechazarla.
        if (payload.session_id && user.diditSessionId && String(user.diditSessionId) !== String(payload.session_id)) {
          console.warn(`[kyc/webhook] sesión ${payload.session_id} ignorada: la actual de la cuenta ${user.id} es otra.`);
          res.json({ success: true });
          return;
        }
        const updates: any = applyKycStatus(user.kycStatus, status, user.kycAttempts);
        if (payload.session_id) updates.diditSessionId = payload.session_id;
        // Store the full decision (document data, scores, AML, warnings). Prefer
        // the authoritative API decision; fall back to the webhook's payload.
        let decision: any = payload.decision;
        try {
          if (payload.session_id) decision = await getDiditDecision(payload.session_id);
        } catch (e: any) {
          console.warn('[kyc/webhook] decision fetch failed:', e?.message);
        }
        if (decision) updates.kycData = decision;
        // El documento tiene que ser de quien se registró (nombre y DNI); si no coincide, no se aprueba sola.
        if (decision) await controlarCoincidencia(user, updates, decision);
        await user.update(updates);
        if (updates.kycStatus === 'Approved' && decision) {
          try { await aplicarIdentidadDeDidit(user, decision); } catch (e: any) { console.warn('[kyc/webhook] no se pudo completar la identidad:', e?.message); }
        }
      }
    }
    // Always 200 so Didit doesn't retry a processed event.
    res.json({ success: true });
  } catch (error: any) {
    console.error('[kyc/webhook]', error?.message);
    res.status(200).json({ success: false });
  }
});

export default router;
