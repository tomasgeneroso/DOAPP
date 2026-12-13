import { useCallback, useRef, useState } from "react";
import { detallesDeUbicacion } from "../../shared/geo/lugares";
import {
  cambiosPorElBarrio,
  codigoPostalMasCompleto,
  codigosPostalesEquivalentes,
  nombreDeZona,
  ubicarBarrio,
  ubicarCodigoPostal,
  type ContextoDeZona,
} from "../../shared/geo/coherenciaDeDireccion";
import { codigoPostalDeLaProvincia, provinciaDelCodigoPostal } from "../../shared/geo/provinciaDelCodigoPostal";

/**
 * Deja la dirección CONGRUENTE cuando la persona cambia el barrio o el código postal a mano (pedido del dueño, 2026-11-13): se ubica lo escrito y cambian con
 * ello el punto del mapa, la ciudad y el código postal (o el barrio); si la calle de antes ya no corresponde, se borra y se avisa.
 * Lo usan el formulario de crear y el de editar un trabajo.
 */
interface Params {
  zona: ContextoDeZona;
  hayCalle: boolean;
  /** El código postal escrito ahora: si el barrio lo cambia o lo borra, se avisa (H-04 del informe del 12/12). */
  codigoPostalActual?: string;
  setLocation: (v: string) => void;
  setNeighborhood: (v: string) => void;
  setPostalCode: (v: string) => void;
  setAddressStreet: (v: string) => void;
  setAddressNumber: (v: string) => void;
  setLatitude: (v: number) => void;
  setLongitude: (v: number) => void;
  setContextoGeo: (v: ContextoDeZona) => void;
}

export interface AvisoDeDireccion {
  tipo: "info" | "problema";
  texto: string;
}

export function useCoherenciaDeDireccion(p: Params) {
  const [aviso, setAviso] = useState<AvisoDeDireccion | null>(null);
  const [ubicando, setUbicando] = useState(false);
  const turno = useRef(0);

  const completarDesdeBarrio = useCallback(
    async (barrio: string, codigoDeLaLista?: string) => {
      const b = barrio.trim();
      if (b.length < 3) return;
      const mio = ++turno.current;
      setUbicando(true);
      setAviso(null);
      try {
        const z = await ubicarBarrio(b, p.zona);
        if (mio !== turno.current) return; // llegó tarde: la persona ya cambió otra cosa
        if (!z) {
          if (codigoDeLaLista) p.setPostalCode(codigoDeLaLista);
          setAviso({ tipo: "problema", texto: `No pudimos ubicar «${b}» en el mapa. Revisá el nombre del barrio o marcá el punto a mano en el mapa.` });
          return;
        }
        const c = cambiosPorElBarrio(z, p.zona, p.hayCalle, codigoDeLaLista);
        p.setLatitude(c.lat);
        p.setLongitude(c.lon);
        p.setContextoGeo(c.zona);
        if (c.ubicacion) p.setLocation(c.ubicacion);
        p.setPostalCode(c.codigoPostal);
        // H-04: el código que había escrito la persona no cambia (ni se borra) en silencio.
        const antes = (p.codigoPostalActual || "").trim().toUpperCase();
        const ahora = (c.codigoPostal || "").trim().toUpperCase();
        const delCodigo = antes && antes !== ahora
          ? ahora
            ? ` El código postal pasó de ${antes} a ${ahora}, el del barrio.`
            : ` Borramos el código postal ${antes}: no corresponde a ese barrio. Cargalo de nuevo.`
          : "";
        if (c.borrarCalle) {
          p.setAddressStreet("");
          p.setAddressNumber("");
          setAviso({ tipo: "info", texto: "Cambiaste el barrio: borramos la calle y el número para que la dirección coincida. Elegí la calle de nuevo." + delCodigo });
        } else if (delCodigo) {
          setAviso({ tipo: "info", texto: `Cambiaste el barrio.${delCodigo}` });
        }
      } finally {
        if (mio === turno.current) setUbicando(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [p.zona.ciudad, p.zona.provincia, p.hayCalle, p.codigoPostalActual],
  );

  const completarDesdeCodigoPostal = useCallback(
    async (codigo: string) => {
      const mio = ++turno.current;
      // QA-006-06: un código de otra provincia (la letra del CPA) no cambia la provincia elegida: se avisa y no se toca nada.
      if (p.zona.provincia && !codigoPostalDeLaProvincia(codigo, p.zona.provincia)) {
        setUbicando(false);
        setAviso({ tipo: "problema", texto: `El código postal ${codigo.toUpperCase()} es de ${provinciaDelCodigoPostal(codigo)}, no de ${p.zona.provincia}. Revisalo o cambiá primero la ubicación.` });
        return;
      }
      setUbicando(true);
      setAviso(null);
      try {
        const z = await ubicarCodigoPostal(codigo, p.zona);
        if (mio !== turno.current) return;
        if (!z) {
          setAviso({ tipo: "problema", texto: `No encontramos el código postal ${codigo.toUpperCase()} en ${nombreDeZona(p.zona.ciudad, p.zona.provincia) || "esa zona"}. Revisalo o elegí el barrio.` });
          return;
        }
        p.setLatitude(z.lat);
        p.setLongitude(z.lon);
        p.setContextoGeo({ ciudad: z.ciudad || p.zona.ciudad, provincia: z.provincia || p.zona.provincia });
        const nueva = nombreDeZona(z.ciudad, z.provincia);
        if (nueva && !(p.zona.ciudad && z.ciudad.toLowerCase() === p.zona.ciudad.toLowerCase())) p.setLocation(nueva);
        // El barrio es el del punto del código postal; si no se sabe cuál es, se vacía antes que dejar uno que no corresponde.
        p.setNeighborhood(z.barrio);
        if (p.hayCalle) {
          p.setAddressStreet("");
          p.setAddressNumber("");
          setAviso({ tipo: "info", texto: "Cambiaste el código postal: actualizamos el barrio y el mapa, y borramos la calle y el número para que la dirección coincida." });
        }
      } finally {
        if (mio === turno.current) setUbicando(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [p.zona.ciudad, p.zona.provincia, p.hayCalle],
  );

  /**
   * El mapa ubicó la dirección escrita (calle y número) y puso el pin: el barrio y el código postal acompañan a ese punto (antes quedaban los de antes y el mapa decía otra cosa).
   * Si el punto cae en OTRA ciudad que la elegida, no se toca nada y se avisa: casi siempre es una calle con el mismo nombre en otra localidad.
   */
  const alUbicarPorElTexto = useCallback(
    async (lat: number, lon: number) => {
      const mio = ++turno.current;
      const d = await detallesDeUbicacion(lat, lon);
      if (!d || mio !== turno.current) return; // una respuesta vieja no pisa lo que la persona cambió después (QA-006-06)
      const mismaCiudad = !p.zona.ciudad || !d.ciudad || d.ciudad.trim().toLowerCase() === p.zona.ciudad.trim().toLowerCase();
      if (!mismaCiudad) {
        setAviso({ tipo: "problema", texto: `Esa calle y ese número cayeron en ${d.ciudad}${d.provincia ? `, ${d.provincia}` : ""} y no en ${p.zona.ciudad}. Revisá el nombre de la calle o marcá el punto a mano en el mapa.` });
        return;
      }
      setAviso(null);
      if (d.barrio) p.setNeighborhood(d.barrio);
      if (d.codigoPostal) {
        p.setPostalCode(codigoPostalMasCompleto(p.codigoPostalActual || "", d.codigoPostal));
        // H-05 (informe del 12/12): el código que había escrito la persona no se reemplaza en silencio.
        const antes = (p.codigoPostalActual || "").trim().toUpperCase();
        const ahora = d.codigoPostal.trim().toUpperCase();
        if (antes && !codigosPostalesEquivalentes(antes, ahora)) setAviso({ tipo: "info", texto: `Ubicamos la dirección en el mapa: el código postal pasó de ${antes} a ${ahora}, el de esa calle y número. Si no es correcto, revisá la calle.` });
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [p.zona.ciudad, p.codigoPostalActual],
  );

  return {
    aviso,
    ubicando,
    completarDesdeBarrio,
    completarDesdeCodigoPostal,
    alUbicarPorElTexto,
    limpiarAviso: () => setAviso(null),
    alCambiarCodigoPostal: (v: string) => { ++turno.current; setUbicando(false); setAviso(null); p.setPostalCode(v); },
    /** Un aviso desde la pantalla (QA-006-06: la calle elegida es de otra zona). */
    avisarProblema: (texto: string) => setAviso({ tipo: "problema", texto }),
  };
}
