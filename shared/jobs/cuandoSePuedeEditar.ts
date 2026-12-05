import { reglasDelPresupuestoAntesDePagar, type ReglaDelPresupuesto } from './cambioDePresupuesto.js';

/**
 * «Cuándo podés editar el contrato» (pedido del dueño, 2026-12-05: «cambiar eso a "Cuándo podés editar el contrato" y explicar cuándo se puede editar tanto el presupuesto como
 * lo demás. Explicarlo más simple»). Es el cuadro del resumen previo al pago, en la web y en la app.
 *
 * No inventa reglas: cada línea es lo que hace cumplir el servidor.
 *  - detalles (descripción, fotos, lugar…): `shared/jobs/cambiosDelTrabajo.ts` — sin nadie elegido es directo; con alguien elegido se PIDE y aceptan todas las personas elegidas.
 *  - fechas: el pedido de cambio del contrato (acepta la otra parte).
 *  - tareas: `shared/jobs/listaDeTareas.ts` y `cambiosDeTareas.ts` — la lista queda fija al contratar.
 *  - precio: `reglasDelPresupuestoAntesDePagar` (la regla del presupuesto, sin tocarla).
 * «Elegir a alguien» es contratar: desde ahí, cada cambio se le pide a quien trabaja.
 */
export const TITULO_CUANDO_SE_PUEDE_EDITAR = 'Cuándo podés editar el contrato';

export interface GrupoDeReglasDeEdicion {
  clave: 'detalles' | 'fechas' | 'tareas' | 'precio';
  titulo: string;
  reglas: ReglaDelPresupuesto[];
}

export function cuandoSePuedeEditar(
  d: { startDate?: Date | string | null } = {},
  ahora: Date = new Date(),
): { resumen: string; atencion: string | null; grupos: GrupoDeReglasDeEdicion[] } {
  const presupuesto = reglasDelPresupuestoAntesDePagar(d, ahora);
  return {
    resumen: 'Mientras no hayas elegido a nadie, cambiás todo cuando quieras. Cuando ya elegiste a alguien, cada cambio se le pide y tiene que aceptar.',
    atencion: presupuesto.atencion,
    grupos: [
      {
        clave: 'detalles',
        titulo: 'Descripción, fotos, lugar y otros datos',
        reglas: [
          { cuando: 'Todavía no elegiste a nadie', que: 'Los cambiás cuando quieras, editando la publicación.' },
          { cuando: 'Ya elegiste a alguien', que: 'Lo pedís y tienen que aceptar todas las personas elegidas. Hasta que acepten, queda como estaba.' },
          { cuando: 'Trabajo terminado', que: 'Ya no se cambia.' },
        ],
      },
      {
        clave: 'fechas',
        titulo: 'Fechas y horarios',
        reglas: [
          { cuando: 'Todavía no elegiste a nadie', que: 'Los cambiás editando la publicación.' },
          { cuando: 'Ya elegiste a alguien', que: 'Pedís el cambio desde el contrato y la otra persona tiene que aceptar.' },
        ],
      },
      {
        clave: 'tareas',
        titulo: 'Lista de tareas',
        reglas: [
          { cuando: 'Antes de contratar', que: 'Sumás, cambiás y quitás las tareas que quieras.' },
          { cuando: 'Después de contratar', que: 'La lista queda fija: no se pueden agregar tareas nuevas ni requisitos para dar el trabajo por terminado. Cambiar o quitar una tarea se pide y la otra persona tiene que aceptar.' },
        ],
      },
      { clave: 'precio', titulo: 'El precio (presupuesto)', reglas: presupuesto.reglas },
    ],
  };
}
