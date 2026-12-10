import { test, expect } from '../ayudas/base';
import { consulta } from '../ayudas/base-de-datos';
import { Persona } from '../ayudas/personas';
import { contratarAMano, idDeLaCuenta, trabajoAbierto } from '../ayudas/trabajos-de-prueba';

/**
 * Un solo chat en la web (pedido del dueño, 2026-12-10: «hay dos vías para chatear: /messages y /chat; dejar el necesario sin perder cualidades»).
 * `/chat/:id` redirige a `/messages/:id` y `/messages` conserva todo lo que tenía la otra pantalla: código del trabajo, sugerencias de presentación,
 * «Proponer precio», los trabajos de la otra persona, el aviso «te eligieron» con el código de emparejamiento y el enlace al contrato.
 * Se prueba con servidor y base reales, en claro y oscuro, en escritorio y celular.
 */
test('el chat de /messages tiene todo lo del otro y /chat/:id redirige', async ({ page, otraPersona }, info) => {
  test.setTimeout(240_000);
  const yo = Persona.nueva(page, 'quien-pregunta');
  await yo.darseDeAlta();
  const otra = Persona.nueva(await otraPersona(), 'quien-publica');
  await otra.darseDeAlta();
  const [miId, suId] = [await idDeLaCuenta(yo.correo), await idDeLaCuenta(otra.correo)];
  const sello = Date.now().toString(36);

  // Un trabajo abierto de la otra persona y una conversación entre las dos, todavía SIN mensajes (no sale en la lista de /messages).
  const trabajo = await trabajoAbierto({ titulo: `[PRUEBA] Chat único ${sello}`, clienteId: suId });
  const [{ id: chat }] = await consulta<{ id: string }>(
    `INSERT INTO conversations (id, participants, job_id, type, unread_count, metadata, archived, archived_by, created_at, updated_at)
     VALUES (gen_random_uuid(), ARRAY[$1::uuid, $2::uuid], $3, 'direct', '{}'::jsonb, '{}'::jsonb, false, ARRAY[]::uuid[], now(), now()) RETURNING id`,
    [miId, suId, trabajo],
  );

  // ── La dirección vieja lleva a la nueva, con su consulta, y la conversación vacía se abre igual ──
  await page.goto(`/chat/${chat}?jobId=${trabajo}`);
  await page.waitForURL(new RegExp(`/messages/${chat}\\?jobId=${trabajo}$`));
  await expect(page.getByRole('heading', { name: otra.datos.nombre, exact: false }).first()).toBeVisible();
  await expect(page.getByTestId('conversacion-no-disponible')).toHaveCount(0);

  // ── Código del trabajo (como el de siempre: 8 caracteres en mayúsculas) ──
  await expect(page.getByTestId('codigo-del-trabajo')).toHaveText(new RegExp(`#${trabajo.substring(0, 8).toUpperCase()}`));

  // ── Sugerencias de presentación: solo mientras no hay mensajes; al elegir una queda escrita y se puede mandar ──
  await expect(page.getByTestId('sugerencias-de-presentacion')).toBeVisible();
  await page.getByRole('button', { name: /Sugerencias de presentación/ }).click();
  const primera = page.getByTestId('sugerencias-de-presentacion').getByRole('button').nth(1);
  const textoSugerido = (await primera.innerText()).trim();
  await primera.click();
  const caja = page.getByPlaceholder('Escribe un mensaje...');
  await expect(caja).toHaveValue(textoSugerido);
  await page.screenshot({ path: info.outputPath('chat-vacio-con-sugerencias.png') });
  await page.getByRole('button', { name: 'Enviar mensaje' }).click();
  await expect(page.getByText(textoSugerido).first()).toBeVisible();
  await expect(page.getByTestId('sugerencias-de-presentacion')).toHaveCount(0);

  // ── Los trabajos abiertos de la otra persona, con «Postularme» ──
  await page.getByTestId('ver-trabajos-de-la-otra-persona').click();
  const lista = page.getByTestId('trabajos-de-la-otra-persona');
  await expect(lista.getByText(`[PRUEBA] Chat único ${sello}`)).toBeVisible();
  await expect(lista.getByRole('button', { name: 'Postularme' })).toBeVisible();
  await page.screenshot({ path: info.outputPath('trabajos-de-la-otra-persona.png') });
  await page.getByTestId('ver-trabajos-de-la-otra-persona').click();
  await expect(lista).toHaveCount(0);

  // ── Proponer precio: se abre acá mismo (sin ir a otra pantalla), trae el trabajo elegido y la contraoferta llega al chat ──
  await page.getByTestId('proponer-precio').click();
  await expect(page).toHaveURL(new RegExp(`/messages/${chat}`));
  const panel = page.getByTestId('panel-proponer-precio');
  await expect(panel).toBeVisible();
  await expect(panel.getByText(`Precio publicado: $20.000 ARS`)).toBeVisible();
  await panel.getByLabel('Monto en pesos').fill('15000');
  await expect(panel.getByRole('button', { name: 'Enviar' })).toBeEnabled();
  await page.screenshot({ path: info.outputPath('proponer-precio.png') });
  await panel.getByRole('button', { name: 'Enviar' }).click();
  await expect(panel).toHaveCount(0);
  await expect(page.getByText(/Enviaste una contraoferta/).first()).toBeVisible();

  // ── Claro y oscuro, escritorio y celular: sin desborde horizontal ──
  for (const modo of ['light', 'dark'] as const) {
    for (const ancho of [1280, 390]) {
      await page.emulateMedia({ colorScheme: modo });
      await page.setViewportSize({ width: ancho, height: ancho >= 1000 ? 900 : 800 });
      await page.evaluate((m) => localStorage.setItem('theme', m), modo); // la app guarda el tema elegido y lo toma al cargar
      await page.reload();
      await expect(page.locator('html')).toHaveClass(modo === 'dark' ? /dark/ : /^((?!dark).)*$/);
      await expect(page.getByTestId('codigo-del-trabajo')).toBeVisible();
      await page.waitForTimeout(250);
      const desborde = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(desborde, `desborde horizontal en ${modo} a ${ancho}px`).toBeLessThanOrEqual(1);
      // Nada del chat queda fuera de la pantalla (el contenedor recorta lo que sobra: la página no se desplaza, pero el texto se cortaría).
      const fuera = await page.evaluate(() => {
        const ancho = document.documentElement.clientWidth;
        const sobran: string[] = [];
        for (const el of Array.from(document.querySelectorAll<HTMLElement>('[data-testid="proponer-precio"], [data-testid="ver-trabajos-de-la-otra-persona"], [data-testid="codigo-del-trabajo"], main form input'))) {
          const r = el.getBoundingClientRect();
          if (r.width > 0 && r.right > ancho + 1) sobran.push(`${el.getAttribute('data-testid') || el.tagName} termina en ${Math.round(r.right)}px`);
        }
        return sobran;
      });
      expect(fuera, `algo del chat queda fuera de la pantalla en ${modo} a ${ancho}px`).toEqual([]);
      await page.screenshot({ path: info.outputPath(`chat-${modo}-${ancho}.png`) });
    }
  }
});

test('quien fue elegido ve «seleccionado para el trabajo» y su código de emparejamiento; quien contrató no, y los dos ven el enlace al contrato', async ({ page, otraPersona }, info) => {
  test.setTimeout(240_000);
  const trabajador = Persona.nueva(page, 'elegido');
  await trabajador.darseDeAlta();
  const cliente = Persona.nueva(await otraPersona(), 'contrata');
  await cliente.darseDeAlta();
  const [doerId, clientId] = [await idDeLaCuenta(trabajador.correo), await idDeLaCuenta(cliente.correo)];
  const sello = Date.now().toString(36);

  const trabajo = await trabajoAbierto({ titulo: `[PRUEBA] Elegido ${sello}`, clienteId: clientId });
  await contratarAMano({ jobId: trabajo, clienteId: clientId, trabajadorId: doerId });
  const [{ id: contrato }] = await consulta<{ id: string }>('SELECT id FROM contracts WHERE job_id = $1', [trabajo]);
  const codigo = `T${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
  await consulta(`UPDATE contracts SET status = 'pending', pairing_code = $2, pairing_expiry = now() + interval '3 days' WHERE id = $1`, [contrato, codigo]);
  const [{ id: chat }] = await consulta<{ id: string }>(
    `INSERT INTO conversations (id, participants, job_id, contract_id, type, unread_count, metadata, archived, archived_by, last_message, last_message_at, created_at, updated_at)
     VALUES (gen_random_uuid(), ARRAY[$1::uuid, $2::uuid], $3, $4, 'contract', '{}'::jsonb, '{}'::jsonb, false, ARRAY[]::uuid[], 'Hola', now(), now(), now()) RETURNING id`,
    [clientId, doerId, trabajo, contrato],
  );
  await consulta(
    `INSERT INTO chat_messages (id, conversation_id, sender_id, message, type, metadata, read, deleted, created_at, updated_at)
     VALUES (gen_random_uuid(), $1, $2, 'Hola, quedamos en contacto por acá.', 'text', '{}'::jsonb, false, false, now(), now())`,
    [chat, clientId],
  );

  // Quien trabaja: el aviso, el código de emparejamiento y el enlace al contrato
  await page.goto(`/messages/${chat}`);
  const avisos = page.getByTestId('avisos-del-contrato-en-el-chat');
  await expect(avisos).toBeVisible();
  await expect(avisos.getByText(/Seleccionado para el trabajo/)).toBeVisible();
  await expect(page.getByTestId('codigo-de-emparejamiento')).toContainText(codigo);
  await expect(page.getByTestId('ver-contrato-del-chat')).toHaveAttribute('href', `/contracts/${contrato}`);
  // con una conversación que ya tiene mensajes no se ofrecen las sugerencias
  await expect(page.getByTestId('sugerencias-de-presentacion')).toHaveCount(0);
  await page.screenshot({ path: info.outputPath('avisos-de-quien-fue-elegido.png') });

  // Quien contrató: ni el aviso ni el código (es de quien trabaja), pero sí el enlace al contrato
  const suPagina = cliente.page;
  await suPagina.goto(`/messages/${chat}`);
  await expect(suPagina.getByText('Hola, quedamos en contacto por acá.').first()).toBeVisible();
  await expect(suPagina.getByTestId('avisos-del-contrato-en-el-chat')).toHaveCount(0);
  await expect(suPagina.getByTestId('codigo-de-emparejamiento')).toHaveCount(0);
  await expect(suPagina.getByTestId('ver-contrato-del-chat')).toBeVisible();

  // Un contrato cancelado ya no avisa nada
  await consulta(`UPDATE contracts SET status = 'cancelled' WHERE id = $1`, [contrato]);
  await page.reload();
  await expect(page.getByText('Hola, quedamos en contacto por acá.').first()).toBeVisible();
  await expect(page.getByTestId('avisos-del-contrato-en-el-chat')).toHaveCount(0);

  // Una conversación que no existe o que no es de esta persona lo dice, en vez de quedar en blanco
  await page.goto('/messages/00000000-0000-4000-8000-000000000000');
  await expect(page.getByTestId('conversacion-no-disponible')).toBeVisible();
});
