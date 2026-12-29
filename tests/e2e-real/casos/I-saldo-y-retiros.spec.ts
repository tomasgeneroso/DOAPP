import { test, expect } from '../ayudas/base';
import { Persona } from '../ayudas/personas';
import { consulta } from '../ayudas/base-de-datos';
import { idDeLaCuenta } from '../ayudas/trabajos-de-prueba';
import type { Page } from '@playwright/test';

/**
 * Parte I de la lista de pruebas manuales: saldo y retiros.
 *
 * Estos casos salieron de lo que vio el dueño al probar a mano: el monto pendiente con un cero adelante («$02407.52»), un código larguísimo que pisaba la
 * fecha, el aviso de éxito arriba de la página (a veces fuera de la vista) y sin una explicación de qué sigue.
 */

const CBU_GALICIA = '0070099220000067797370';

/** Una cuenta dada de alta con saldo (y su asiento en el libro: un saldo real siempre lo tiene). */
async function personaConSaldo(page: Page, monto: number): Promise<Persona> {
  const persona = Persona.nueva(page, 'retira');
  await persona.darseDeAlta();
  await consulta('UPDATE users SET balance_ars = $2 WHERE lower(email) = lower($1)', [persona.correo, monto]);
  await consulta(
    `INSERT INTO balance_transactions (id, user_id, type, amount, balance_before, balance_after, description, status, metadata, created_at, updated_at)
     SELECT gen_random_uuid(), id, 'adjustment', $2, 0, $2, 'Saldo inicial de la prueba', 'completed', '{}'::jsonb, now(), now() FROM users WHERE lower(email) = lower($1)`,
    [persona.correo, monto],
  );
  return persona;
}

async function cargarCuenta(page: Page, opciones: { banco: string; titular?: string; cbu?: string; lemonTag?: string; guardar?: boolean }) {
  await page.goto('/withdrawals');
  await expect(page.getByRole('heading', { name: 'Nueva Solicitud' })).toBeVisible();
  await page.getByRole('radio', { name: /Cargar una cuenta|Otra cuenta/ }).check();
  await page.locator('form input[type=text]').first().fill(opciones.titular ?? 'Retira Prueba');
  await page.locator('form select').first().selectOption(opciones.banco);
  if (opciones.cbu) await page.locator('input.font-mono').fill(opciones.cbu);
  if (opciones.lemonTag) await page.getByPlaceholder('$tunombre').fill(opciones.lemonTag);
  const guardar = page.getByRole('checkbox', { name: /Guardar esta cuenta en mi perfil/ });
  if (opciones.guardar === false) await guardar.uncheck();
}

/**
 * Manda el pedido. A una cuenta que no es de Mercado Pago, el retiro cuesta el 1,2 % (spec 009, P2) y se confirma con lo que llega:
 * de $5.000, $4.940.
 */
async function pedirRetiro(page: Page, recibirias = '4.940') {
  await page.getByRole('button', { name: /Solicitar retiro|Enviar solicitud|Solicitar/i }).click();
  const ventana = page.getByRole('dialog').filter({ hasText: 'Tu retiro tiene un costo' });
  await expect(ventana).toContainText(`Recibirías $${recibirias}`);
  await ventana.getByRole('button', { name: `Retirar $${recibirias}` }).click();
}

test.describe('I · Saldo y retiros', () => {
  test('I1 · retirar el saldo completo: el aviso sale abajo a la derecha y se cierra, el monto y la cuenta se leen bien, y dice qué sigue', async ({ page }) => {
    await personaConSaldo(page, 5000);
    await cargarCuenta(page, { banco: 'Banco Galicia', cbu: CBU_GALICIA });
    await pedirRetiro(page);

    // El aviso de éxito: abajo a la derecha de lo que se ve, y con una X para cerrarlo. La primera cuenta que se carga también espera (es lo mismo que antes
    // pedía guardarla en el perfil y esperar), y el aviso lo dice.
    const aviso = page.getByRole('status').filter({ hasText: 'Solicitud de retiro enviada' });
    await expect(aviso).toBeVisible();
    const vista = page.viewportSize()!;
    const caja = (await aviso.boundingBox())!;
    expect(caja.x + caja.width).toBeGreaterThan(vista.width * 0.6);
    expect(caja.y).toBeGreaterThan(vista.height * 0.4);
    await expect(aviso).toContainText('la primera que cargás');
    await expect(aviso).toContainText('un administrador tiene que aprobar el envío del retiro a tu cuenta');
    // Una foto de lo que ve la persona (queda en .registros, que no se sube al repositorio).
    await page.screenshot({ path: 'tests/e2e-real/.registros/I1-aviso-abajo-a-la-derecha.png' });
    await aviso.getByRole('button', { name: 'Cerrar aviso' }).click();
    await expect(aviso).toBeHidden();
    await page.screenshot({ path: 'tests/e2e-real/.registros/I1-lista-del-retiro.png', fullPage: true });

    // La lista: el monto con formato (sin el «0» adelante), la cuenta enmascarada (no el código cifrado) y la explicación.
    const texto = (await page.locator('body').innerText()).replace(/\s+/g, ' ');
    expect(texto).toContain('$5.000,00');
    expect(texto).not.toMatch(/\$05000/);
    expect(texto).toContain('CBU ****7370');
    expect(texto).not.toMatch(/[0-9a-f]{24,}/i);
    await expect(page.getByText('Un administrador tiene que aprobar el envío del retiro a tu cuenta. Suele hacerlo en 24 a 48 horas hábiles. Gracias por tu paciencia.')).toBeVisible();
    await expect(page.getByText(/Es una cuenta nueva: por seguridad se procesa a partir del/)).toBeVisible();
    // Mientras hay uno en curso no se ofrece pedir otro.
    await expect(page.getByText('Ya tenés un retiro en curso')).toBeVisible();

    // Guardada en el perfil: la próxima vez se ofrece como destino, sin el número entero.
    const [perfil] = await consulta<{ banking_info: any }>(`SELECT banking_info FROM users WHERE balance_ars = 5000 AND banking_info IS NOT NULL ORDER BY updated_at DESC LIMIT 1`);
    expect(perfil.banking_info.bankName).toBe('Banco Galicia');
    expect(String(perfil.banking_info.cbu)).not.toBe(CBU_GALICIA); // cifrado en la base
  });

  test('I7 · cancelar un retiro pendiente: el aviso también sale abajo a la derecha', async ({ page }) => {
    await personaConSaldo(page, 3000);
    await cargarCuenta(page, { banco: 'Banco Galicia', cbu: CBU_GALICIA });
    await pedirRetiro(page, '2.964');
    await page.getByRole('status').filter({ hasText: 'Solicitud de retiro enviada' }).getByRole('button', { name: 'Cerrar aviso' }).click();

    await page.getByRole('button', { name: 'Cancelar' }).first().click();
    await page.getByRole('button', { name: /Sí, cancelar/ }).click();
    await expect(page.getByRole('status').filter({ hasText: /cancelad/i })).toBeVisible();
    // Se puede volver a pedir.
    await expect(page.getByRole('heading', { name: 'Nueva Solicitud' })).toBeVisible();
    await expect(page.getByText('Ya tenés un retiro en curso')).toBeHidden();
  });

  test('I16 · retirar a una cuenta de Lemon con el $lemontag: alcanza con uno de los tres datos, y sin ninguno no deja', async ({ page }) => {
    await personaConSaldo(page, 4000);
    await cargarCuenta(page, { banco: 'Lemon', titular: 'Lemon Prueba' });
    await page.getByRole('button', { name: /Solicitar retiro|Enviar solicitud|Solicitar/i }).click();
    await expect(page.getByText('Para cobrar en Lemon cargá tu $lemontag, tu alias o tu CVU.')).toBeVisible();

    await page.getByPlaceholder('$tunombre').fill('Lemon.Prueba');
    await pedirRetiro(page, '3.952');
    await expect(page.getByRole('status').filter({ hasText: 'Solicitud de retiro enviada' })).toBeVisible();
    await expect(page.getByText('$lemon.prueba')).toBeVisible();
    const [fila] = await consulta<{ banking_info: any }>(`SELECT banking_info FROM withdrawal_requests ORDER BY created_at DESC LIMIT 1`);
    expect(fila.banking_info.bankName).toBe('Lemon');
    expect(fila.banking_info.lemonTag).toBe('$lemon.prueba');
  });

  test('I17 · retirar a OTRA cuenta distinta de la del perfil: se puede, pero por seguridad espera 24 horas y la persona lo lee', async ({ page }) => {
    const persona = await personaConSaldo(page, 6000);
    // Primero deja una cuenta en el perfil con un retiro, lo cancela, y después pide a otra cuenta.
    await cargarCuenta(page, { banco: 'Banco Galicia', cbu: CBU_GALICIA });
    await pedirRetiro(page, '5.928');
    await page.getByRole('status').filter({ hasText: 'Solicitud de retiro enviada' }).getByRole('button', { name: 'Cerrar aviso' }).click();
    await page.getByRole('button', { name: 'Cancelar' }).first().click();
    await page.getByRole('button', { name: /Sí, cancelar/ }).click();
    await consulta(`UPDATE users SET banking_info_updated_at = now() - interval '48 hours' WHERE balance_ars = 6000`);

    await page.reload();
    // Ahora el perfil tiene una cuenta y se ofrece como primera opción.
    await expect(page.getByRole('radio', { name: /La cuenta de mi perfil/ })).toBeChecked();
    await expect(page.getByText(/Banco Galicia · CBU \*\*\*\*7370/)).toBeVisible();

    await page.getByRole('radio', { name: /Otra cuenta/ }).check();
    await page.locator('form input[type=text]').first().fill('Otra Persona');
    await page.locator('form select').first().selectOption('Banco Nación');
    await page.locator('input.font-mono').fill('0110012330001234567890');
    await page.getByRole('checkbox', { name: /Guardar esta cuenta en mi perfil/ }).uncheck();
    await expect(page.getByText(/se procesa recién pasadas 24 horas/)).toBeVisible();
    await pedirRetiro(page, '5.928');

    await expect(page.getByRole('status').filter({ hasText: 'pasadas 24 horas' })).toBeVisible();
    await expect(page.getByText(/Es una cuenta nueva: por seguridad se procesa a partir del/)).toBeVisible();
    // No se guardó en el perfil.
    const [perfil] = await consulta<{ banking_info: any }>(`SELECT banking_info FROM users WHERE lower(email) = lower($1)`, [persona.correo]);
    expect(perfil.banking_info.bankName).toBe('Banco Galicia');
  });

  // Spec 009, T7 (C3): al terminar un contrato el cobro entra al saldo y se liquida en una fecha. La pantalla lo dice, con su contrato, y no ofrece «pedir el cobro».
  test('I18 · un cobro de un contrato terminado figura «a liquidar» con el día en que se liquida, y no se pide', async ({ page, otraPersona }) => {
    const paginaDelCliente = await otraPersona();
    const cliente = Persona.nueva(paginaDelCliente, 'cliente');
    await cliente.darseDeAlta();
    const trabajador = Persona.nueva(page, 'cobra');
    await trabajador.darseDeAlta();
    const clienteId = await idDeLaCuenta(cliente.correo);
    const trabajadorId = await idDeLaCuenta(trabajador.correo);
    const titulo = `Arreglo de un portón ${Date.now()}`;
    const [{ id: jobId }] = await consulta<{ id: string }>(
      `INSERT INTO jobs (id, title, summary, description, price, category, location, start_date, end_date, client_id, doer_id, status, selected_workers, max_workers, publication_paid, created_at, updated_at)
       VALUES (gen_random_uuid(), $1, 'Resumen de prueba', 'Descripción de un trabajo de prueba.', 15000, 'Reparaciones', 'Corrientes', now() - interval '6 hours', now() - interval '1 hour', $2, $3, 'completed', ARRAY[$3::uuid], 1, true, now(), now()) RETURNING id`,
      [titulo, clienteId, trabajadorId],
    );
    const [{ id: contratoId }] = await consulta<{ id: string }>(
      `INSERT INTO contracts (id, job_id, client_id, doer_id, type, price, total_price, start_date, end_date, status, payment_status, escrow_status, terms_accepted, terms_accepted_by_client, terms_accepted_by_doer, client_confirmed, doer_confirmed, created_at, updated_at)
       VALUES (gen_random_uuid(), $1, $2, $3, 'trabajo', 15000, 15000, now() - interval '6 hours', now() - interval '1 hour', 'completed', 'completed', 'released', true, true, true, true, true, now(), now()) RETURNING id`,
      [jobId, clienteId, trabajadorId],
    );
    // Lo que deja el cierre (services/cobroAlTerminar.ts): el cobro acreditado al saldo, con la fecha desde la que se puede retirar.
    await consulta('UPDATE users SET balance_ars = 15000 WHERE id = $1', [trabajadorId]);
    await consulta(
      `INSERT INTO balance_transactions (id, user_id, type, amount, balance_before, balance_after, description, status, related_contract_id, metadata, created_at, updated_at)
       VALUES (gen_random_uuid(), $1, 'payment', 15000, 0, 15000, $2, 'completed', $3::uuid, jsonb_build_object('contractId', $3::text, 'jobId', $4::text, 'disponibleDesde', to_char((now() + interval '7 days') AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')), now(), now())`,
      [trabajadorId, `Cobro por el trabajo «${titulo}»`, contratoId, jobId],
    );

    await page.goto('/withdrawals');
    const aLiquidar = page.getByTestId('a-liquidar');
    await expect(aLiquidar).toContainText(`de «${titulo}»: se liquida el`);
    const tarjeta = page.getByTestId('cobro-pendiente').filter({ hasText: titulo });
    await expect(tarjeta.getByTestId('estado-del-cobro')).toHaveText('A liquidar');
    await expect(tarjeta.getByTestId('detalle-del-cobro')).toContainText('Se liquida el');
    await expect(tarjeta.getByTestId('dias-que-faltan')).toHaveText('Faltan 7 días');
    await expect(page.getByRole('button', { name: 'Pedir el cobro' })).toHaveCount(0);
    await expect(page.getByText(/pedí el cobro/i)).toHaveCount(0);
    await page.screenshot({ path: 'tests/e2e-real/.registros/I18-a-liquidar.png', fullPage: true });

    // Spec 009, T31 y T32 (QA de staging del 2026-12-29): el dashboard no llama «disponible» a lo que falta liquidar, y el saldo dice la fecha.
    await page.goto('/dashboard');
    await expect(page.getByText('Tu saldo', { exact: true })).toBeVisible();
    await expect(page.getByTestId('disponible-del-saldo')).toContainText('Disponible para usar o retirar ahora: $0,00');
    await page.goto('/balance');
    await expect(page.getByTestId('estado-del-cobro').first()).toContainText(/^Acreditado en tu saldo — se liquida el \d+\/\d+\/\d{4}$/);
  });
});
