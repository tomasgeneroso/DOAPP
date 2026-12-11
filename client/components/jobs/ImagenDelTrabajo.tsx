import { useState } from "react";
import { cn } from "@/lib/utils";
import { getImageUrl } from "@/utils/imageUrl";
import { ilustracionWebDelRubro, primeraFotoDelTrabajo } from "../../../shared/jobs/imagenDelTrabajo";

/**
 * La imagen de un trabajo en una tarjeta o encabezado: la primera foto que subió quien publicó o, si no subió ninguna, la ilustración de su
 * rubro (shared/jobs/imagenDelTrabajo.ts). Si la foto no carga (se borró del disco, falló la red), también cae a la ilustración: una
 * tarjeta con el ícono de imagen rota se ve peor que una sin foto.
 *
 * El alto lo fija quien la usa con `className` (h-36, aspect-video…): así no hay salto de layout mientras carga.
 */
type Props = {
  trabajo: { images?: unknown; category?: unknown; title?: string } | null | undefined;
  className?: string;
  /** Las primeras tarjetas de la pantalla cargan enseguida; el resto, al acercarse. */
  prioridad?: boolean;
};

export default function ImagenDelTrabajo({ trabajo, className, prioridad = false }: Props) {
  const foto = primeraFotoDelTrabajo(trabajo);
  const [fallo, setFallo] = useState(false);
  const usaFoto = !!foto && !fallo;
  const src = usaFoto ? getImageUrl(foto) : ilustracionWebDelRubro(trabajo?.category);

  return (
    <div className={cn("relative overflow-hidden bg-marca-noche", className)} data-imagen-del-trabajo={usaFoto ? "foto" : "ilustracion"}>
      <img
        src={src}
        // La ilustración es decorativa (el rubro ya está escrito en la tarjeta); la foto sí dice algo del trabajo.
        alt={usaFoto ? `Foto de «${trabajo?.title ?? "el trabajo"}»` : ""}
        aria-hidden={usaFoto ? undefined : true}
        loading={prioridad ? "eager" : "lazy"}
        decoding="async"
        width={640}
        height={360}
        onError={() => setFallo(true)}
        className="absolute inset-0 h-full w-full object-cover"
      />
    </div>
  );
}
