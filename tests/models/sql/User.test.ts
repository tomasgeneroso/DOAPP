/**
 * User Model Tests - PostgreSQL/Sequelize
 */

import { describe, it, test, expect, beforeEach, afterEach, afterAll } from '@jest/globals';
import { User } from '../../../server/models/sql/User.model.js';
import { sequelize } from '../../../server/config/database.js';
import { COMMISSION_RATES } from '../../../shared/constants/membershipPricing.js';

describe('User Model', () => {
  afterEach(async () => {
    await User.destroy({ where: {}, truncate: true, cascade: true });
  });

  afterAll(async () => {
    await User.destroy({ where: {}, truncate: true, cascade: true });
  });

  describe('User Creation', () => {
    it('should create a user with valid data', async () => {
      const user = await User.create({
        name: 'John Doe',
        email: 'john@example.com',
        username: 'johndoe',
        password: 'hashedPassword123',
      });

      expect(user.id).toBeDefined();
      expect(user.name).toBe('John Doe');
      expect(user.email).toBe('john@example.com');
      expect(user.role).toBe('user'); // Default role
    });

    it('should hash password before save', async () => {
      const plainPassword = 'myPassword123';
      const user = await User.create({
        name: 'Jane Doe',
        email: 'jane@example.com',
        username: 'janedoe',
        password: plainPassword,
      });

      expect(user.password).not.toBe(plainPassword);
      expect(user.password!.length).toBeGreaterThan(20);
    });

    it('should normalize email to lowercase', async () => {
      const user = await User.create({
        name: 'Test User',
        email: 'TEST@EXAMPLE.COM',
        username: 'testnorm',
        password: 'password123',
      });

      expect(user.email).toBe('test@example.com');
    });

    it('should fail with invalid email', async () => {
      await expect(
        User.create({
          name: 'Invalid User',
          email: 'not-an-email',
          username: 'invaliduser',
          password: 'password123',
        })
      ).rejects.toThrow();
    });

    it('should fail with duplicate email', async () => {
      await User.create({
        name: 'User 1',
        email: 'duplicate@example.com',
        username: 'dupuser1',
        password: 'password123',
      });

      await expect(
        User.create({
          name: 'User 2',
          email: 'duplicate@example.com',
          username: 'dupuser2',
          password: 'password123',
        })
      ).rejects.toThrow();
    });

    it('should trim name', async () => {
      const user = await User.create({
        name: '  John Doe  ',
        email: 'john2@example.com',
        username: 'johntrim',
        password: 'password123',
      });

      expect(user.name).toBe('John Doe');
    });
  });

  describe('User Methods', () => {
    let user: User;

    beforeEach(async () => {
      user = await User.create({
        name: 'Test User',
        email: 'test@example.com',
        username: 'testmethods',
        password: 'Password123!',
      });
    });

    it('should compare password correctly', async () => {
      const isMatch = await user.comparePassword('Password123!');
      expect(isMatch).toBe(true);

      const isNotMatch = await user.comparePassword('WrongPassword');
      expect(isNotMatch).toBe(false);
    });

    it('should check if user is admin', () => {
      expect(user.isAdmin()).toBe(false);

      user.adminRole = 'admin';
      expect(user.isAdmin()).toBe(true);

      user.adminRole = 'super_admin';
      expect(user.isAdmin()).toBe(true);

      user.adminRole = 'owner';
      expect(user.isAdmin()).toBe(true);
    });

    it('should check if user is verified', () => {
      expect(user.isVerifiedUser()).toBe(false);

      user.isVerified = true;
      expect(user.isVerifiedUser()).toBe(true);
    });

    it('should update rating correctly', async () => {
      await user.updateRating(4.5, 'workQuality');
      expect(user.workQualityRating).toBeCloseTo(4.5);
      expect(user.workQualityReviewsCount).toBe(1);

      await user.updateRating(3.5, 'workQuality');
      expect(user.workQualityRating).toBeCloseTo(4.0);
      expect(user.workQualityReviewsCount).toBe(2);
    });

    it('should calculate overall rating', () => {
      user.workQualityRating = 4.5;
      user.workerRating = 4.0;
      user.contractRating = 5.0;
      user.workQualityReviewsCount = 1;
      user.workerReviewsCount = 1;
      user.contractReviewsCount = 1;

      const overall = user.calculateOverallRating();
      expect(overall).toBeCloseTo(4.5);
    });

    it('should ban user', async () => {
      const admin = await User.create({ name: 'Admin', email: 'admin-ban@example.com', username: 'adminban', password: 'hashedPassword123' });
      const adminId = admin.id;
      await user.ban(adminId, 'Violated terms of service');

      expect(user.isBanned).toBe(true);
      expect(user.bannedBy).toBe(adminId);
      expect(user.banReason).toBe('Violated terms of service');
      expect(user.bannedAt).toBeDefined();
    });

    it('should unban user', async () => {
      user.isBanned = true;
      await user.unban();

      expect(user.isBanned).toBe(false);
      // null y no undefined: Sequelize ignora los undefined al guardar, así que los datos del baneo quedaban en la base
      // (limpiarCampos escribe null a propósito).
      expect(user.bannedBy).toBeNull();
      expect(user.banReason).toBeNull();
    });

    it('should enable 2FA', async () => {
      const secret = 'JBSWY3DPEHPK3PXP';
      const backupCodes = ['CODE1', 'CODE2', 'CODE3'];

      await user.enable2FA(secret, backupCodes);

      expect(user.twoFactorEnabled).toBe(true);
      expect(user.twoFactorSecret).toBe(secret);
      expect(user.twoFactorBackupCodes).toEqual(backupCodes);
    });

    it('should disable 2FA', async () => {
      user.twoFactorEnabled = true;
      user.twoFactorSecret = 'SECRET';

      await user.disable2FA();

      expect(user.twoFactorEnabled).toBe(false);
      expect(user.twoFactorSecret).toBeUndefined();
      expect(user.twoFactorBackupCodes).toEqual([]);
    });

    it('should use backup code', async () => {
      user.twoFactorBackupCodes = ['CODE1', 'CODE2', 'CODE3'];

      const result = await user.useBackupCode('CODE2');
      expect(result).toBe(true);
      expect(user.twoFactorBackupCodes).toEqual(['CODE1', 'CODE3']);

      const failed = await user.useBackupCode('INVALID');
      expect(failed).toBe(false);
    });
  });

  describe('User Balance', () => {
    let user: User;

    beforeEach(async () => {
      user = await User.create({
        name: 'Balance User',
        email: 'balance@example.com',
        username: 'balanceuser',
        password: 'password123',
        balanceArs: 1000,
      });
    });

    it('should add to balance', async () => {
      await user.addBalance(500);
      expect(parseFloat(user.balanceArs as any)).toBe(1500);
    });

    it('should subtract from balance', async () => {
      await user.subtractBalance(300);
      expect(parseFloat(user.balanceArs as any)).toBe(700);
    });

    it('should fail to subtract more than balance', async () => {
      await expect(user.subtractBalance(1500)).rejects.toThrow('Insufficient balance');
    });

    it('should check sufficient balance', () => {
      expect(user.hasSufficientBalance(500)).toBe(true);
      expect(user.hasSufficientBalance(1500)).toBe(false);
    });
  });

  describe('Membership', () => {
    let user: User;

    beforeEach(async () => {
      user = await User.create({
        name: 'Pro User',
        email: 'pro@example.com',
        username: 'prouser',
        password: 'password123',
      });
    });

    it('a new user starts at the standard rate, not at the old 8%', () => {
      expect(parseFloat(user.currentCommissionRate as any)).toBe(COMMISSION_RATES.free);
    });

    it('should activate PRO membership', async () => {
      const startDate = new Date();
      const endDate = new Date();
      endDate.setMonth(endDate.getMonth() + 1);

      await user.activateMembership('pro', startDate, endDate);

      expect(user.hasMembership).toBe(true);
      expect(user.membershipTier).toBe('pro');
      // La membresía no modifica la comisión: la tasa sale de COMMISSION_RATES.
      expect(parseFloat(user.currentCommissionRate as any)).toBe(COMMISSION_RATES.pro);
    });

    it('should activate SUPER_PRO membership', async () => {
      const startDate = new Date();
      const endDate = new Date();
      endDate.setMonth(endDate.getMonth() + 1);

      await user.activateMembership('super_pro', startDate, endDate);

      expect(user.hasMembership).toBe(true);
      expect(user.membershipTier).toBe('super_pro');
      // SUPER_PRO es sólo un identificador interno: tampoco modifica la comisión.
      expect(parseFloat(user.currentCommissionRate as any)).toBe(COMMISSION_RATES.super_pro);
    });

    it('should deactivate membership', async () => {
      user.hasMembership = true;
      user.membershipTier = 'pro';

      await user.deactivateMembership();

      expect(user.hasMembership).toBe(false);
      // Vuelve a «free» (no queda «undefined»: Sequelize no escribe un undefined y la cuenta seguía con el nivel PRO guardado).
      expect(user.membershipTier).toBe('free');
      expect(user.membershipExpiresAt).toBeNull();
      expect(parseFloat(user.currentCommissionRate as any)).toBe(COMMISSION_RATES.free);
    });

    it('should check if membership is active', () => {
      user.hasMembership = false;
      expect(user.hasMembershipActive()).toBe(false);

      user.hasMembership = true;
      user.membershipExpiresAt = new Date(Date.now() + 86400000); // Tomorrow
      expect(user.hasMembershipActive()).toBe(true);

      user.membershipExpiresAt = new Date(Date.now() - 86400000); // Yesterday
      expect(user.hasMembershipActive()).toBe(false);
    });
  });

  describe('Trust Score', () => {
    let user: User;

    beforeEach(async () => {
      user = await User.create({
        name: 'Trust User',
        email: 'trust@example.com',
        username: 'trustuser',
        password: 'password123',
        trustScore: 50,
      });
    });

    it('should increase trust score', async () => {
      await user.increaseTrustScore(10);
      expect(user.trustScore).toBe(60);
    });

    it('should not exceed max trust score', async () => {
      user.trustScore = 95;
      await user.increaseTrustScore(10);
      expect(user.trustScore).toBe(100);
    });

    it('should decrease trust score', async () => {
      await user.decreaseTrustScore(10);
      expect(user.trustScore).toBe(40);
    });

    it('should not go below zero trust score', async () => {
      user.trustScore = 5;
      await user.decreaseTrustScore(10);
      expect(user.trustScore).toBe(0);
    });
  });
});

/**
 * Cerrar el pool al terminar el archivo.
 *
 * Sin esto los tests pasan y jest se queda colgado para siempre ("Jest did not
 * exit one second after the test run has completed"), dejando el pool de
 * Sequelize abierto. En CI eso no se ve como un test roto: se ve como un job
 * que corre hasta el limite de tiempo y se reporta en rojo con todo en verde
 * adentro. Va a nivel raiz y al final, no en tests/setup.models.ts: ahi se
 * ejecutaria antes del afterAll de este archivo. Ver el comentario del setup.
 */
afterAll(async () => {
  await sequelize.close();
});
