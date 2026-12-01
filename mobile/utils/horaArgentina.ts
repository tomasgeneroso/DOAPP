// Se importa primero en app/_layout.tsx: desde ahí, toda fecha que muestre la app sale en hora argentina, esté donde esté el teléfono.
import { mostrarSiempreEnHoraArgentina } from '../../shared/fechas/zonaArgentina';

mostrarSiempreEnHoraArgentina();
