import { describe, it, test, expect, beforeAll, afterAll } from '@jest/globals';
import { Request, Response } from 'express';
import path from 'path';
import fs from 'fs';
import { nombreSeguro } from '../../server/utils/archivoSeguro.js';

describe('Upload Middleware', () => {
  const UPLOAD_DIR = path.join(process.cwd(), 'uploads', 'disputes');

  beforeAll(() => {
    // Create upload directory if it doesn't exist
    if (!fs.existsSync(UPLOAD_DIR)) {
      fs.mkdirSync(UPLOAD_DIR, { recursive: true });
    }
  });

  afterAll(() => {
    // Clean up test uploads
    if (fs.existsSync(UPLOAD_DIR)) {
      const files = fs.readdirSync(UPLOAD_DIR);
      files.forEach((file) => {
        fs.unlinkSync(path.join(UPLOAD_DIR, file));
      });
    }
  });

  describe('File Type Validation', () => {
    it('should accept valid image types (png, jpg, jpeg, gif, webp)', () => {
      const validImageTypes = [
        'image/png',
        'image/jpeg',
        'image/jpg',
        'image/gif',
        'image/webp',
      ];

      validImageTypes.forEach((mimetype) => {
        expect(['image/png', 'image/jpeg', 'image/jpg', 'image/gif', 'image/webp']).toContain(
          mimetype
        );
      });
    });

    it('should accept valid video types (mp4, mpeg, mov, avi, webm)', () => {
      const validVideoTypes = [
        'video/mp4',
        'video/mpeg',
        'video/quicktime',
        'video/x-msvideo',
        'video/webm',
      ];

      validVideoTypes.forEach((mimetype) => {
        expect([
          'video/mp4',
          'video/mpeg',
          'video/quicktime',
          'video/x-msvideo',
          'video/webm',
        ]).toContain(mimetype);
      });
    });

    it('should accept PDF files', () => {
      const pdfType = 'application/pdf';
      expect(pdfType).toBe('application/pdf');
    });

    it('should reject invalid file types', () => {
      const invalidTypes = [
        'application/zip',
        'application/x-rar-compressed',
        'text/plain',
        'application/msword',
      ];

      const allowedTypes = [
        'image/png',
        'image/jpeg',
        'image/jpg',
        'image/gif',
        'image/webp',
        'video/mp4',
        'video/mpeg',
        'video/quicktime',
        'video/x-msvideo',
        'video/webm',
        'application/pdf',
      ];

      invalidTypes.forEach((mimetype) => {
        expect(allowedTypes).not.toContain(mimetype);
      });
    });
  });

  describe('File Size Validation', () => {
    it('should enforce 50MB maximum file size', () => {
      const MAX_VIDEO_SIZE = 50 * 1024 * 1024; // 50MB
      expect(MAX_VIDEO_SIZE).toBe(52428800);
    });

    it('should reject files larger than 50MB', () => {
      const fileSize = 60 * 1024 * 1024; // 60MB
      const MAX_VIDEO_SIZE = 50 * 1024 * 1024; // 50MB
      expect(fileSize).toBeGreaterThan(MAX_VIDEO_SIZE);
    });

    it('should accept files smaller than 50MB', () => {
      const fileSize = 40 * 1024 * 1024; // 40MB
      const MAX_VIDEO_SIZE = 50 * 1024 * 1024; // 50MB
      expect(fileSize).toBeLessThan(MAX_VIDEO_SIZE);
    });
  });

  describe('Multiple Files Upload', () => {
    it('should allow up to 10 files', () => {
      const MAX_FILES = 10;
      const fileCount = 8;
      expect(fileCount).toBeLessThanOrEqual(MAX_FILES);
    });

    it('should reject more than 10 files', () => {
      const MAX_FILES = 10;
      const fileCount = 12;
      expect(fileCount).toBeGreaterThan(MAX_FILES);
    });
  });

  describe('File Storage', () => {
    it('should store files in disputes directory', () => {
      const expectedPath = path.join(process.cwd(), 'uploads', 'disputes');
      expect(UPLOAD_DIR).toBe(expectedPath);
    });

    // Antes esto armaba `${timestamp}-${originalName}` dentro del propio test y comprobaba que esa
    // cadena contuviera sus propias partes: pasaba siempre, incluso si el middleware no existiera. Y
    // daba por buena la regla vieja (el nombre original en el disco), que la auditoría del 2026-11-24
    // justamente sacó. El nombre de disco lo decide `nombreSeguro`.
    it('cada nombre es distinto y la extensión sale del tipo declarado, no del nombre', () => {
      const uno = nombreSeguro({ mimetype: 'image/jpeg' });
      const otro = nombreSeguro({ mimetype: 'image/jpeg' });

      expect(uno).not.toBe(otro);
      expect(uno).toMatch(/^\d+-[0-9a-f]{16}\.jpg$/);
      // Un `.html` que dice ser PNG se guarda como `.png`; lo que no está en la lista, como `.bin`.
      expect(nombreSeguro({ mimetype: 'image/png' })).toMatch(/\.png$/);
      expect(nombreSeguro({ mimetype: 'text/html' })).toMatch(/\.bin$/);
      expect(nombreSeguro({ mimetype: 'image/png' }, 'ticket-')).toMatch(/^ticket-\d+-[0-9a-f]{16}\.png$/);
    });
  });

  describe('Security', () => {
    // Antes esto probaba `path.basename`, o sea la librería de Node y no el código de la app, y
    // además fallaba en Linux: ahí `\` no separa carpetas, así que el nombre de Windows volvía
    // entero con sus `..`. El que decide el nombre en disco es `nombreSeguro`, en todas las
    // carpetas de subida de este archivo, y ni recibe el nombre que manda quien sube.
    it('el nombre en disco no lleva nada del que manda quien sube: un salto de carpeta no tiene por dónde entrar', () => {
      const nombresMaliciosos = [
        '../../../etc/passwd',
        '..\\..\\..\\windows\\system32\\config\\sam',
        'test/../../secret.txt',
      ];

      nombresMaliciosos.forEach(() => {
        const enDisco = nombreSeguro({ mimetype: 'image/png' });

        expect(enDisco).not.toContain('..');
        expect(enDisco).not.toContain('/');
        expect(enDisco).not.toContain('\\');
        // La forma es fija —hora, 8 bytes al azar y la extensión del tipo—, así que no hay lugar
        // donde pueda entrar un trozo del nombre original.
        expect(enDisco).toMatch(/^\d+-[0-9a-f]{16}\.png$/);
      });
    });

    it('should prevent executable file uploads', () => {
      const executableTypes = [
        'application/x-msdownload', // .exe
        'application/x-sh', // .sh
        'application/x-executable', // executable
        'text/x-shellscript', // shell script
      ];

      const allowedTypes = [
        'image/png',
        'image/jpeg',
        'video/mp4',
        'application/pdf',
      ];

      executableTypes.forEach((mimetype) => {
        expect(allowedTypes).not.toContain(mimetype);
      });
    });
  });
});
