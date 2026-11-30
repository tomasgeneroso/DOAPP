import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import fs from "fs";
import { viteStaticCopy } from 'vite-plugin-static-copy';

// https://vitejs.dev/config/
export default defineConfig(({ command, mode }) => ({
  // SOLO `VITE_`: todo lo que entra por un prefijo puede terminar en los archivos públicos de la web. Antes también estaban `FACEBOOK_` y `GOOGLE_`,
  // que incluyen claves secretas del `.env` (FACEBOOK_APP_SECRET, GOOGLE_CLOUD_AUTH_PASS). Lo vigila `tests/urlDeLaApiDelBuild.test.ts`.
  envPrefix: ['VITE_'],
  // En el build, la web llama SIEMPRE a su propio sitio (`/api`, que nginx reenvía al backend), nunca a la dirección que traiga `VITE_API_URL`.
  // Informe del dueño (2026-11-13): el servidor vuelve a compilar la web con SU `.env`, y el de staging se armó copiando el de producción, con
  // `VITE_API_URL=https://doapparg.com/api`: la web de STAGING llamaba a la API de PRODUCCIÓN y el navegador la bloqueaba por CORS («Failed to fetch»)
  // al confirmar un pago, abrir un expediente o aceptar/rechazar un pago. Es un monolito (la web y la API salen del mismo dominio), así que la dirección
  // relativa es la correcta en producción, en staging y en cualquier dominio nuevo. En desarrollo (`vite`) no se toca: manda el proxy.
  define: {
    // El identificador de la aplicación de Facebook es público y es lo único sin `VITE_` que la web necesita: se pasa por su nombre entero.
    'import.meta.env.FACEBOOK_APP_ID': JSON.stringify(loadEnv(mode, process.cwd(), 'FACEBOOK_APP_ID').FACEBOOK_APP_ID ?? ''),
    ...(command === 'build' ? { 'import.meta.env.VITE_API_URL': JSON.stringify('/api') } : {}),
  },
  server: {
    host: "::",
    port: 5173,
    https: fs.existsSync('./ssl/key.pem') && fs.existsSync('./ssl/cert.pem')
      ? {
          key: fs.readFileSync('./ssl/key.pem'),
          cert: fs.readFileSync('./ssl/cert.pem'),
        }
      : undefined,
    proxy: {
      // Proxy para las rutas de la API
      '/api': {
        target: 'http://localhost:3001',
        changeOrigin: true,
        secure: false,
        ws: true,
      },
      // Proxy para los archivos legales estáticos (PDF/TXT de public/legal).
      // Sólo los archivos: /legal/<slug> son rutas de la SPA
      // (/legal/terminos-y-condiciones, /legal/privacidad, …) y esta regla las
      // tapaba, así que en dev refrescar o abrir un link directo a cualquier
      // página legal devolvía el 404 de Express. Se distingue por extensión:
      // con extensión va al backend, sin extensión lo resuelve el router.
      '/legal': {
        target: 'http://localhost:3001',
        changeOrigin: true,
        secure: false,
        bypass: (req) => (/\.[a-z0-9]+$/i.test(req.url || '') ? undefined : '/index.html'),
      },
      // Proxy para Socket.io
      '/socket.io': {
        target: 'http://localhost:3001',
        changeOrigin: true,
        secure: false,
        ws: true,
      },
      // Proxy para archivos de uploads (avatars, portfolio, etc.)
      '/uploads': {
        target: 'http://localhost:3001',
        changeOrigin: true,
        secure: false,
      },
    },
  },
  // En producción no quedan console.log/info/debug: mostraban en la consola del navegador datos de la sesión (ids de usuario, estructura de
  // trabajos, tokens de notificaciones). console.error y console.warn se conservan: sirven para diagnosticar.
  esbuild: {
    pure: ["console.log", "console.info", "console.debug", "console.trace"],
    drop: ["debugger"],
  },
  build: {
    outDir: "dist/spa",
    chunkSizeWarningLimit: 800,
    rollupOptions: {
      output: {
        // Split heavy third-party libs into their own long-cached vendor chunks.
        // NOTE: recharts is intentionally NOT listed here. Forcing it into a
        // named manual chunk made Vite modulepreload it from the entry (the
        // landing page pulled ~96 KB of charts it never uses). Left un-chunked,
        // Rollup keeps it in an async chunk loaded only by the admin/finance
        // routes that import it.
        manualChunks: {
          "vendor-react": ["react", "react-dom", "react-router-dom"],
          "vendor-maps": ["leaflet"],
          "vendor-editor": ["react-quill"],
        },
      },
    },
  },
  plugins: [
    react(),
    viteStaticCopy({
      targets: [
        {
          src: 'public/firebase-messaging-sw.js',
          dest: ''
        }
      ]
    })
  ],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./client"),
    },
  },
}));
