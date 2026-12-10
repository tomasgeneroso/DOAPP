/**
 * Cómo se llega al cobro de quien trabajó (informe UX 2026-12-05, hallazgo 21; el dueño pidió el desglose el 2026-12-10).
 *
 * Un contrato de $15.000 mostraba en su ficha «precio $15.000» y, en el historial del trabajador, «Pagado por DOAPP a tu cuenta $10.377»: dos cifras sin ninguna explicación
 * entre ellas, y un pago parcial se leía como si fuera el total.
 *
 * La regla de la plata no cambia (`server/services/payoutAmount.ts`): quien trabaja cobra su parte del precio ENTERA; la comisión, el IVA y el costo del medio de pago los pagó
 * quien contrató al pagar, y lo único que baja el cobro es lo que se le devolvió a quien contrató por un reclamo parcial. Este módulo solo ARMA lo que se dice: lo calcula el
 * servidor y la web y la app lo muestran con las mismas frases. Nada de acá mueve plata.
 *
 * Tres cifras que no se mezclan nunca:
 *  - `parte`: lo que le toca de la plata del trabajo;
 *  - `correspondeCobrar`: la parte menos lo devuelto a quien contrató;
 *  - `registrado`: lo que figura en el historial (pendiente, pagado a su cuenta o acreditado a su saldo). Si es distinto de lo que corresponde, se dice cuánto falta o
 *    cuánto sobra y que no es el total: soporte lo revisa.
 */

export type SituacionDelRegistro = 'sin_registro' | 'pendiente' | 'pagado_a_tu_cuenta' | 'en_tu_saldo';

export interface DatosDelDesglose {
  /** Su parte de la plata del trabajo (el precio del contrato o lo que le asignaron en un equipo). */
  parte: number;
  /** Lo devuelto a quien contrató por un reclamo parcial: sale de la parte de quien trabaja. */
  devueltoAQuienContrato: number;
  /** Lo que cobra de verdad según la regla (parte − devuelto). */
  correspondeCobrar: number;
  /** El monto del movimiento del historial; `null` si todavía no hay ninguno. */
  registrado: number | null;
  situacion: SituacionDelRegistro;
}

export interface RenglonDelDesglose {
  clave: 'parte' | 'devuelto' | 'corresponde' | 'registrado';
  rotulo: string;
  /** Con signo: lo devuelto va en negativo. */
  monto: number;
}

export interface DesgloseDelCobro {
  renglones: RenglonDelDesglose[];
  /** Lo que NO se le descuenta (siempre el mismo texto). */
  sinDescuentos: string;
  /** Lo registrado menos lo que corresponde (0 si no hay diferencia o todavía no hay registro). */
  diferencia: number;
  /** Aviso cuando lo registrado no coincide con lo que corresponde; `null` si coincide. */
  aviso: string | null;
}

/** Hasta qué diferencia se considera redondeo y no una diferencia. */
const TOLERANCIA = 0.01;

const r2 = (n: number) => Math.round(n * 100) / 100;

/** «$10.377,50» (sin decimales cuando son cero). */
export function pesosDelDesglose(n: number): string {
  const entero = Number.isInteger(r2(n));
  return `$${r2(n).toLocaleString('es-AR', { minimumFractionDigits: entero ? 0 : 2, maximumFractionDigits: 2 })}`;
}

export const TEXTO_SIN_DESCUENTOS =
  'No se te descuenta comisión, IVA ni costo del medio de pago: los pagó quien contrató. Lo único que baja tu cobro es lo que se le devolvió por un reclamo.';

const ROTULO_DEL_REGISTRO: Record<Exclude<SituacionDelRegistro, 'sin_registro'>, string> = {
  pendiente: 'Anotado, pendiente de pago',
  pagado_a_tu_cuenta: 'Pagado por DOAPP a tu cuenta',
  en_tu_saldo: 'Acreditado en tu saldo',
};

export function armarDesgloseDelCobro(d: DatosDelDesglose): DesgloseDelCobro {
  const parte = r2(d.parte);
  const devuelto = r2(d.devueltoAQuienContrato);
  const corresponde = r2(d.correspondeCobrar);
  const renglones: RenglonDelDesglose[] = [{ clave: 'parte', rotulo: 'Tu parte del trabajo', monto: parte }];
  if (devuelto > 0) renglones.push({ clave: 'devuelto', rotulo: 'Devuelto a quien contrató por un reclamo', monto: -devuelto });
  renglones.push({ clave: 'corresponde', rotulo: 'Te corresponde cobrar', monto: corresponde });

  let diferencia = 0;
  let aviso: string | null = null;
  if (d.registrado !== null && d.situacion !== 'sin_registro') {
    const registrado = r2(d.registrado);
    renglones.push({ clave: 'registrado', rotulo: ROTULO_DEL_REGISTRO[d.situacion], monto: registrado });
    diferencia = r2(registrado - corresponde);
    if (Math.abs(diferencia) > TOLERANCIA) {
      aviso =
        diferencia < 0
          ? `Lo registrado (${pesosDelDesglose(registrado)}) es menos de lo que te corresponde (${pesosDelDesglose(corresponde)}): faltan ${pesosDelDesglose(-diferencia)}. Es un pago parcial, no el total. Escribile a soporte desde este contrato para que lo revisen.`
          : `Lo registrado (${pesosDelDesglose(registrado)}) es más de lo que te corresponde (${pesosDelDesglose(corresponde)}), por ${pesosDelDesglose(diferencia)}. Escribile a soporte desde este contrato para que lo revisen.`;
    }
  }
  return { renglones, sinDescuentos: TEXTO_SIN_DESCUENTOS, diferencia, aviso };
}
