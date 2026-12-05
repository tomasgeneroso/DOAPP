import { describe, it, expect } from '@jest/globals';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Los avisos que flotan sobre la página (los carteles de «Comprobante recibido», errores, etc.) tienen que tener el fondo SÓLIDO en los dos modos (pedido del dueño,
 * 2026-12-05: «la card "Comprobante recibido" se ve opaca, no se ve del todo clara»). El fondo `dark:bg-green-900/20` deja pasar el 80 % de lo que hay debajo: el
 * texto de la página se le mezclaba al aviso. Esto lee el archivo (es una regla de estilo, no de comportamiento) y falla si alguna variante vuelve a llevar
 * transparencia.
 */
const toast = readFileSync(join(process.cwd(), 'client', 'components', 'ui', 'Toast.tsx'), 'utf8');

describe('avisos flotantes (Toast)', () => {
  const fondos = [...toast.matchAll(/^\s*bg:\s*'([^']+)'/gm)].map((m) => m[1]);

  it('define el fondo de las cuatro variantes (éxito, error, atención e información)', () => {
    expect(fondos).toHaveLength(4);
  });

  it('ningún fondo lleva transparencia (nada de «/20», «/50»…), ni en claro ni en oscuro', () => {
    for (const f of fondos) {
      for (const clase of f.split(/\s+/)) expect({ clase, transparente: /\/\d+$/.test(clase) }).toEqual({ clase, transparente: false });
    }
  });

  it('cada variante tiene su fondo para modo oscuro', () => {
    for (const f of fondos) expect(f).toMatch(/\bdark:bg-[a-z]+-\d+\b/);
  });

  it('el aviso no baja su opacidad: solo aparece y desaparece con la animación de entrada y salida', () => {
    const clases = toast.split('\n').filter((l) => /\bopacity-\d+\b/.test(l));
    for (const l of clases) expect(l).toMatch(/isExiting|entro|hover:opacity|opacity-100/);
  });
});
