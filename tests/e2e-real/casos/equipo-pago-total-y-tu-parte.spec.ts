import { test, expect } from '../ayudas/base';
import { consulta } from '../ayudas/base-de-datos';
import { Persona } from '../ayudas/personas';
import { idDeLaCuenta } from '../ayudas/trabajos-de-prueba';

/**
 * Spec 008, T13 (D10, criterio 19): una publicación de equipo muestra el pago total y el reparto en partes iguales, qué pasa si no se cubren los lugares y
 * que para pagar distinto es otro trabajo. Al ofertar (postularse o cotizar), quien trabaja ve su parte y que su oferta es solo por esa parte.
 */
async function equipoDeDos(clienteId: string, admiteMenos: boolean): Promise<{ jobId: string; titulo: string }> {
  const titulo = `[PRUEBA] Mudanza en equipo ${Date.now()}`;
  const [{ id }] = await consulta<{ id: string }>(
    `INSERT INTO jobs (id, title, summary, description, price, category, location, start_date, end_date, client_id, status, selected_workers, max_workers,
       partial_start_allowed, allow_counter_offers, publication_paid, created_at, updated_at)
     VALUES (gen_random_uuid(), $1, 'Resumen de prueba', 'Descripción de un trabajo de prueba.', 10000, 'Reparaciones', 'Corrientes',
       now() + interval '7 days', now() + interval '8 days', $2, 'open', ARRAY[]::uuid[], 2, $3, true, true, now(), now()) RETURNING id`,
    [titulo, clienteId, admiteMenos],
  );
  return { jobId: id, titulo };
}

test('T13 · equipo de 2: pago total y reparto en la ficha; «tu parte» al postularse y al cotizar @celular', async ({ page, otraPersona }) => {
  const cliente = Persona.nueva(page, 'equipo-t13');
  await cliente.darseDeAlta();
  const clienteId = await idDeLaCuenta(cliente.correo);
  const flexible = await equipoDeDos(clienteId, true);
  const completo = await equipoDeDos(clienteId, false);

  const otra = await otraPersona();
  const trabaja = Persona.nueva(otra, 'parte-t13');
  await trabaja.darseDeAlta();

  // La ficha: pago total, cuánto cobra cada lugar y que para pagar distinto es otro trabajo.
  await otra.goto(`/jobs/${flexible.jobId}`);
  const reparto = otra.getByTestId('reparto-del-equipo');
  await expect(reparto).toContainText('Pago total $10.000 para 2 lugares: cada lugar cobra $5.000');
  await expect(reparto).toContainText('para pagarle distinto a alguien, se publica otro trabajo');
  await expect(reparto).toContainText('quienes empiezan se reparten todo el presupuesto');

  // Si exige el equipo completo: si no se cubre, no empieza y lo pagado vuelve como saldo a favor.
  await otra.goto(`/jobs/${completo.jobId}`);
  await expect(otra.getByTestId('reparto-del-equipo')).toContainText('lo pagado vuelve como saldo a favor de quien publicó');

  // Al postularse: «tu parte», y ya no se promete un reparto distinto.
  await otra.goto(`/jobs/${flexible.jobId}/apply`);
  const tuParte = otra.getByTestId('tu-parte');
  await expect(tuParte).toContainText('Tu parte es $5.000. Tu oferta, con otro monto o con una cotización, es solo por tu parte');
  await expect(otra.getByText('reparte distinto')).toHaveCount(0);

  // Al cotizar: lo mismo, arriba del formulario.
  await otra.goto(`/quotes/new?recipientId=${clienteId}&jobId=${flexible.jobId}&apply=true`);
  await expect(otra.getByTestId('tu-parte')).toContainText('Tu parte es $5.000');
});
