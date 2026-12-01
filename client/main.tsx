// PRIMERO: las fechas se muestran en hora argentina.
import './utils/horaArgentina';
import { instalarFotosRotas } from './utils/imagenesRotas';
import { limpiarTokenViejo } from './utils/sesion';
import { instalarRedDeErrores } from './utils/redDeErrores';
import { createRoot } from "react-dom/client";
import App from "./App";
import "./i18n";
import "./global.css";
import "./styles/datepicker.css";
import { puedeRecargarSola, recargarPorVersionNueva } from "./utils/versionNuevaDeLaWeb";
import { instalarVigiaDeFotos, reportarFalla } from './utils/reportarFalla';
import { alFallarElBuscador, configurarTercerBuscador } from '../shared/geo/direcciones';
// Note: quill (CreatePost) and leaflet (LocationPinMap) CSS are imported inside
// those lazy components so they stay out of the critical-path bundle.

// Auto-recover from stale lazy chunks after a deploy: when a hashed chunk no
// longer exists, the dynamic import throws and shows the error boundary. Reload
// once (guarded to avoid loops) to fetch the fresh index.html + chunk hashes.
// No se llama a `preventDefault`: Vite devolvería un módulo vacío y React.lazy fallaría con otro error. El ErrorBoundary
// reconoce este caso y muestra «Actualizando…» (o el botón «Actualizar» si la recarga ya se hizo hace poco).
window.addEventListener("vite:preloadError", () => {
  if (puedeRecargarSola()) void recargarPorVersionNueva();
});

// Ninguna falla pasa en silencio: se instala antes que nada para ver todas las llamadas.
instalarRedDeErrores();
limpiarTokenViejo(); // quedó un token real de antes del cambio: se reemplaza por el marcador (utils/sesion.ts)
instalarFotosRotas();
// Lo que falla en el navegador se le cuenta al servidor para que avise (solo el nombre de la parte).
instalarVigiaDeFotos();
alFallarElBuscador(() => reportarFalla('direcciones'));
// Si Photon está caído, las direcciones salen de LocationIQ a través del servidor de DOAPP (la clave no llega al navegador).
configurarTercerBuscador(`${import.meta.env.VITE_API_URL || '/api'}/geo/respaldo`);
createRoot(document.getElementById("root")!).render(<App />);
