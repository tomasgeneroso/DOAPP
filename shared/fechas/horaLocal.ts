/**
 * Las horas que una persona ve y escribe en un formulario son las de ARGENTINA, esté donde esté (pedido del dueño, 2026-12-01); las que se
 * guardan y viajan son un instante exacto (con zona). Los formularios cargaban la hora universal como si fuera la local (3 horas corridas) y la
 * mandaban sin zona (2026-11-28); después usaban la del aparato.
 */
import { diaArgentino, horaArgentina, fechaDeEntrada } from './zonaArgentina.js';

/** `{ fecha: 'AAAA-MM-DD', hora: 'HH:mm' }` de un instante, en hora argentina. Vacíos si no hay fecha. */
export function fechaYHoraLocal(instante: string | Date | null | undefined): { fecha: string; hora: string } {
  const d = instante ? new Date(instante) : null;
  if (!d || Number.isNaN(d.getTime())) return { fecha: '', hora: '' };
  return { fecha: diaArgentino(d), hora: horaArgentina(d) };
}

/** El valor de un campo `datetime-local`. */
export function valorDelCampoLocal(instante: string | Date | null | undefined): string {
  const { fecha, hora } = fechaYHoraLocal(instante);
  return fecha ? `${fecha}T${hora}` : '';
}

/** Lo escrito en un formulario (`AAAA-MM-DDTHH:mm`, hora argentina) como instante exacto para mandar. Vacío si no se entiende. */
export function instanteDeLoEscrito(escrito: string): string {
  return fechaDeEntrada(escrito)?.toISOString() ?? '';
}
