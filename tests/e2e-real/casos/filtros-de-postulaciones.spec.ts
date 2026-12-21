import { test, expect } from '../ayudas/base';
import { consulta } from '../ayudas/base-de-datos';
import { Persona } from '../ayudas/personas';
import { idDeLaCuenta } from '../ayudas/trabajos-de-prueba';

/**
 * Spec 008, T15 (criterio 18): quien publicó filtra a quienes se postularon, en la pantalla. Tres postulados de distinto puntaje, profesión y monto:
 * cada filtro deja los que corresponde.
 */
test('T15 · filtrar postulados y ofertas por tipo, puntaje, profesión y precio', async ({ page }) => {
  const cliente = Persona.nueva(page, 'filtros-t15');
  await cliente.darseDeAlta();
  const clienteId = await idDeLaCuenta(cliente.correo);
  const titulo = `[PRUEBA] Instalación eléctrica ${Date.now()}`;
  const [{ id: jobId }] = await consulta<{ id: string }>(
    `INSERT INTO jobs (id, title, summary, description, price, category, location, start_date, end_date, client_id, status, selected_workers, max_workers,
       allow_counter_offers, publication_paid, created_at, updated_at)
     VALUES (gen_random_uuid(), $1, 'Resumen de prueba', 'Descripción de un trabajo de prueba.', 10000, 'Reparaciones', 'Corrientes',
       now() + interval '7 days', now() + interval '8 days', $2, 'open', ARRAY[]::uuid[], 1, true, true, now(), now()) RETURNING id`,
    [titulo, clienteId],
  );

  // Ana: electricista, 4,8, al precio publicado. Beto: plomero, 3,9, ofrece $8.000. Caro: electricista, 4,2, ofrece $12.500.
  const postulados = [
    { nombre: 'Ana', rating: 4.8, profesion: 'electricista', precio: 10000 },
    { nombre: 'Beto', rating: 3.9, profesion: 'plomero', precio: 8000 },
    { nombre: 'Caro', rating: 4.2, profesion: 'electricista', precio: 12500 },
  ];
  for (const p of postulados) {
    const [{ id }] = await consulta<{ id: string }>(
      `INSERT INTO users (id, name, username, email, password, role, rating, profession, created_at, updated_at)
       VALUES (gen_random_uuid(), $1, $2, $3, 'x', 'doer', $4, $5, now(), now()) RETURNING id`,
      [`${p.nombre} Postulada T15`, `t15_${p.nombre.toLowerCase()}_${Date.now()}`, `t15-${p.nombre.toLowerCase()}-${Date.now()}@prueba.doapp`, p.rating, p.profesion],
    );
    await consulta(
      `INSERT INTO proposals (id, job_id, freelancer_id, client_id, cover_letter, proposed_price, estimated_duration, status, is_counter_offer, created_at, updated_at)
       VALUES (gen_random_uuid(), $1, $2, $3, 'Tengo experiencia en esto.', $4, 1, 'pending', $5, now(), now())`,
      [jobId, id, clienteId, p.precio, p.precio !== 10000],
    );
  }

  await page.goto(`/jobs/${jobId}`);
  const tarjetas = page.getByTestId('tarjeta-de-postulacion');
  await expect(tarjetas).toHaveCount(3, { timeout: 20_000 });
  const filtros = page.getByTestId('filtros-de-postulaciones');
  const quedan = async (nombres: string[]) => {
    await expect(tarjetas).toHaveCount(nombres.length);
    for (const n of nombres) await expect(tarjetas.filter({ hasText: `${n} Postulada T15` })).toHaveCount(1);
  };

  await filtros.getByTestId('filtro-tipo').selectOption('postulados');
  await quedan(['Ana']);
  await filtros.getByTestId('filtro-tipo').selectOption('ofertas');
  await quedan(['Beto', 'Caro']);
  await filtros.getByTestId('filtro-precio-desde').fill('9000');
  await quedan(['Caro']);
  await expect(page.getByTestId('filtros-mostrando')).toHaveText('Mostrando 1 de 3');

  await filtros.getByTestId('limpiar-filtros').click();
  await quedan(['Ana', 'Beto', 'Caro']);
  await filtros.getByTestId('filtro-puntaje').selectOption('4');
  await quedan(['Ana', 'Caro']);
  await filtros.getByTestId('filtro-profesion').selectOption('plomero');
  await expect(tarjetas).toHaveCount(0);
  await expect(page.getByTestId('filtros-sin-resultados')).toBeVisible();
  await filtros.getByTestId('filtro-puntaje').selectOption('');
  await quedan(['Beto']);
});

/**
 * QA de staging (2026-12-21, caso 22): «no existe filtro de profesión». Estaba, pero se escondía cuando ninguna persona postulada había cargado su
 * profesión en el perfil (las cuentas de prueba no la tienen). Ahora está siempre: sin profesiones cargadas, apagado y diciendo por qué.
 *
 * Y el mismo trabajo sirve para el otro hallazgo de ese recorrido (caso 18): aceptar desde la ficha una oferta MAYOR a lo pagado dejaba la ventana
 * «Confirmar selección» abierta sin avanzar. Ahora lleva a la cotización con la ventana para pagar la diferencia, que muestra también el costo de
 * procesamiento (antes el total tenía $112,20 que no figuraban en ningún renglón).
 */
test('QA 22 y 18 · el filtro de profesión se ve aunque nadie la cargó, y aceptar una oferta mayor lleva a pagar la diferencia', async ({ page }) => {
  const cliente = Persona.nueva(page, 'qa-22-18');
  await cliente.darseDeAlta();
  const clienteId = await idDeLaCuenta(cliente.correo);
  const titulo = `[PRUEBA] Pintura QA 22 ${Date.now()}`;
  const [{ id: jobId }] = await consulta<{ id: string }>(
    `INSERT INTO jobs (id, title, summary, description, price, category, location, start_date, end_date, client_id, status, selected_workers, max_workers,
       allow_counter_offers, publication_paid, created_at, updated_at)
     VALUES (gen_random_uuid(), $1, 'Resumen de prueba', 'Descripción de un trabajo de prueba.', 10000, 'Pintura', 'Corrientes',
       now() + interval '7 days', now() + interval '8 days', $2, 'open', ARRAY[]::uuid[], 1, true, true, now(), now()) RETURNING id`,
    [titulo, clienteId],
  );
  const [{ id: doerId }] = await consulta<{ id: string }>(
    `INSERT INTO users (id, name, username, email, password, role, rating, created_at, updated_at)
     VALUES (gen_random_uuid(), 'Dani Postulada QA22', $1, $2, 'x', 'doer', 4.5, now(), now()) RETURNING id`,
    [`qa22_dani_${Date.now()}`, `qa22-dani-${Date.now()}@prueba.doapp`],
  );
  const [{ id: propuestaId }] = await consulta<{ id: string }>(
    `INSERT INTO proposals (id, job_id, freelancer_id, client_id, cover_letter, proposed_price, estimated_duration, status, is_counter_offer, created_at, updated_at)
     VALUES (gen_random_uuid(), $1, $2, $3, 'Lo hago por un poco más.', 12000, 1, 'pending', true, now(), now()) RETURNING id`,
    [jobId, doerId, clienteId],
  );

  // Los filtros aparecen desde dos postulaciones: una más, al precio publicado y también sin profesión.
  const [{ id: otroId }] = await consulta<{ id: string }>(
    `INSERT INTO users (id, name, username, email, password, role, rating, created_at, updated_at)
     VALUES (gen_random_uuid(), 'Eli Postulada QA22', $1, $2, 'x', 'doer', 4.0, now(), now()) RETURNING id`,
    [`qa22_eli_${Date.now()}`, `qa22-eli-${Date.now()}@prueba.doapp`],
  );
  await consulta(
    `INSERT INTO proposals (id, job_id, freelancer_id, client_id, cover_letter, proposed_price, estimated_duration, status, is_counter_offer, created_at, updated_at)
     VALUES (gen_random_uuid(), $1, $2, $3, 'Me postulo al precio publicado.', 10000, 1, 'pending', false, now(), now())`,
    [jobId, otroId, clienteId],
  );

  await page.goto(`/jobs/${jobId}`);
  await expect(page.getByTestId('tarjeta-de-postulacion')).toHaveCount(2, { timeout: 20_000 });
  const tarjeta = page.getByTestId('tarjeta-de-postulacion').filter({ hasText: 'Dani Postulada QA22' });

  // Caso 22: el filtro está, apagado, y dice por qué.
  const profesion = page.getByTestId('filtros-de-postulaciones').getByTestId('filtro-profesion');
  await expect(profesion).toBeVisible();
  await expect(profesion).toBeDisabled();
  await expect(profesion).toContainText('Nadie indicó su profesión');

  // Caso 18: «Aceptar» → «Confirmar selección» → la cotización, con la ventana para pagar la diferencia.
  await tarjeta.getByRole('button', { name: 'Aceptar' }).click();
  await page.getByRole('button', { name: 'Confirmar selección' }).click();
  await expect(page).toHaveURL(new RegExp(`/proposals/${propuestaId}`), { timeout: 20_000 });
  const ventana = page.getByRole('dialog').filter({ hasText: 'Para aceptar la cotización, aboná el total' });
  await expect(ventana).toBeVisible();
  await expect(ventana).toContainText('Costo de procesamiento del pago');
  // Nadie quedó elegido ni hay contrato: falta la plata.
  const [{ n }] = await consulta<{ n: string }>(`SELECT count(*) AS n FROM contracts WHERE job_id = $1`, [jobId]);
  expect(Number(n)).toBe(0);
});
