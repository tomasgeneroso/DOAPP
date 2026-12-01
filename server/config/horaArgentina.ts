/**
 * TODO el servidor trabaja en la hora de Argentina, corra donde corra (pedido del dueño, 2026-12-01). Se importa PRIMERO en el arranque
 * (`server/index.ts`) y en la conexión a la base (`config/database.ts`, que cargan también los scripts).
 *
 * Con esto las cuentas con el reloj («hoy», «a las 0:00», el día de la semana), los textos con fecha y las tareas programadas («todos los días
 * a las 9») son de Argentina aunque la máquina esté en hora universal o en otro país. Lo que se guarda no cambia: es el instante exacto.
 */
process.env.TZ = 'America/Argentina/Buenos_Aires';

export {};
