import { test, expect } from '../ayudas/base';
import { clienteQueLlegaAlPago, publicarYLlegarAlPago } from '../ayudas/flujos';

/**
 * Hallazgo del dueño en staging (2026-12-23): «cada vez que entro a my-jobs, se actualiza 3 veces la pantalla». Además de la entrada, cada
 * recarga (la reconexión del aviso en vivo, un trabajo, pago o postulación que cambia) cambiaba la pantalla entera por la ruedita de «Cargando…».
 * La ruedita va solo la primera vez; lo demás se recarga por detrás, sin tapar lo que se está mirando.
 */
test('una recarga de «Mis trabajos» (la reconexión del aviso en vivo) no vuelve a tapar la pantalla con «Cargando…»', async ({ page }) => {
  await clienteQueLlegaAlPago(page);
  await publicarYLlegarAlPago(page);

  // Guarda las conexiones del aviso en vivo, para poder cortarlas como se cortan cuando se cae la red.
  await page.addInitScript(() => {
    const Original = window.WebSocket;
    (window as any).__conexiones = [];
    window.WebSocket = class extends Original {
      constructor(...a: ConstructorParameters<typeof WebSocket>) {
        super(...a);
        (window as any).__conexiones.push(this);
      }
    } as typeof WebSocket;
  });
  await page.goto('/my-jobs');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.waitForTimeout(2000);

  // Desde acá, cuenta cada vez que aparece la pantalla entera de «Cargando…» y cada vez que se piden los trabajos.
  await page.evaluate(() => {
    (window as any).__ruedas = 0;
    new MutationObserver((cambios) => {
      for (const c of cambios) for (const n of Array.from(c.addedNodes)) {
        // React reusa el contenedor de la pantalla y cambia lo de adentro: se cuenta la ruedita que aparece centrada en la pantalla entera.
        const rueda = n instanceof HTMLElement ? (n.matches('.animate-spin') ? n : n.querySelector('.animate-spin')) : null;
        if (rueda?.closest('div.min-h-screen.items-center')) (window as any).__ruedas += 1;
      }
    }).observe(document.body, { childList: true, subtree: true });
  });
  let pedidos = 0;
  page.on('request', (r) => { if (new URL(r.url()).pathname === '/api/jobs/my-jobs') pedidos += 1; });

  // Se corta la red y vuelve: el aviso en vivo se reconecta y la pantalla recarga lo que pudo haber cambiado.
  await expect.poll(() => page.evaluate(() => (window as any).__conexiones.filter((c: WebSocket) => c.readyState === 1).length)).toBeGreaterThan(0);
  await page.evaluate(() => (window as any).__conexiones.forEach((c: WebSocket) => c.close()));
  await expect.poll(() => pedidos, { timeout: 30_000 }).toBeGreaterThan(0);
  await page.waitForTimeout(1500);

  expect(await page.evaluate(() => (window as any).__ruedas)).toBe(0);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
});

test('al entrar a «Mis trabajos» la pantalla y el encabezado se arman una sola vez (cada vez que se arman, piden sus datos de nuevo)', async ({ page }) => {
  await clienteQueLlegaAlPago(page);
  await publicarYLlegarAlPago(page);

  const pedidos: Record<string, number> = {};
  page.on('request', (r) => {
    const ruta = new URL(r.url()).pathname;
    if (['/api/jobs/my-jobs', '/api/chat/unread-count', '/api/disputes/my-disputes'].includes(ruta)) pedidos[ruta] = (pedidos[ruta] ?? 0) + 1;
  });
  await page.goto('/my-jobs');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.waitForTimeout(3000);

  // «Mis trabajos» (la página), y el contador de chats y el de reclamos (el encabezado): una vez cada uno.
  expect(pedidos).toEqual({ '/api/jobs/my-jobs': 1, '/api/chat/unread-count': 1, '/api/disputes/my-disputes': 1 });
});
