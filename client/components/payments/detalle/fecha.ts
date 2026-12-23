/** «23/12/2026, 14:05»: la fecha y hora de las fichas de pago. */
export const fechaYHoraCorta = (iso: string | null | undefined): string =>
  iso ? new Date(iso).toLocaleString("es-AR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—";
