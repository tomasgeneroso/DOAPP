/**
 * Lo corre `tests/horaArgentina.test.ts` en un proceso aparte, con la máquina puesta en OTRA zona horaria (variable TZ): lo que imprime tiene que
 * ser igual en cualquiera. Con `servidor` primero se carga lo que carga el servidor al arrancar.
 */
const modo = process.argv[2];
const antes = new Date(2026, 10, 30).toISOString();
if (modo === 'servidor') await import('../../server/config/horaArgentina.js');
const z = await import('../../shared/fechas/zonaArgentina.js');
const local = await import('../../shared/fechas/horaLocal.js');

const instante = new Date('2026-11-30T01:30:00Z'); // 29/11 a las 22:30 en Argentina
const sinParche = instante.toLocaleString('es-AR', { hour12: false });
z.mostrarSiempreEnHoraArgentina();

process.stdout.write(
  JSON.stringify({
    zonaAntes: antes,
    dia: z.diaArgentino(instante),
    hora: z.horaArgentina(instante),
    inicioDelDia: z.inicioDelDiaArgentino(instante).toISOString(),
    filtroDesde: z.fechaDeEntrada('2026-11-30')!.toISOString(),
    filtroHasta: z.fechaDeEntrada('2026-11-30', 'final')!.toISOString(),
    conHoraSinZona: z.fechaDeEntrada('2026-11-30T14:00')!.toISOString(),
    reloj: [z.relojArgentino(instante).getDate(), z.relojArgentino(instante).getHours(), z.relojArgentino(instante).getMinutes()],
    vuelta: z.instanteDelReloj(z.relojArgentino(instante)).toISOString(),
    elegidoEnElCalendario: z.instanteDelReloj(new Date(2026, 10, 30, 9, 15)).toISOString(),
    formulario: local.fechaYHoraLocal(instante),
    loEscrito: local.instanteDeLoEscrito('2026-11-30T14:00'),
    mostrado: instante.toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }),
    soloDia: instante.toLocaleDateString('es-AR'),
    otraZonaPedida: instante.toLocaleDateString('es-AR', { timeZone: 'UTC' }),
    diaSinHora: z.diaParaMostrar('2026-11-30').toLocaleDateString('es-AR'),
    delReloj: new Date(2026, 10, 30).toISOString(),
    sinParche,
  }),
);
