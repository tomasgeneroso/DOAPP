// PRIMERO: las fechas se muestran en hora argentina.
import '../utils/horaArgentina';
import { alRecibirTerminosNuevos, RUTA_DE_ACEPTACION, pantallaLibreSinTerminos } from '../services/terminosNuevos';
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { Stack, usePathname, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { AuthProvider, useAuth } from '../context/AuthContext';
import { ThemeProvider, useTheme } from '../context/ThemeContext';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { PostWorkRatingGate } from '../components/PostWorkRatingModal';
import { useSocket } from '../hooks/useSocket';
import socketService from '../services/socket';
import { useLatidoDeUso } from '../hooks/useLatidoDeUso';
import AvisoDePoliticas from '../components/AvisoDePoliticas';
import { reportarFalla } from '../services/reportarFalla';
import { instalarRedDeErrores } from '../services/redDeErrores';
import AvisoDeError from '../components/AvisoDeError';
import { alFallarElBuscador, configurarTercerBuscador } from '../../shared/geo/direcciones';
import { API_URL } from '../services/api';

alFallarElBuscador(() => reportarFalla('direcciones'));
// Si Photon está caído, las direcciones salen de LocationIQ a través del servidor de DOAPP (la clave no llega al teléfono).
configurarTercerBuscador(`${API_URL}/geo/respaldo`);
// Ninguna falla pasa en silencio: lo que una pantalla no muestre, lo muestra el cartel de abajo.
instalarRedDeErrores();

function AppContent() {
  const { isDarkMode } = useTheme();
  const { isAuthenticated, user } = useAuth();
  const pathname = usePathname();
  const router = useRouter();

  // El tiempo real se abre una vez para toda la sesión (antes sólo lo abrían las pantallas de administración: una persona común no recibía nada en vivo).
  useSocket();
  // Registro de uso propio (índices del panel): el equipo no cuenta.
  useLatidoDeUso(isAuthenticated && !user?.adminRole);

  // Spec 009, T28b: con los Términos nuevos sin aceptar, se aceptan antes de seguir. Lo dice /auth/me, o un 428 de cualquier pedido.
  useEffect(() => {
    const irAAceptar = () => {
      if (pantallaLibreSinTerminos(pathname)) return;
      router.replace(RUTA_DE_ACEPTACION as any);
    };
    if (isAuthenticated && (user as any)?.debeAceptarTerminos) irAAceptar();
    return alRecibirTerminosNuevos(irAAceptar);
  }, [isAuthenticated, (user as any)?.debeAceptarTerminos, pathname]); // eslint-disable-line react-hooks/exhaustive-deps

  // Registro en pasos: mientras falte verificar la identidad y completar los datos, la persona sigue ese recorrido (en vez de entrar a la
  // app a medio registrar). Se dejan abiertas las pantallas del propio recorrido, los textos legales y la ayuda.
  useEffect(() => {
    if (!isAuthenticated || !user?.registrationPending || (user as any)?.debeAceptarTerminos) return;
    const libres = ['/completar-registro', '/auth-callback', '/vinculo-callback', '/legal', '/help', '/contact', '/data-deletion', '/banned', '/login', '/register'];
    if (libres.some((r) => pathname === r || pathname.startsWith(`${r}/`))) return;
    router.replace('/(auth)/completar-registro' as any);
  }, [isAuthenticated, user?.registrationPending, pathname]); // eslint-disable-line react-hooks/exhaustive-deps

  // La puntuacion post-trabajo es obligatoria: el portero consulta al
  // navegar y al volver a primer plano, y muestra la primera pendiente.
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') {
        setTick((t) => t + 1);
        // Al volver a la app, si el tiempo real se cayó mientras estaba en segundo plano, se reconecta.
        if (isAuthenticated && !socketService.isConnected()) socketService.reconnect();
      }
    });
    return () => sub.remove();
  }, [isAuthenticated]);

  return (
    <>
      <StatusBar style={isDarkMode ? 'light' : 'dark'} />
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="(auth)" options={{ headerShown: false }} />
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      </Stack>
      <PostWorkRatingGate isAuthenticated={isAuthenticated} refreshKey={`${pathname}:${tick}`} />
      <AvisoDePoliticas conSesion={isAuthenticated && !user?.registrationPending && !(user as any)?.debeAceptarTerminos} />
      <AvisoDeError />
    </>
  );
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <AuthProvider>
          <AppContent />
        </AuthProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
