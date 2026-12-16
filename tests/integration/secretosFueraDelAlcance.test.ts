import { describe, it, expect, beforeAll } from '@jest/globals';
import { User } from '../../server/models/sql/User.model.js';
import { RefreshToken } from '../../server/models/sql/RefreshToken.model.js';
import { PasswordResetToken } from '../../server/models/sql/PasswordResetToken.model.js';
import { Job } from '../../server/models/sql/Job.model.js';
import { crearUsuario } from '../helpers/fixtures.js';

/**
 * Spec 001, H1 (T3–T5): los modelos no entregan sus secretos salvo que se los pida.
 *
 * Antes cada consulta tenía que acordarse de sacarlos con `attributes`; la que se olvidaba (el panel devolvía el `verificationToken`,
 * lista de salida 2.2) los mandaba al navegador. Ahora el modelo los deja afuera por defecto y `scope('withSecrets')` los trae para los
 * pocos lugares que los usan (ingreso, 2FA, confirmar el correo o el teléfono).
 */
describe('secretos fuera del alcance por defecto', () => {
  let usuario: any;

  beforeAll(async () => {
    usuario = await crearUsuario({
      password: 'una-clave-larga-123',
      twoFactorSecret: 'SEMILLA-2FA-SECRETA',
      verificationToken: 'TOKEN-DE-CONFIRMACION',
      phoneVerificationCode: '987654',
    });
  });

  it('User.findByPk no trae la contraseña ni los demás secretos', async () => {
    const u: any = await User.findByPk(usuario.id);
    expect(u).not.toBeNull();
    for (const campo of ['password', 'twoFactorSecret', 'twoFactorBackupCodes', 'verificationToken', 'phoneVerificationCode']) {
      expect(u.get(campo)).toBeUndefined();
    }
    expect(u.email).toBe(usuario.email);
  });

  it('con scope withSecrets sí los trae (para el ingreso y el 2FA)', async () => {
    const u: any = await User.scope('withSecrets').findByPk(usuario.id);
    expect(u.password).toMatch(/^\$2[aby]\$/);
    expect(u.twoFactorSecret).toBe('SEMILLA-2FA-SECRETA');
    expect(await u.comparePassword('una-clave-larga-123')).toBe(true);
  });

  it('un include de User desde otro modelo tampoco los trae', async () => {
    const { crearTrabajo } = await import('../helpers/fixtures.js');
    const t: any = await crearTrabajo(usuario.id);
    const j: any = await Job.findByPk(t.id, { include: [{ model: User, as: 'client' }] });
    expect(j.client).toBeTruthy();
    expect(j.client.get('password')).toBeUndefined();
    expect(j.client.get('verificationToken')).toBeUndefined();
  });

  it('guardar un usuario leído sin secretos no los borra', async () => {
    const u: any = await User.findByPk(usuario.id);
    u.bio = 'cambio la bio';
    await u.save();
    const conSecretos: any = await User.scope('withSecrets').findByPk(usuario.id);
    expect(await conSecretos.comparePassword('una-clave-larga-123')).toBe(true);
    expect(conSecretos.verificationToken).toBe('TOKEN-DE-CONFIRMACION');
  });

  it('RefreshToken y PasswordResetToken no devuelven el token, pero se pueden buscar por él', async () => {
    await RefreshToken.create({ userId: usuario.id, token: 'hash-del-refresh', createdByIp: '127.0.0.1', expiresAt: new Date(Date.now() + 86_400_000) } as any);
    const r: any = await RefreshToken.findOne({ where: { token: 'hash-del-refresh' } as any });
    expect(r).not.toBeNull();
    expect(r.get('token')).toBeUndefined();

    await PasswordResetToken.create({ userId: usuario.id, token: 'b'.repeat(64), expiresAt: new Date(Date.now() + 3_600_000) } as any);
    const p: any = await PasswordResetToken.findOne({ where: { token: 'b'.repeat(64) } as any });
    expect(p).not.toBeNull();
    expect(p.get('token')).toBeUndefined();
  });
});

describe('toJSON: segunda capa (T5)', () => {
  it('aunque se lea con withSecrets, al pasar a JSON no salen los secretos', async () => {
    const u: any = await crearUsuario({ twoFactorSecret: 'OTRA-SEMILLA', verificationToken: 'OTRO-TOKEN', phoneVerificationCode: '111222' });
    const conSecretos: any = await User.scope('withSecrets').findByPk(u.id);
    expect(conSecretos.password).toMatch(/^\$2[aby]\$/); // la fila sí los tiene
    const texto = JSON.stringify(conSecretos);
    expect(texto).not.toContain(conSecretos.password);
    for (const s of ['OTRA-SEMILLA', 'OTRO-TOKEN', '111222', '"password"', '"twoFactorSecret"']) expect(texto).not.toContain(s);
    expect(JSON.parse(texto).email).toBe(u.email);
  });

  it('lo mismo con los tokens', async () => {
    const u: any = await crearUsuario();
    await RefreshToken.create({ userId: u.id, token: 'otro-hash-del-refresh', createdByIp: '127.0.0.1', expiresAt: new Date(Date.now() + 86_400_000) } as any);
    const r: any = await RefreshToken.scope('withSecrets').findOne({ where: { token: 'otro-hash-del-refresh' } as any });
    expect(r.token).toBe('otro-hash-del-refresh');
    expect(JSON.stringify(r)).not.toContain('otro-hash-del-refresh');
    await PasswordResetToken.create({ userId: u.id, token: 'c'.repeat(64), expiresAt: new Date(Date.now() + 3_600_000) } as any);
    const p: any = await PasswordResetToken.scope('withSecrets').findOne({ where: { token: 'c'.repeat(64) } as any });
    expect(JSON.stringify(p)).not.toContain('c'.repeat(64));
  });
});
