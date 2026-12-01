/**
 * Las pruebas corren con la misma zona horaria que la app (pedido del dueño, 2026-12-01), en la máquina que sea: sin esto daban un resultado en
 * Europa y otro en la integración continua (hora universal). Que la app NO dependa de la zona de la máquina lo prueba `horaArgentina.test.ts`,
 * en procesos aparte.
 */
module.exports = async () => {
  process.env.TZ = 'America/Argentina/Buenos_Aires';
};
