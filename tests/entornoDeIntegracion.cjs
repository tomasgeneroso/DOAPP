/**
 * Entorno de jest del proyecto «integration»: el de node, más el cierre de la conexión a la base al terminar cada archivo.
 *
 * Por qué acá y no en un `afterAll` de tests/setup.integration.ts: jest corre los `afterAll` del mismo nivel en orden de definición, y
 * el de la configuración se define antes que el de cada archivo. Cerrar ahí rompía la limpieza de los archivos que usan la base en su
 * `afterAll` («ConnectionManager.getConnection was called after the connection manager was closed»). El desmontaje del entorno corre
 * después de todos los `afterAll`.
 *
 * Sin cerrar, las pruebas pasaban y el proceso quedaba esperando que se vencieran las conexiones inactivas (10 s): `--forceExit` lo
 * tapaba. Lo que abre conexiones (la configuración, `tests/helpers/ddl.ts`) agrega cómo cerrarlas a `globalThis.__alTerminar`; se cierran
 * en orden inverso, todas, aunque una falle.
 */
const { TestEnvironment } = require('jest-environment-node');

class EntornoDeIntegracion extends TestEnvironment {
  async teardown() {
    const pendientes = Array.isArray(this.global.__alTerminar) ? [...this.global.__alTerminar].reverse() : [];
    const errores = [];
    for (const cerrar of pendientes) {
      try {
        await cerrar();
      } catch (e) {
        errores.push(e);
      }
    }
    await super.teardown();
    if (errores.length) throw errores[0];
  }
}

module.exports = EntornoDeIntegracion;
