import { test, expect } from '../ayudas/base';
import { administradorEn, aprobarPublicacion, clienteQueLlegaAlPago, publicarYLlegarAlPago } from '../ayudas/flujos';
import { consulta } from '../ayudas/base-de-datos';

/**
 * Pagar con SALDO (pedido del dueño, 2026-12-05): «no se diferencia el panel cuando paga con saldo o no, además sigue diciendo por transferencia. Cuando se paga
 * con saldo mostrar en historial el saldo antes del pago y luego de este».
 *
 * Una persona con saldo publica y paga con él (por la pantalla, como lo hace de verdad); después el administrador mira la lista de Pagos, el detalle del pago
 * en la publicación y la persona mira sus propios «Detalles del pago»: todos dicen «Saldo de DOAPP» (nunca «Transferencia») y el saldo de antes y de después.
 */
const SALDO_INICIAL = 900_000;
const pesos = (n: number) => `$${n.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

test('el pago con saldo se distingue de una transferencia en el panel y el historial dice el saldo de antes y de después', async ({ page, otraPersona }, info) => {
  const cliente = await clienteQueLlegaAlPago(page);
  // Una cuenta con saldo (y su asiento en el libro: un saldo real siempre lo tiene).
  await consulta('UPDATE users SET balance_ars = $2 WHERE lower(email) = lower($1)', [cliente.correo, SALDO_INICIAL]);
  await consulta(
    `INSERT INTO balance_transactions (id, user_id, type, amount, balance_before, balance_after, description, status, metadata, created_at, updated_at)
     SELECT gen_random_uuid(), id, 'bonus', $2, 0, $2, 'Saldo inicial de la prueba', 'completed', '{}'::jsonb, now() - interval '1 day', now() - interval '1 day' FROM users WHERE lower(email) = lower($1)`,
    [cliente.correo, SALDO_INICIAL],
  );

  const trabajo = await publicarYLlegarAlPago(page);
  // El resumen dice cuánto se descuenta con saldo, sin el costo de procesamiento (observación F, regresión 006): el mismo monto que el botón.
  const conSaldo = page.getByTestId('total-con-saldo');
  await expect(conSaldo).toBeVisible();
  const montoDelBoton = (await page.getByRole('button', { name: /con mi saldo/ }).innerText()).match(/\$[\d.,]+/)![0];
  await expect(conSaldo).toContainText(montoDelBoton);
  await expect(page.getByText('Pagás lo mismo con cualquier medio de pago')).toHaveCount(0);
  await page.getByRole('button', { name: /con mi saldo/ }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Publicación pagada con tu saldo' })).toBeVisible();

  // Lo que quedó en la base: el descuento y el pago.
  const [pago] = await consulta<{ id: string; amount: string; payment_method: string; status: string }>(
    `SELECT p.id, p.amount, p.payment_method, p.status FROM payments p JOIN users u ON u.id = p.payer_id WHERE lower(u.email) = lower($1) AND p.payment_type = 'job_publication' ORDER BY p.created_at DESC LIMIT 1`,
    [cliente.correo],
  );
  expect(pago.payment_method).toBe('balance');
  const descontado = Number(pago.amount);
  const antes = SALDO_INICIAL;
  const despues = Math.round((antes - descontado) * 100) / 100;
  const [{ balance_ars }] = await consulta<{ balance_ars: string }>('SELECT balance_ars FROM users WHERE lower(email) = lower($1)', [cliente.correo]);
  expect(Number(balance_ars)).toBeCloseTo(despues, 2);

  // 1) La lista de Pagos del administrador: «Saldo de DOAPP» (no «Transferencia») y el saldo de antes y de después.
  const admin = await otraPersona();
  await administradorEn(admin);
  // La búsqueda del servidor mira la descripción del pago («Publicación pagada con saldo: <título>»), no el correo de quien pagó.
  await admin.goto(`/admin/pending-payments?search=${encodeURIComponent(trabajo.datos.titulo)}`);
  const fila = admin.getByRole('row').filter({ hasText: cliente.correo });
  await expect(fila).toBeVisible();
  await expect(fila.getByTestId('metodo-saldo')).toHaveText('Saldo');
  await expect(fila.getByTestId('metodo-saldo')).toHaveAttribute('title', /Saldo de DOAPP/);
  await expect(fila).not.toContainText('Transferencia');
  await expect(fila).not.toContainText('Sin comprobante');
  await expect(fila.getByTestId('saldo-antes')).toHaveText(pesos(antes));
  await expect(fila.getByTestId('saldo-descontado')).toHaveText(`−${pesos(descontado)}`);
  await expect(fila.getByTestId('saldo-despues')).toHaveText(pesos(despues));
  await admin.screenshot({ path: info.outputPath('1-lista-de-pagos.png') });
  // La tarjeta del saldo (columna «Comprobante»), de día y de noche.
  await fila.getByTestId('saldo-del-pago').scrollIntoViewIfNeeded();
  await fila.getByTestId('saldo-del-pago').screenshot({ path: info.outputPath('1b-tarjeta-del-saldo-claro.png') });
  await admin.evaluate(() => document.documentElement.classList.add('dark'));
  await admin.waitForTimeout(400);
  await fila.getByTestId('saldo-del-pago').screenshot({ path: info.outputPath('1c-tarjeta-del-saldo-oscuro.png') });
  await admin.evaluate(() => document.documentElement.classList.remove('dark'));

  // 2) «Detalles del pago» de la publicación, vistos por el administrador: método, aprobado solo y la historia con el saldo.
  // Una publicación en revisión la ve SOLO quien la publicó, ni siquiera el equipo por esta ruta (regla del dueño, 2026-12-09: `TRABAJO_NO_PUBLICADO`, la
  // administración la revisa desde su panel). Así que primero la aprueba desde el panel, como en la vida real, y recién publicada la abre.
  await aprobarPublicacion(admin, trabajo.datos.titulo);
  await admin.goto(`/jobs/${trabajo.jobId}`);
  await admin.getByTestId('detalles-del-pago').getByRole('button', { name: /Detalles del pago/ }).click();
  const detalle = admin.getByTestId('detalles-del-pago');
  await expect(detalle.getByTestId('dato-metodo')).toContainText('Saldo de DOAPP');
  await expect(detalle.getByTestId('dato-saldo-antes')).toContainText(pesos(antes));
  await expect(detalle.getByTestId('dato-saldo-descontado')).toContainText(pesos(descontado));
  await expect(detalle.getByTestId('dato-saldo-despues')).toContainText(pesos(despues));
  const historia = detalle.getByTestId('evento-saldo_descontado');
  await expect(historia).toContainText('Saldo descontado');
  await expect(historia).toContainText(`Tenía ${pesos(antes)} de saldo, se descontaron ${pesos(descontado)} y le quedaron ${pesos(despues)}.`);
  await expect(detalle.getByTestId('evento-comprobante')).toHaveCount(0);
  await expect(detalle.getByTestId('sin-comprobante')).toContainText('Se pagó con el saldo de DOAPP: no hay comprobante que revisar.');
  await admin.screenshot({ path: info.outputPath('2-detalles-del-pago-equipo.png'), fullPage: true });

  // 3) Quien publicó ve lo mismo en sus «Detalles del pago».
  await page.goto(`/jobs/${trabajo.jobId}`);
  await page.getByTestId('detalles-del-pago').getByRole('button', { name: /Detalles del pago/ }).click();
  const propio = page.getByTestId('detalles-del-pago');
  await expect(propio.getByTestId('dato-saldo-antes')).toContainText(pesos(antes));
  await expect(propio.getByTestId('dato-saldo-despues')).toContainText(pesos(despues));
  await expect(propio.getByTestId('evento-saldo_descontado')).toContainText('Saldo descontado');
  await page.screenshot({ path: info.outputPath('3-detalles-del-pago-propio.png'), fullPage: true });

  // 4) El historial de saldo de la propia persona («Mi saldo»): el movimiento del pago dice el saldo de antes y el de después.
  await page.goto('/balance');
  const movimiento = page.getByTestId('saldo-del-movimiento').filter({ hasText: 'Saldo antes' });
  await expect(movimiento).toHaveCount(1);
  await expect(movimiento).toHaveText(`Saldo antes: ${pesos(antes)} → después: ${pesos(despues)}`);
  await page.screenshot({ path: info.outputPath('4-mi-saldo.png'), fullPage: true });
});
