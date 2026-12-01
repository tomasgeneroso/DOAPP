import { test, expect } from '../ayudas/base';
import { consulta } from '../ayudas/base-de-datos';
import { publicarYLlegarAlPago } from '../ayudas/flujos';
import { trabajoDePrueba } from '../ayudas/trabajos';
import { Persona } from '../ayudas/personas';

/**
 * DOAPP funciona en hora argentina esté donde esté el aparato (pedido del dueño, 2026-12-01: programa desde Europa). El resto de los recorridos
 * usa un navegador en Argentina, que no puede ver este error: este va con el navegador en BERLÍN. Se eligen las 22:00, que en Berlín ya son las
 * 02:00 del día siguiente: un error de zona cambia la hora y también el día.
 */
test.use({ timezoneId: 'Europe/Berlin' });

const AR = 'America/Argentina/Buenos_Aires';
const diaAr = (dias: number) => new Date(Date.now() + dias * 86_400_000).toLocaleDateString('en-CA', { timeZone: AR });

test('publicar desde Europa: lo que se elige es hora argentina, y así se guarda y se muestra', async ({ page }, info) => {
  const cliente = Persona.nueva(page, 'publica');
  await cliente.darseDeAlta();
  // La prueba vale solo si el navegador de verdad está en otra zona.
  expect(await page.evaluate(() => new Date('2027-01-15T12:00:00Z').getHours())).toBe(13);

  const datos = trabajoDePrueba({ diasHastaElInicio: 7, horas: ['22:00', '23:00'] });
  const { jobId } = await publicarYLlegarAlPago(page, datos);

  const [fila] = await consulta<{ inicio: string; fin: string }>(
    `SELECT to_char(start_date AT TIME ZONE '${AR}', 'YYYY-MM-DD HH24:MI') AS inicio, to_char(end_date AT TIME ZONE '${AR}', 'YYYY-MM-DD HH24:MI') AS fin FROM jobs WHERE id = $1`,
    [jobId],
  );
  expect(fila).toEqual({ inicio: `${diaAr(7)} 22:00`, fin: `${diaAr(8)} 23:00` });

  // La página del trabajo muestra esa hora (en Berlín sería 02:00) y ese día.
  await page.goto(`/jobs/${jobId}`);
  const [anio, mes, dia] = diaAr(7).split('-').map(Number);
  await expect(page.getByText(/^10:00\s*p\.\s*m\.$/)).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText(/^11:00\s*p\.\s*m\.$/)).toBeVisible();
  await expect(page.getByText(`${dia}/${mes}/${anio}`, { exact: true })).toBeVisible();
  // «Miembro desde» lleva el mes y el año de la cuenta, en hora argentina (salía sin fecha).
  const desdeCuando = new Date().toLocaleDateString('es-AR', { month: 'long', year: 'numeric', timeZone: AR });
  await expect(page.getByText(`Miembro desde ${desdeCuando}`)).toBeVisible();
  await expect(page.getByText(/^0?2:00(\s*a\.\s*m\.)?$/)).toHaveCount(0);
  await page.waitForTimeout(700);
  await page.screenshot({ path: info.outputPath('1-trabajo-desde-berlin.png'), fullPage: true });

  // Al editar, el calendario trae el mismo día y la misma hora.
  await page.goto(`/jobs/${jobId}/edit`);
  const campo = page.locator('input[aria-haspopup="dialog"]').first();
  await expect(campo).toHaveValue(/22:00.*23:00/, { timeout: 20_000 });
  await expect(campo).toHaveValue(new RegExp(`^${String(dia).padStart(2, '0')}\\b.*${anio}`));
  await campo.click();
  await expect(page.getByLabel('Hora de inicio')).toHaveValue('22:00');
  await expect(page.locator('.react-datepicker__day--range-start').first()).toHaveText(String(dia));
  await page.waitForTimeout(700);
  await page.screenshot({ path: info.outputPath('2-editar-desde-berlin.png'), fullPage: false });

  // «Hoy» en el calendario es el de Argentina. Se fija el reloj del navegador a las 21:30 argentinas, cuando en Berlín ya es el día siguiente.
  await page.clock.setFixedTime(new Date(`${diaAr(1)}T00:30:00Z`));
  await page.goto('/contracts/create');
  await page.getByPlaceholder('Elegí cuándo empieza y cuándo termina').click();
  const hoy = new Date(`${diaAr(0)}T12:00:00-03:00`);
  await expect(page.getByRole('dialog', { name: 'Elegir fechas' })).toContainText(new RegExp(hoy.toLocaleDateString('es-AR', { month: 'long', timeZone: AR }), 'i'));
  await expect(page.locator('.es-hoy-en-argentina:not(.react-datepicker__day--outside-month)')).toHaveText(String(Number(diaAr(0).slice(8))));
  await page.waitForTimeout(700);
  await page.screenshot({ path: info.outputPath('3-hoy-es-el-de-argentina.png'), fullPage: false });
});
