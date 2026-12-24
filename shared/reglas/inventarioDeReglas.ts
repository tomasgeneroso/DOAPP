/**
 * Inventario de reglas de negocio (pedido del dueño, 2026-12-04: «añadir lo del inventario de reglas de negocio»; reemplaza al paso de «buscar gemelos»).
 *
 * Qué es: UNA lista con las reglas que el dueño decidió y que no se pueden romper sin que se note. Cada renglón dice
 *   1. la regla, en una frase simple;
 *   2. quién la decidió y cuándo;
 *   3. DÓNDE está escrita (un solo lugar: el que manda);
 *   4. por qué PUERTAS se hace cumplir (rutas, servicios, tareas automáticas: todo lo que escribe ese dato);
 *   5. qué PANTALLAS (web y app) la muestran, para que no digan otra cosa;
 *   6. qué PRUEBAS la vigilan.
 *
 * Para qué sirve: antes de cambiar o agregar algo, se busca la regla acá y se ven TODAS las puertas y pantallas que la tocan. Así un cambio no se
 * hace en tres lugares y se olvida el cuarto (los errores del 2026-11-27 y del 2026-11-30 fueron justo eso: una pieza andaba sola y nadie recorrió
 * las demás).
 *
 * Cómo se mantiene viva: `tests/inventarioDeReglas.test.ts` abre cada archivo nombrado y comprueba que la marca siga ahí. Si alguien renombra una
 * función, borra una puerta o mueve una pantalla, la prueba falla y obliga a actualizar esta lista. Una regla nueva del dueño entra acá en el mismo
 * cambio que la escribe en CLAUDE.md. Lo que todavía NO se cumple en todas las puertas se anota en `pendiente` (no se esconde).
 *
 * Aparte, `puertasDelContrato.ts` fija quién escribe contratos.
 */
export interface LugarConMarca {
  /** Ruta desde la raíz del repositorio. */
  archivo: string;
  /** Texto que tiene que seguir apareciendo en ese archivo (un nombre de función, un código de error): si desaparece, la puerta o la pantalla se perdió. */
  marca: string;
}

export interface ReglaDeNegocio {
  id: string;
  /** La regla en una frase, con palabras simples. */
  regla: string;
  /** Quién la decidió y cuándo (el dueño o el código). */
  decidio: string;
  /** El único lugar donde está escrita. */
  vive: LugarConMarca;
  /** Todo lo que escribe o decide ese dato en el servidor y tiene que respetar la regla. */
  puertas: LugarConMarca[];
  /** Pantallas de la web y de la app que la muestran o la aplican. */
  pantallas: LugarConMarca[];
  /** Pruebas que la vigilan (rutas desde la raíz). */
  pruebas: string[];
  /** Lo que todavía no se cumple en alguna puerta, dicho sin vueltas. */
  pendiente?: string;
}

export const INVENTARIO_DE_REGLAS: ReglaDeNegocio[] = [
  {
    id: 'contratar-por-una-puerta',
    regla: 'Contratar guarda la postulación, el trabajo y el contrato juntos, en una sola operación: o se guarda todo o nada.',
    decidio: 'dueño, 2026-11-30',
    vive: { archivo: 'server/services/contratacion.ts', marca: 'export async function contratar' },
    puertas: [
      { archivo: 'server/routes/proposals.ts', marca: 'contratar(' },
      { archivo: 'server/jobs/autoSelectWorker.ts', marca: 'contratar(' },
      { archivo: 'server/services/reparacionDeEstados.ts', marca: 'contratar(' },
    ],
    pantallas: [],
    pruebas: ['tests/unaSolaPuertaParaContratar.test.ts'],
  },
  {
    id: 'estados-que-conviven',
    regla: 'Hay combinaciones de estado que no pueden existir a la vez (por ejemplo, alguien elegido sin contrato); solo se corrige solo lo seguro y el resto se muestra.',
    decidio: 'dueño, 2026-11-30',
    vive: { archivo: 'shared/jobs/coherenciaDeEstados.ts', marca: 'incoherenciasDelTrabajo' },
    puertas: [{ archivo: 'server/services/coherenciaDeEstados.ts', marca: 'incoherenciasDelTrabajo' }],
    pantallas: [],
    pruebas: ['tests/unaSolaPuertaParaContratar.test.ts'],
  },
  {
    id: 'el-contrato-empieza-y-termina-solo',
    regla: 'Sin emparejamiento, el contrato se da por iniciado 10 minutos después de la hora de inicio (con la plata asegurada y sin objeciones); con emparejamiento empieza cuando se emparejan, dentro de esa misma ventana. Se da por terminado al llegar la hora de fin, con o sin emparejamiento; a las 24 h sin respuesta se da por terminado. El emparejamiento es opcional y solo da seguridad y participación: se aconseja a quien contrata y se le cuenta a quien trabaja antes de aceptar. «Empezar el trabajo antes» (desde 30 min antes del inicio) y «Finalizar antes» las confirman TODAS las partes y no mueven la hora de fin. Un contrato no se puede crear con la hora de inicio ya pasada. «Verificar garantía» no arranca contratos.',
    decidio: 'dueño, 2026-10-24, 2026-12-04 y 2026-12-05',
    vive: { archivo: 'server/services/cicloDelContrato.ts', marca: 'momentoEnQueEmpiezaSolo' },
    puertas: [
      { archivo: 'server/jobs/cicloDelContrato.ts', marca: 'iniciarContratosQueLlegaronASuHora' },
      { archivo: 'server/jobs/autoConfirmContracts.ts', marca: "status: 'completed'" },
      // «Verificar garantía» asegura la plata y le pasa la posta al ciclo (no escribe «en curso» él).
      { archivo: 'server/routes/admin/payments.ts', marca: 'iniciarContratosQueLlegaronASuHora' },
      // Las dos puertas manuales (emparejar con código e «iniciar sin código» = «Empezar el trabajo antes») miran la ventana, la plata y los pedidos abiertos como el ciclo.
      { archivo: 'server/routes/contracts.ts', marca: 'motivoParaNoEmpezarAntes' },
      // Nadie contrata con la hora de inicio ya pasada (la aceptación a mano, la selección automática y la reparación pasan por esta única puerta).
      { archivo: 'server/services/contratacion.ts', marca: 'HORA_DE_INICIO_PASADA' },
    ],
    pantallas: [
      { archivo: 'client/components/jobDetail/SelectWorkerConfirmModal.tsx', marca: 'AVISO_DEL_INICIO_PARA_QUIEN_CONTRATA' },
      { archivo: 'client/pages/ProposalDetail.tsx', marca: 'AVISO_DEL_INICIO_PARA_QUIEN_CONTRATA' },
      { archivo: 'client/pages/JobApplicationSummary.tsx', marca: 'AVISO_DEL_INICIO_PARA_QUIEN_TRABAJA' },
      { archivo: 'client/pages/ContractDetail.tsx', marca: 'DESCRIPCION_DEL_EMPAREJAMIENTO' },
      { archivo: 'mobile/app/proposals/[id].tsx', marca: 'AVISO_DEL_INICIO_PARA_QUIEN_CONTRATA' },
      { archivo: 'mobile/app/job/apply/[id].tsx', marca: 'AVISO_DEL_INICIO_PARA_QUIEN_TRABAJA' },
      { archivo: 'mobile/components/EmparejamientoDelContrato.tsx', marca: 'DESCRIPCION_DEL_EMPAREJAMIENTO' },
      { archivo: 'client/pages/ContractDetail.tsx', marca: 'AVISO_DE_EMPEZAR_ANTES' },
      { archivo: 'client/pages/ContractDetail.tsx', marca: 'AVISO_DE_FINALIZAR_ANTES' },
      { archivo: 'client/components/jobs/WorkInProgress.tsx', marca: 'AVISO_DE_FINALIZAR_ANTES' },
      { archivo: 'mobile/components/EmparejamientoDelContrato.tsx', marca: 'AVISO_DE_EMPEZAR_ANTES' },
      { archivo: 'mobile/app/contracts/[id].tsx', marca: 'AVISO_DE_FINALIZAR_ANTES' },
    ],
    pruebas: ['tests/integration/cicloDelContrato.test.ts', 'tests/integration/pagoDelContratoCadena.test.ts', 'tests/inicioYFinDelContrato.test.ts', 'tests/integration/unaSolaPuertaParaContratar.test.ts', 'mobile/__tests__/emparejamiento.test.ts'],
  },
  {
    id: 'cambio-del-contrato-para-todo-el-equipo',
    regla: 'Quien contrató puede pedir un cambio de fechas o de nota «para todo el equipo» (casilla), solo con el equipo completo y válido para CADA contrato; si no marca la casilla, el pedido es de ese contrato únicamente. Se aplica a todos los contratos (y una sola vez al trabajo) cuando aceptan TODAS las personas; con que una rechace, no cambia para nadie; si nadie responde en 48 h, el grupo pasa junto a soporte. Un solo pedido pendiente por contrato.',
    decidio: 'dueño, 2026-12-05',
    vive: { archivo: 'server/services/solicitudesDeCambio.ts', marca: 'crearSolicitudParaTodoElEquipo' },
    puertas: [
      { archivo: 'server/routes/contractChangeRequests.ts', marca: 'paraTodoElEquipo' },
      { archivo: 'server/services/solicitudesDeCambio.ts', marca: 'responderSolicitudDeEquipo' },
    ],
    pantallas: [
      { archivo: 'client/pages/ContractRequestChange.tsx', marca: 'cambiar-para-todo-el-equipo' },
      { archivo: 'client/pages/ContractChangeRequestDetail.tsx', marca: 'cambio-para-todo-el-equipo' },
      { archivo: 'client/components/contracts/SolicitudesDeCambioCard.tsx', marca: 'paraTodoElEquipo' },
      { archivo: 'mobile/app/contracts/change-request/new.tsx', marca: 'cambiar-para-todo-el-equipo' },
      { archivo: 'mobile/app/contracts/change-request/[id].tsx', marca: 'cambio-para-todo-el-equipo' },
      { archivo: 'mobile/components/SolicitudesDelContrato.tsx', marca: 'cambio-del-equipo-en-marcha' },
    ],
    pruebas: ['tests/integration/cambioParaTodoElEquipo.test.ts', 'mobile/__tests__/solicitudesDeCambio.test.ts'],
  },
  {
    id: 'presupuesto-una-puerta',
    regla: 'El presupuesto de un trabajo se cambia por UNA sola puerta: libre sin pagar, con aviso si está publicado y con aceptación de todos si ya hay alguien elegido.',
    decidio: 'dueño, 2026-11-27',
    vive: { archivo: 'shared/jobs/cambioDePresupuesto.ts', marca: 'bloqueoDelPresupuesto' },
    puertas: [
      { archivo: 'server/services/cambioDePresupuesto.ts', marca: 'bloqueoDelPresupuesto' },
      { archivo: 'server/routes/jobs.ts', marca: '/budget' },
      { archivo: 'server/routes/proposals.ts', marca: 'cambioDePresupuesto' },
      { archivo: 'server/routes/quotes.ts', marca: 'cambioDePresupuesto' },
    ],
    pantallas: [
      { archivo: 'client/components/jobs/CambioDePresupuestoEnCurso.tsx', marca: 'ADVERTENCIA_REVISAR_ANTES_DE_ACEPTAR' },
      { archivo: 'mobile/components/PedidoDeCambioDePresupuesto.tsx', marca: 'ADVERTENCIA_REVISAR_ANTES_DE_ACEPTAR' },
    ],
    pruebas: ['tests/reglasDelPresupuesto.test.ts', 'tests/integration/cambioDePresupuesto.test.ts', 'tests/e2e-real/casos/cambio-de-presupuesto.spec.ts'],
  },
  {
    id: 'lista-de-tareas-fija',
    regla: 'La lista de tareas y los requisitos de finalización quedan fijos al contratar: lo que no estaba antes no se puede agregar después.',
    decidio: 'dueño, 2026-12-02',
    vive: { archivo: 'shared/jobs/listaDeTareas.ts', marca: 'motivoParaNoAgregarTareas' },
    puertas: [
      { archivo: 'server/routes/tasks.ts', marca: 'LISTA_DE_TAREAS_CERRADA' },
      { archivo: 'server/routes/jobs.ts', marca: 'REQUISITOS_CERRADOS' },
      { archivo: 'server/services/listaDeTareas.ts', marca: 'situacionDeLaLista' },
    ],
    pantallas: [
      { archivo: 'client/components/jobs/JobTasks.tsx', marca: 'puedeAgregar' },
      { archivo: 'mobile/components/ListaDeTareasDelTrabajo.tsx', marca: 'puedeAgregar' },
    ],
    pruebas: ['tests/listaDeTareas.test.ts', 'tests/integration/listaDeTareasCerrada.test.ts'],
  },
  {
    id: 'tareas-se-marcan-desde-que-empieza-el-trabajo',
    regla:
      'El avance de las tareas (empecé, terminé) y su evidencia se habilitan desde que el trabajo EMPIEZA, para quien contrató y para quien trabaja; antes la lista se ve pero no se toca (con un equipo flexible esperando, ni siquiera con alguien ya elegido). Un trabajo pausado después de empezar conserva las tareas habilitadas; uno cancelado no.',
    decidio: 'dueño, 2026-12-10 (hallazgo 24 del informe UX)',
    vive: { archivo: 'shared/jobs/listaDeTareas.ts', marca: 'motivoParaNoMarcarTareas' },
    puertas: [
      { archivo: 'server/routes/tasks.ts', marca: 'TAREAS_SIN_EMPEZAR' },
      { archivo: 'server/services/listaDeTareas.ts', marca: 'situacionParaMarcar' },
    ],
    pantallas: [
      { archivo: 'client/components/jobs/JobTasks.tsx', marca: 'puedeMarcar' },
      { archivo: 'mobile/components/ListaDeTareasDelTrabajo.tsx', marca: 'puedeMarcar' },
    ],
    pruebas: ['tests/listaDeTareas.test.ts', 'tests/integration/tareasDesdeElInicio.test.ts', 'mobile/__tests__/cambiosConAceptacion.test.ts'],
  },
  {
    id: 'diseno-de-la-marca-en-toda-la-app',
    regla:
      'Toda la app (web y celular) usa los colores de la marca: la acción principal es naranja con texto noche (el blanco sobre naranja no se lee), el celeste es la escala `cielo` (el 600 sobre fondo claro, el 400 solo sobre fondo oscuro), y los verdes y rojos con texto blanco se oscurecen hasta leerse (4.5:1). Una pantalla nueva usa los colores de la marca y no un azul propio.',
    decidio: 'dueño, 2026-12-10 («mantener ese nuevo diseño consistentemente en toda la app» y «migrá todas al diseño nuevo»)',
    vive: { archivo: 'tailwind.config.ts', marca: 'const cielo' },
    puertas: [{ archivo: 'client/global.css', marca: 'Capa de marca: la acción principal' }],
    pantallas: [
      { archivo: 'client/components/ui/Button.tsx', marca: 'bg-marca-accion' },
      { archivo: 'mobile/constants/theme.ts', marca: 'Cielo de la marca' },
    ],
    pruebas: ['tests/e2e-real/casos/marca-en-toda-la-app.spec.ts', 'tests/e2e-real/casos/portada-claro-y-oscuro.spec.ts', 'tests/portadaTextos.test.ts'],
    pendiente:
      'En la app del celular los botones sólidos siguen usando `colors.primary[600]` (ahora el cielo-texto de la marca) y no el naranja: cada pantalla arma su propio botón con estilos sueltos (unos 86), sin un componente común. Pasarlos al naranja con texto noche exige primero crear ese componente. Los correos (`shared/correos/plantillas.ts`) conservan su celeste.',
  },
  {
    id: 'perfiles-se-buscan-en-el-buscador-del-inicio',
    regla:
      'Los perfiles se buscan en el buscador del inicio (pestaña «Perfiles»), no en una página aparte: la dirección vieja /profesionales redirige al buscador con la pestaña y el rubro puestos, y la portada (cada rubro y «Ver perfiles») apunta ahí. Un rubro que no existe se ignora.',
    decidio: 'dueño, 2026-12-10 («/profesionales?rubro=limpieza no debe existir, esto debe llevarte directo al buscador del feed»)',
    vive: { archivo: 'client/utils/buscarPerfiles.ts', marca: 'rutaDeBusquedaDePerfiles' },
    puertas: [{ archivo: 'client/App.tsx', marca: 'RedirigirAPerfiles' }],
    pantallas: [
      { archivo: 'client/components/home/portada/QueNecesitasResolver.tsx', marca: 'rutaDeBusquedaDePerfiles' },
      { archivo: 'client/components/SearchBar.tsx', marca: 'busquedaDeLaDireccion' },
    ],
    pruebas: ['tests/e2e-real/casos/perfiles-en-el-buscador-y-fichas-del-perfil.spec.ts'],
  },
  {
    id: 'un-solo-chat-en-la-web',
    regla:
      'En la web hay UN solo chat: /messages (la lista y la conversación juntas). /chat/:id no es una pantalla: redirige a /messages/:id con la misma consulta, para que los enlaces viejos (correos, avisos del teléfono, historial) lleven a la misma conversación. Todo lo que tenía la otra pantalla vive en /messages: el código del trabajo (copiable), «Proponer precio» (contraoferta con el trabajo a elegir), los trabajos abiertos de la otra persona (postularse o ver), los avisos de quien fue elegido (te eligieron, empieza en X, en curso) con su código de emparejamiento, las sugerencias de presentación de una conversación sin mensajes y los enlaces de DOAPP como tarjeta. Una conversación que no está en la lista (sin mensajes todavía) se abre igual, pidiéndola por su id. Un chat nuevo se agrega a /messages, no se abre otra pantalla.',
    decidio: 'dueño, 2026-12-10 («hay dos vías para chatear: /messages y /chat; dejar el necesario sin perder cualidades»)',
    vive: { archivo: 'shared/chat/avisosDelContrato.ts', marca: 'export function avisosDelContrato' },
    puertas: [{ archivo: 'client/App.tsx', marca: 'function RedirigirAlChat' }],
    pantallas: [
      { archivo: 'client/pages/MessagesScreen.tsx', marca: '<ProponerPrecioEnElChat' },
      { archivo: 'client/pages/MessagesScreen.tsx', marca: '<TrabajosDeLaOtraPersona' },
      { archivo: 'client/pages/MessagesScreen.tsx', marca: '<AvisosDelContratoEnElChat' },
      { archivo: 'client/pages/MessagesScreen.tsx', marca: '<SugerenciasDePresentacion' },
      { archivo: 'client/pages/MessagesScreen.tsx', marca: '<InsigniaDelTrabajo' },
      { archivo: 'client/pages/MessagesScreen.tsx', marca: '<TextoConEnlaces' },
    ],
    pruebas: ['tests/unSoloChatEnLaWeb.test.ts', 'tests/e2e-real/casos/un-solo-chat.spec.ts'],
    pendiente:
      'La postulación que ya tiene su cotización en el chat se sigue dibujando como tarjeta aparte (el otro chat la escondía mal: salía como texto crudo con «||»); si el dueño quiere que la cotización reemplace a la postulación hay que decidir dónde queda el botón de aceptar.',
  },
  {
    id: 'comision-misma-regla-en-faq-checkout-y-comprobante',
    regla:
      'La comisión se dice igual en los Términos (7.3, 7.10 y 7.16), en toda respuesta de la FAQ, en el checkout y en el comprobante: durante la beta DOAPP no cobra comisión; después rige la tasa del plan (gratuito / PRO), a cargo de quien contrata; el IVA y el costo de procesamiento del pago se suman SIEMPRE, también en la beta; quien trabaja recibe el precio íntegro. La FAQ nombra primero la beta y después la tasa. El comprobante de quien contrata SUMA la comisión, su IVA y el procesamiento al precio (nunca la muestra como un descuento); el de quien trabaja es el precio íntegro y solo baja lo devuelto por un reclamo parcial (misma cuenta que el pago real, `montoParaElTrabajador`). Antes el PDF del trabajador restaba la comisión de su cobro y el del cliente la mostraba con «-».',
    decidio: 'dueño, 2026-12-10 («una respuesta de la FAQ todavía presenta el 10 % como regla general… verificar que el checkout y el comprobante apliquen la misma regla»)',
    vive: { archivo: 'shared/pagos/comprobanteDelPago.ts', marca: 'export function armarComprobanteDelCliente' },
    puertas: [
      { archivo: 'server/services/invoiceService.ts', marca: 'armarComprobanteDelCliente(' },
      { archivo: 'server/services/invoiceService.ts', marca: 'armarComprobanteDelTrabajador(' },
      { archivo: 'server/services/pdfGenerator.ts', marca: 'data.renglones' },
    ],
    pantallas: [
      { archivo: 'client/pages/JobPayment.tsx', marca: 'Durante la <strong>beta</strong> DOAPP no cobra comisión' },
      { archivo: 'client/pages/UserSettings.tsx', marca: "t('settings.faq.commissionsAnswer'" },
    ],
    pruebas: ['tests/comprobanteYFaqDeComision.test.ts', 'tests/comisionesSincronizadas.test.ts'],
    pendiente:
      'Las facturas ya generadas antes del 2026-12-10 conservan su PDF (el del trabajador con la comisión restada: con la beta en 0 % la cifra es la misma). No hay factura electrónica fiscal: estos PDF son comprobantes de la plataforma.',
  },
  {
    id: 'busqueda-tolerante-de-perfiles-y-trabajos',
    regla:
      'Buscar con un error de tipeo, sin tildes o con otra palabra del mismo oficio encuentra lo mismo que escribirlo bien: «electricsta», «plomeria», «albanil» y «disenador web» devolvían cero. Una sola interpretación (`shared/busqueda/tolerancia.ts`: sin tildes ni eñe, vocabulario CERRADO de oficios argentinos con sus sinónimos y su rubro) que usan el directorio de perfiles (`GET /api/users/directory`: nombre, usuario, profesión y el rubro que eligió quien trabaja) y la lista de trabajos (`GET /api/jobs?query=`: título, resumen, descripción y categoría). Los errores de tipeo se corrigen solo contra ese vocabulario (menos de 5 letras no se corrige; 1 error hasta 8 letras, 2 desde 9) y, en perfiles, en una SEGUNDA pasada y solo si lo escrito tal cual no encontró a nadie: un apellido parecido a un oficio («Gómez», «gomero») no trae a todo el oficio. Lo escrito se sigue buscando tal cual. Primero va quien tiene el oficio escrito en su profesión. Cuando se corrigió, la respuesta trae `busqueda.corregida` y la pantalla dice «Mostramos resultados para …». La comparación es sin tildes de los dos lados con `translate` + `lower` de Postgres (sin extensiones). Cada búsqueda suma contadores diarios sin texto ni personas (`anotarBusqueda`, `usage_counters`: búsquedas, sin resultados, corregidas, rápida/normal/lenta) que `/admin/metricas` muestra en «Búsqueda». **El TEXTO buscado se guarda solo cuando la persona CONFIRMA la búsqueda** (botón o Enter: la web manda `guardar=1`; lo que se va escribiendo letra por letra no cuenta) y SIN personas, dirección de internet ni hora: `search_terms` (día argentino, tipo, texto normalizado, cuántas veces y cuántas sin resultados; se borra a los 400 días). Lo escrito puede ser el nombre de alguien (decisión del dueño, 2026-12-10: «no importa si es un nombre»): por eso está en la Política de privacidad 1.8 y en el cartel de cambios v2, y `terminoParaGuardar` (`shared/busqueda/terminosBuscados.ts`) descarta lo que parece un correo, un teléfono, un documento o una dirección de internet. Solo lo ven el dueño y marketing (`GET /api/admin/metricas/busquedas`, «Qué se busca» en /admin/metricas → Búsqueda). **Orden** (decisión del dueño, 2026-12-10: «distancia, presupuesto, disponibilidad»; `shared/busqueda/ajuste.ts`, solo ORDENA, nada se filtra): en perfiles, con la ubicación de quien busca (`lat`/`lng`: primero quien trabaja en su zona marcada en el mapa, después los más cerca; quien no marcó zona va después), con `presupuesto` (primero a quien su precio habitual —mediana de sus trabajos terminados del rubro en 24 meses, con al menos 2— le entra con 15 % de margen) y con `cuando` (primero quien atiende ese día según su horario PÚBLICO); la respuesta trae solo si coincide (`ajuste`: `enZona`, `dentroDelPresupuesto`, `disponibleEseDia`), nunca una distancia ni un precio ni una zona. En trabajos, «Proximity» ordena de verdad por la distancia al punto de quien busca (`nearLat`/`nearLng`; sin punto en el trabajo, al final). La ubicación no se guarda. **La app tiene lo mismo** (dueño, 2026-12-10: «ok» a sumar la ubicación): «Cerca de mí» en perfiles y «Más cercanos» en trabajos usan la ubicación aproximada que se pide AL TOCAR (`expo-location`, solo en primer plano y de baja precisión, usando la posición reciente del teléfono si la hay: `mobile/hooks/useMiUbicacion.ts`), va redondeada a ~1 km y no se guarda en el teléfono ni en el servidor; el texto y la cuenta de la ubicación (`redondearAKilometro`, `textoDeUbicacion`, `avisoDeCercaniaDeTrabajos`) están en `shared/busqueda/enLaPantalla.ts` y la web y la app dicen lo mismo. La Política de privacidad 1.8 nombra los dos usos y el permiso de la app. `GET /api/jobs?type=users` y `GET /api/search/jobs` están CERRADAS (410): ninguna pantalla las usaba (dueño, 2026-12-10: «si no se usa, cerralas»); las personas se buscan en `GET /api/users/directory` y `GET /api/users/search`, los trabajos en `GET /api/jobs?query=`. El directorio de perfiles muestra solo cuentas que pueden trabajar: registro terminado y correo confirmado (`correoConfirmado`).',
    decidio: 'dueño, 2026-12-10 (informe de staging: «Electricista» devolvió un perfil y «electricsta» cero; empezar por tolerancia a errores, tildes y sinónimos)',
    vive: { archivo: 'shared/busqueda/tolerancia.ts', marca: 'export function interpretarBusqueda' },
    puertas: [
      { archivo: 'server/routes/users.ts', marca: 'interpretarBusqueda(q, { corregir: false })' },
      { archivo: 'server/routes/jobs.ts', marca: 'condicionDeTexto(interpretarBusqueda(searchQuery)' },
      { archivo: 'server/utils/busquedaTolerante.ts', marca: 'export function condicionDeTexto' },
      { archivo: 'server/routes/users.ts', marca: 'compararPorAjuste' },
      { archivo: 'server/routes/jobs.ts', marca: 'ordenarPorCercania' },
      { archivo: 'server/services/registroDeUso.ts', marca: 'terminoParaGuardar' },
      { archivo: 'server/routes/admin/metricas.ts', marca: 'loMasBuscado' },
      // Personas por nombre o usuario: la misma tolerancia (sin tildes ni mayúsculas, todas las palabras, sin comodines de LIKE).
      { archivo: 'server/utils/busquedaTolerante.ts', marca: 'export function condicionDeNombre' },
      { archivo: 'server/routes/users.ts', marca: 'condicionDeNombre(query' },
      // Las dos rutas de búsqueda que ninguna pantalla usaba, cerradas: no quedan puertas que busquen sin la tolerancia.
      { archivo: 'server/routes/jobs.ts', marca: 'USAR_BUSQUEDA_DE_PERSONAS' },
      { archivo: 'server/routes/search.ts', marca: 'USAR_BUSQUEDA_DE_TRABAJOS' },
    ],
    pantallas: [
      { archivo: 'client/pages/Index.tsx', marca: 'data-testid="busqueda-corregida"' },
      { archivo: 'client/components/SearchBar.tsx', marca: 'data-testid="orden-de-perfiles"' },
      { archivo: 'client/components/profile/TarjetaDePerfil.tsx', marca: 'data-testid="coincidencias-del-perfil"' },
      { archivo: 'client/pages/admin/Metricas.tsx', marca: 'LoMasBuscado' },
      // La app: confirmar con el teclado guarda el texto, presupuesto y día ordenan, y avisa «Mostramos resultados para…».
      { archivo: 'mobile/app/(tabs)/search.tsx', marca: 'onSubmitEditing={confirmarBusqueda}' },
      { archivo: 'mobile/services/busqueda.ts', marca: 'export function consultaDePerfiles' },
      { archivo: 'shared/busqueda/enLaPantalla.ts', marca: 'export function etiquetasDelAjuste' },
      // La app: «Cerca de mí» (perfiles) y «Más cercanos» (trabajos) con la ubicación aproximada que se pide al tocar y no se guarda.
      { archivo: 'mobile/app/(tabs)/search.tsx', marca: 'testID="cerca-de-mi"' },
      { archivo: 'mobile/app/(tabs)/search.tsx', marca: 'orden-de-trabajos-' },
      { archivo: 'mobile/hooks/useMiUbicacion.ts', marca: 'requestForegroundPermissionsAsync' },
      { archivo: 'mobile/services/busqueda.ts', marca: 'export function ordenDeTrabajosPorCercania' },
      { archivo: 'shared/busqueda/enLaPantalla.ts', marca: 'export function avisoDeCercaniaDeTrabajos' },
      { archivo: 'client/components/SearchBar.tsx', marca: 'avisoDeCercaniaDeTrabajos(' },
    ],
    pruebas: [
      'mobile/__tests__/busquedaEnLaApp.test.ts',
      'mobile/__tests__/busquedaEnLaAppRender.test.tsx',
      'mobile/__tests__/ubicacionEnLaApp.test.tsx',
      'tests/integration/busquedaDeNombresYDeTrabajos.test.ts',
      'tests/busquedaTolerante.test.ts',
      'tests/integration/busquedaTolerante.test.ts',
      'tests/integration/metricasDeProducto.test.ts',
      'tests/ajusteDeBusqueda.test.ts',
      'tests/integration/ordenDeBusqueda.test.ts',
      'tests/integration/migracionTerminosDeBusqueda.test.ts',
    ],
    pendiente:
      '`GET /api/users/search` (menciones y compartir por chat) busca sin tildes ni mayúsculas (todas las palabras y la «@» de «@usuario»). Las personas NO corrigen errores de tipeo a propósito: un nombre no es un oficio y corregirlo traería a quien nadie buscó. **La app** (`mobile/app/(tabs)/search.tsx`) guarda el texto SOLO con el botón «buscar» del teclado, ordena perfiles por cercanía, presupuesto y día (chips de los próximos 7 días: no tiene calendario), ordena trabajos por fecha o «Más cercanos», y dice «Mostramos resultados para…» y cómo está ordenada la lista. **Con la app compilada nueva** el teléfono pregunta el permiso de ubicación la primera vez que se toca «Cerca de mí» o «Más cercanos»: la app lleva `expo-location` (cambia el APK: la versión anterior no trae esos botones, hay que instalar la nueva). La app declara los permisos estándar de ubicación aproximada y precisa de Android (el plugin los trae juntos; en Android 12 o más la persona puede elegir «aproximada»); solo se usa la ubicación en primer plano, sin segundo plano ni servicio, y lo que sale del teléfono va redondeado a ~1 km. El orden por cercanía solo conoce a quien marcó una zona en el mapa (radio o polígono): las zonas escritas a mano no tienen punto. El precio habitual sale de contratos terminados de los últimos 24 meses (mínimo 2); sin esa historia no se sabe y la persona queda en el medio, nunca se la tapa. Si el dueño quiere que el orden se mezcle con otras señales (por ejemplo, respuesta rápida), se agrega a `compararPorAjuste`. «Tiempo hasta la primera postulación» y «contratos que llegan a contrato» ya están en /admin/metricas (mercado). El cartel de cambios de políticas v2 (guardar lo buscado y la ubicación para ordenar) lo ven las cuentas existentes al salir a producción; el dueño decidió NO mandar el correo (2026-12-10).',
  },
  {
    id: 'sugerencias-e-invitaciones-a-postularse',
    regla:
      'En un trabajo abierto, quien publicó ve un carrusel infinito de personas sugeridas para invitar a postularse; quien busca trabajo ve «Trabajos para vos» (en el inicio, ARRIBA de «Trabajos Disponibles»). Personas: las que ofrecen sus servicios y hacen el rubro del trabajo (quien todavía no cargó rubros entra igual, DETRÁS de quien sí los cargó, y su tarjeta dice «Todavía no cargó sus rubros»; quien eligió otros rubros queda afuera), ordenadas por cercanía en escalones de 1 km (menos de 1 km, 2 km…) pero PONDERADAS con las cuentas PRO (suben unos escalones: acá se ELIGE a una persona); la promoción de perfil NO pesa (solo da una tarjeta en el inicio). Trabajos: primero los que van con los intereses de la persona (sus rubros) y cerca; si agrega una ubicación, se mide desde ahí. **Que quien publicó un trabajo sea PRO NO pesa ni se marca al ver sus publicaciones** (decisión del dueño, 2026-12-11: la cuenta PRO importa solo al entrar a un perfil, al contratar o al chatear, no al ver una publicación). La explicación de cada carrusel va en una «i» junto al título, no suelta debajo. **Sin la ubicación del teléfono se usa la dirección del perfil** (el punto de trabajo de quien busca o el del trabajo), redondeada a ~1 km, y la pantalla lo dice. La respuesta lleva solo etiquetas y marcas (nunca distancias, puntajes ni zonas) y la dirección exacta no sale. Invitar es opcional para la otra persona y no obliga a nada: una invitación por persona y trabajo (409 `YA_INVITADO` cuenta como invitada), con tope diario, solo si el trabajo admite postularse (abierto, con lugar, antes de la hora de inicio); la persona invitada recibe un aviso en DOAPP (campana, sin correo) y ve «Te invitaron a postularte» en el trabajo.',
    decidio: 'dueño, 2026-12-10 («sugerir trabajadores en los trabajos y lo mismo para buscar trabajos»; «ubicación: menos de 1 km, luego 2 km y así, ponderado con los PRO»; «solo los PRO, los promocionados solo salen en una card del feed»; «carrusel infinito»; «1 o 2 PRO, luego los del matching, luego algunos PRO»; «si no hay ubicación, la dirección del perfil o del trabajo»)',
    vive: { archivo: 'shared/sugerencias/sugerencias.ts', marca: 'export function compararTrabajadoresSugeridos' },
    puertas: [
      { archivo: 'server/routes/sugerencias.ts', marca: "router.get('/sugeridos'" },
      { archivo: 'server/routes/sugerencias.ts', marca: "'/:id/trabajadores-sugeridos'" },
      { archivo: 'server/routes/sugerencias.ts', marca: "'/:id/invitaciones'" },
      { archivo: 'server/services/sugerencias.ts', marca: 'export async function invitarAPostularse' },
      { archivo: 'server/services/sugerencias.ts', marca: 'export function motivoDeUnTrabajoParaNoInvitar' },
      { archivo: 'server/routes/proposals.ts', marca: 'fueInvitada(' },
      { archivo: 'server/models/sql/JobInvitation.model.ts', marca: 'job_invitations' },
      { archivo: 'shared/sugerencias/sugerencias.ts', marca: 'export function escalonConPro' },
    ],
    pantallas: [
      { archivo: 'client/pages/JobDetail.tsx', marca: '<TrabajadoresSugeridos' },
      { archivo: 'client/pages/JobDetail.tsx', marca: 'data-testid="te-invitaron-a-postularte"' },
      { archivo: 'client/pages/Index.tsx', marca: '<TrabajosParaVos' },
      { archivo: 'client/components/jobs/TrabajadoresSugeridos.tsx', marca: 'data-testid="invitar-a-postularse"' },
      { archivo: 'client/components/jobs/TrabajadoresSugeridos.tsx', marca: '<InfoIcono ayuda="Personas que podrían hacer este trabajo"' },
      { archivo: 'client/components/home/TrabajosParaVos.tsx', marca: 'data-testid="usar-mi-ubicacion-sugeridos"' },
      { archivo: 'client/components/home/TrabajosParaVos.tsx', marca: '<InfoIcono ayuda="Trabajos para vos"' },
      { archivo: 'mobile/components/TrabajosParaVos.tsx', marca: '<BotonDeInfo' },
      { archivo: 'mobile/components/TrabajadoresSugeridos.tsx', marca: '<BotonDeInfo' },
      { archivo: 'mobile/app/job/[id].tsx', marca: '<TrabajadoresSugeridos' },
      { archivo: 'mobile/app/job/[id].tsx', marca: '<AvisoDeInvitacion' },
      { archivo: 'mobile/app/(tabs)/index.tsx', marca: '<TrabajosParaVos' },
      { archivo: 'mobile/components/TrabajadoresSugeridos.tsx', marca: 'testID="invitar-a-postularse"' },
      { archivo: 'mobile/components/TrabajosParaVos.tsx', marca: 'testID="usar-mi-ubicacion-sugeridos"' },
      // Otras pantallas que miden por cercanía dicen de dónde sale el punto cuando es el perfil.
      { archivo: 'client/components/SearchBar.tsx', marca: 'puntoQueSeUsa(' },
      { archivo: 'mobile/app/(tabs)/search.tsx', marca: 'puntoQueSeUsa(' },
    ],
    pruebas: [
      'tests/sugerencias.test.ts',
      'tests/integration/sugerencias.test.ts',
      'tests/e2e-real/casos/sugerencias-e-invitaciones.spec.ts',
      'mobile/__tests__/sugerenciasEnLaApp.test.ts',
      'mobile/__tests__/sugerenciasEnLaAppRender.test.tsx',
    ],
    pendiente:
      'En la beta muchas cuentas cuentan como PRO (el cron `vencerElProDeLanzamiento` deja en nivel PRO a las del beneficio de lanzamiento hasta el fin del mes de PRO), así que la ponderación PRO y la insignia se ven en muchas cuentas de staging: es lo que dice el código, no un error. La precisión del punto de trabajo de las personas es de ~1 km: «menos de 1 km» significa «en el mismo cuadro de 1 km». La zona de trabajo escrita a mano (sin punto en el mapa) no entra en el orden por cercanía. La privacidad quedó escrita en la Política (1.9) y en el cartel de cambios v2; el correo de aviso del cartel NO se manda (decisión del dueño, 2026-12-10). La invitación solo avisa en DOAPP (campana): no manda correo ni push.',
  },
  {
    id: 'la-clave-de-panel-no-se-limpia',
    regla:
      'Un limpiador de entradas no toca un secreto que genera el servidor: la clave de panel (campos `clave` y `claveActual` de `/api/clave-de-panel`) llega tal cual a la comparación. `xssProtection` tomaba «on…=» por un manejador de HTML y cortaba lo que seguía: 1 de cada 1.300 claves generadas (0,077 %) no abría el panel. Las contraseñas NO entran en la excepción (las que ya existen se guardaron limpias; sacarlas del limpiador rompería esas cuentas).',
    decidio: 'Claude, 2026-12-10 (por el recorrido de pruebas «No se pudo abrir el panel (400)»; a confirmar)',
    vive: { archivo: 'server/middleware/security.ts', marca: 'CAMPOS_DE_CLAVE_DE_PANEL' },
    puertas: [{ archivo: 'server/routes/claveDePanel.ts', marca: "router.post('/abrir'" }],
    pantallas: [{ archivo: 'client/components/admin/ClaveDePanel.tsx', marca: 'claveActual' }],
    pruebas: ['tests/seguridadInyecciones.test.ts'],
  },
  {
    id: 'plazas-sin-cubrir-las-cobran-quienes-empiezan',
    regla:
      'Si una publicación pagada para varios admite empezar con menos (`partialStartAllowed !== false`) y el trabajo empieza con menos personas que lugares, el presupuesto de las plazas sin cubrir lo reparten por igual quienes empiezan (con 1 de 2, esa persona cobra el 100 %) y NO vuelve al saldo de quien publicó. Se avisa a las dos partes y queda anotado en el historial del precio del contrato. Lo que no es una plaza vacía (cotización menor, contrato cancelado, equipo completo exigido) se devuelve como siempre.',
    decidio: 'dueño, 2026-12-10 (hallazgo 25 del informe UX: «si el trabajo puede arrancar con 1/2 entonces el 100 % será para el único postulado»)',
    vive: { archivo: 'shared/jobs/plazasSinCubrir.ts', marca: 'repartirPorIgual' },
    puertas: [
      { archivo: 'server/services/presupuestoDelTrabajo.ts', marca: 'repartirPresupuestoSinCubrir' },
      { archivo: 'server/routes/jobs.ts', marca: 'plazasSinCubrirRepartidas' },
    ],
    pantallas: [
      { archivo: 'client/pages/CreateContractScreen.tsx', marca: 'textoDelFormularioSiEmpiezaConMenos' },
      { archivo: 'client/pages/JobDetail.tsx', marca: 'textoParaQuienSePostula' },
      { archivo: 'client/pages/JobApplicationSummary.tsx', marca: 'textoParaQuienSePostula' },
      { archivo: 'client/pages/ContractDetail.tsx', marca: 'textoDeLaPartePorPlazasSinCubrir' },
      { archivo: 'mobile/app/job/[id].tsx', marca: 'textoDeLaPublicacionSiEmpiezaConMenos' },
      { archivo: 'mobile/app/job/apply/[id].tsx', marca: 'textoParaQuienSePostula' },
    ],
    pruebas: ['tests/plazasSinCubrir.test.ts', 'tests/integration/plazasSinCubrir.test.ts', 'tests/integration/equipoParcialSaldo.test.ts'],
  },
  {
    id: 'tareas-cambian-con-aceptacion',
    regla: 'Con alguien elegido, editar o quitar una tarea es un PEDIDO que acepta la otra parte (todas las personas elegidas si pide quien contrató).',
    decidio: 'dueño, 2026-12-03',
    vive: { archivo: 'shared/jobs/cambiosDeTareas.ts', marca: 'modoDeCambioDeTareas' },
    puertas: [
      { archivo: 'server/routes/tasks.ts', marca: 'CAMBIO_CON_ACEPTACION' },
      { archivo: 'server/services/cambiosDeTareas.ts', marca: 'quienesDebenResponder' },
    ],
    pantallas: [
      { archivo: 'client/components/jobs/CambiosDeTareas.tsx', marca: 'PedidoDeCambio' },
      { archivo: 'mobile/components/ListaDeTareasDelTrabajo.tsx', marca: 'pedirCambioDeTarea' },
    ],
    pruebas: ['tests/cambiosDeTareas.test.ts', 'tests/integration/cambiosDeTareas.test.ts', 'tests/e2e-real/casos/cambios-de-tareas.spec.ts', 'mobile/__tests__/cambiosConAceptacion.test.ts'],
  },
  {
    id: 'trabajo-cambia-con-aceptacion',
    regla:
      'Con alguien elegido, cambiar la descripción, las fechas del trabajo o cualquier dato de lo acordado es un PEDIDO que aceptan todas las personas elegidas; quien trabaja siempre ve la advertencia de revisar antes de aceptar.',
    decidio: 'dueño, 2026-12-04',
    vive: { archivo: 'shared/jobs/cambiosDelTrabajo.ts', marca: 'modoDeCambioDelTrabajo' },
    puertas: [
      { archivo: 'server/routes/jobs.ts', marca: 'camposDelTrabajoQueCambian' },
      { archivo: 'server/services/cambiosDelTrabajo.ts', marca: 'situacionDelTrabajo' },
    ],
    pantallas: [
      { archivo: 'client/components/jobs/CambiosDelTrabajo.tsx', marca: 'PedidoPendiente' },
      { archivo: 'client/pages/EditJobScreen.tsx', marca: 'cambios-necesitan-aceptacion' },
      { archivo: 'mobile/components/CambiosDelTrabajo.tsx', marca: 'PedidoPendiente' },
      { archivo: 'mobile/app/job/edit/[id].tsx', marca: 'interpretarGuardadoDelTrabajo' },
    ],
    pruebas: ['tests/cambiosDelTrabajo.test.ts', 'tests/integration/cambiosDelTrabajo.test.ts', 'tests/e2e-real/casos/cambios-del-trabajo.spec.ts', 'mobile/__tests__/cambiosConAceptacionRender.test.tsx'],
  },
  {
    id: 'pedidos-vencen-al-terminar-el-contrato',
    regla: 'Un pedido de cambio sin responder vence cuando termina el contrato (o se retira si el trabajo se cancela); después de eso el trabajo queda cerrado.',
    decidio: 'dueño, 2026-12-04',
    vive: { archivo: 'shared/jobs/cambiosDelTrabajo.ts', marca: 'elPedidoVencio' },
    puertas: [
      { archivo: 'server/services/vencimientoDeCambios.ts', marca: 'vencerPedidosDeCambiosDelTrabajo' },
      { archivo: 'server/jobs/cicloDelContrato.ts', marca: 'vencerPedidosDeCambiosDelTrabajo' },
      { archivo: 'server/services/listaDeTareas.ts', marca: 'elContratoTermino' },
    ],
    pantallas: [{ archivo: 'client/components/jobs/CambiosDeTareas.tsx', marca: 'ROTULO_DEL_ESTADO_DEL_CAMBIO' }],
    pruebas: ['tests/cambiosDelTrabajo.test.ts', 'tests/integration/cambiosDelTrabajo.test.ts'],
  },
  {
    id: 'correo-confirmado-para-operar',
    regla: 'Sin el correo confirmado no se publica, no se paga la publicación, no se postula, no se acepta un contrato ni se retira.',
    decidio: 'dueño, 2026-11-12',
    vive: { archivo: 'server/services/identidadDeclarada.ts', marca: 'bloqueoParaOperar' },
    puertas: [
      { archivo: 'server/middleware/auth.ts', marca: 'requireKyc' },
      { archivo: 'server/routes/proposals.ts', marca: 'requireKyc' },
      { archivo: 'server/routes/jobs.ts', marca: 'requireKyc' },
      { archivo: 'server/routes/balance.ts', marca: 'requireKyc' },
      { archivo: 'server/routes/contracts.ts', marca: 'requireEmailConfirmado' },
      { archivo: 'server/routes/advertisements.ts', marca: 'requireEmailConfirmado' },
    ],
    pantallas: [],
    pruebas: ['tests/integration/correoConfirmado.test.ts'],
  },
  {
    id: 'nadie-aprueba-su-propio-pago',
    regla: 'Quien pagó o va a cobrar un pago no lo aprueba, no lo verifica ni lo marca pagado (solo el dueño, y queda anotado).',
    decidio: 'dueño, 2026-11-09',
    vive: { archivo: 'server/services/aprobacionDePagos.ts', marca: 'bloqueoPorAprobacionPropia' },
    puertas: [
      { archivo: 'server/routes/admin/payments.ts', marca: 'aprobacionDePagos' },
      { archivo: 'server/routes/admin/pendingPayments.ts', marca: 'aprobacionDePagos' },
      { archivo: 'server/routes/admin/refundRequests.ts', marca: 'aprobacionDePagos' },
      { archivo: 'server/routes/admin/contracts.ts', marca: 'aprobacionDePagos' },
    ],
    pantallas: [],
    pruebas: ['tests/integration/aprobacionDePagoPropio.test.ts'],
  },
  {
    id: 'tope-diario-del-equipo',
    regla: 'Todo lo que sale por la mano de una persona del equipo en el día argentino se suma contra su tope diario.',
    decidio: 'dueño, 2026-12-01',
    vive: { archivo: 'server/services/paymentSafeguards.ts', marca: 'exigirCupo' },
    puertas: [
      { archivo: 'server/services/paymentActions.ts', marca: 'exigirCupo' },
      { archivo: 'server/services/reembolsoPorTransferencia.ts', marca: 'anotarEgresoDelEquipo' },
      { archivo: 'server/routes/admin/withdrawals.ts', marca: 'reservarEgreso' },
      { archivo: 'server/routes/admin/contracts.ts', marca: 'anotarEgresoDelEquipo' },
    ],
    pantallas: [],
    pruebas: ['tests/integration/topeDiarioDelEquipo.test.ts'],
  },
  {
    id: 'retiros-atados-a-su-contrato',
    regla: 'Un retiro sale de un cobro con contrato terminado (o de un sobrante con el trabajo terminado), sin reclamo y ya liberado; se vuelve a comprobar al aprobar y al transferir.',
    decidio: 'dueño, 2026-11-27',
    vive: { archivo: 'shared/pagos/retiroPorContrato.ts', marca: 'export' },
    puertas: [
      { archivo: 'server/services/creditosParaRetirar.ts', marca: 'retiroPorContrato' },
      { archivo: 'server/routes/balance.ts', marca: 'creditosParaRetirar' },
      { archivo: 'server/routes/admin/withdrawals.ts', marca: 'creditosParaRetirar' },
    ],
    pantallas: [],
    pruebas: ['tests/retiroPorContrato.test.ts', 'tests/integration/retirosPorContrato.test.ts'],
  },
  {
    id: 'un-movimiento-por-cobro',
    regla: 'Todo camino que cierra un contrato anota el cobro por la misma función: reabrir y volver a cerrar no acredita dos veces.',
    decidio: 'dueño, 2026-11-27',
    vive: { archivo: 'server/services/quotePayment.ts', marca: 'anotarElCobroDelContrato' },
    // Spec 009, T6: los dos cierres pasan por `acreditarElCobroAlTerminar`, que acredita al saldo con `anotarElCobroDelContrato`.
    puertas: [
      { archivo: 'server/services/cobroAlTerminar.ts', marca: 'anotarElCobroDelContrato' },
      { archivo: 'server/jobs/autoConfirmContracts.ts', marca: 'acreditarElCobroAlTerminar' },
      { archivo: 'server/routes/contracts.ts', marca: 'acreditarElCobroAlTerminar' },
      { archivo: 'server/services/cobrosDelTrabajador.ts', marca: 'anotarElCobroDelContrato' },
    ],
    pantallas: [],
    pruebas: ['tests/integration/cobroAlSaldo.test.ts', 'tests/integration/confirmarContratoUnaSolaVez.test.ts'],
  },
  {
    id: 'devolver-por-mercado-pago-atado-al-contrato',
    regla: 'La devolución por Mercado Pago queda atada a su contrato (o a la publicación si no hay nadie elegido), y se hace una sola desde la app.',
    decidio: 'dueño, 2026-12-01',
    vive: { archivo: 'server/services/reembolsoPorTransferencia.ts', marca: 'comoSeDevuelvePorMercadoPago' },
    puertas: [{ archivo: 'server/routes/admin/payments.ts', marca: 'comoSeDevuelvePorMercadoPago' }],
    pantallas: [],
    pruebas: ['tests/integration/devolverPorMercadoPago.test.ts'],
  },
  {
    id: 'hora-argentina-siempre',
    regla: 'Todo funciona en hora argentina corra donde corra y la mire quien la mire; «qué día es» se calcula con el día argentino, nunca recortando una fecha ISO.',
    decidio: 'dueño, 2026-12-01',
    vive: { archivo: 'shared/fechas/zonaArgentina.ts', marca: 'diaArgentino' },
    puertas: [{ archivo: 'server/config/horaArgentina.ts', marca: 'America/Argentina/Buenos_Aires' }],
    pantallas: [
      { archivo: 'client/utils/horaArgentina.ts', marca: 'Argentina' },
      { archivo: 'mobile/utils/horaArgentina.ts', marca: 'Argentina' },
    ],
    pruebas: ['tests/horaArgentina.test.ts', 'tests/integration/horaArgentinaEnLaBase.test.ts'],
  },
  {
    id: 'nada-se-publica-con-enter',
    regla: 'Un formulario que crea algo no se envía con Enter: solo con el botón (excepto ingreso, buscadores, chat y claves del panel).',
    decidio: 'dueño, 2026-12-02',
    vive: { archivo: 'client/utils/senalarCampo.ts', marca: 'sinEnviarConEnter' },
    puertas: [],
    pantallas: [{ archivo: 'client/pages/EditJobScreen.tsx', marca: 'sinEnviarConEnter' }],
    pruebas: ['tests/publicarSoloConBoton.test.ts'],
  },
  {
    id: 'datos-personales-no-salen',
    regla: 'Correos, teléfonos, DNI, CBU, tokens y códigos no salen en direcciones, cabeceras, analítica ni registros sin enmascarar.',
    decidio: 'dueño, 2026-11-10',
    vive: { archivo: 'shared/seguridad/datosPersonales.ts', marca: 'enmascararCorreo' },
    puertas: [
      { archivo: 'server/services/avisoAlDueno.ts', marca: 'datosPersonales' },
      { archivo: 'server/config/passport.ts', marca: 'datosPersonales' },
    ],
    pantallas: [{ archivo: 'client/utils/analytics.ts', marca: 'gtagSeguro' }],
    pruebas: ['tests/datosPersonalesAfuera.test.ts'],
  },
  {
    id: 'clave-de-panel',
    regla: 'Para ejercer cualquier rol del equipo hace falta, además de la sesión, la clave de panel; sin ella la persona opera como usuario común.',
    decidio: 'dueño, 2026-11-26',
    vive: { archivo: 'server/services/claveDePanel.ts', marca: 'CLAVE_DE_PANEL_REQUERIDA' },
    puertas: [{ archivo: 'server/middleware/auth.ts', marca: 'claveDePanel' }],
    pantallas: [],
    pruebas: ['tests/integration/claveDePanel.test.ts'],
  },
  {
    id: 'clave-de-panel-vence-cada-mes',
    regla:
      'La clave de panel vence a los 30 días de generada. Vencida no abre el panel (los pases abiertos con ella dejan de valer y `/abrir` responde 409 CLAVE_DE_PANEL_VENCIDA solo si la clave es la correcta), pero sigue sirviendo para generar la nueva: nadie queda afuera por el vencimiento. La puerta avisa desde 7 días antes.',
    decidio: 'dueño, 2026-12-05',
    vive: { archivo: 'shared/seguridad/clave.ts', marca: 'DIAS_QUE_DURA_LA_CLAVE_DE_PANEL' },
    puertas: [
      { archivo: 'server/services/claveDePanel.ts', marca: '!claveDePanelVencida(desdeDeLaClave(clave))' },
      { archivo: 'server/routes/claveDePanel.ts', marca: 'CODIGO_CLAVE_VENCIDA' },
    ],
    pantallas: [
      { archivo: 'client/components/admin/ClaveDePanel.tsx', marca: 'renovar-clave-de-panel' },
      { archivo: 'client/components/admin/ClaveDePanel.tsx', marca: 'vence-la-clave' },
      { archivo: 'mobile/components/PuertaDelPanel.tsx', marca: 'clave-vencida' },
    ],
    pruebas: ['tests/integration/claveDePanel.test.ts', 'tests/claveFuerte.test.ts', 'tests/e2e-real/casos/clave-de-panel-vence.spec.ts'],
  },
  {
    id: 'codigo-de-la-clave-de-panel-dice-a-donde-fue',
    regla:
      'Al pedir el código para recuperar la clave de panel, la pantalla dice a qué casilla se mandó (enmascarada: primera letra y dominio) y que se mire el spam; si el correo no sale, dice por qué (424). En la versión de texto de todo correo cada párrafo va en su propia línea (el código ya no queda pegado a la palabra siguiente).',
    decidio: 'Claude, 2026-12-07 (por «no me envía el correo para cambiar la clave del panel»; a confirmar)',
    vive: { archivo: 'server/routes/claveDePanel.ts', marca: 'enmascararCorreo(cuenta.email)' },
    puertas: [
      { archivo: 'server/routes/claveDePanel.ts', marca: "'/pedir-codigo'" },
      { archivo: 'server/services/email.ts', marca: 'export function textoDelCorreo' },
    ],
    pantallas: [{ archivo: 'client/components/admin/ClaveDePanel.tsx', marca: 'Mandarme un código' }],
    pruebas: ['tests/e2e-real/casos/clave-de-panel-vence.spec.ts', 'tests/claveFuerte.test.ts'],
  },
  {
    id: 'direcciones-avisa-solo-si-fallan-todas',
    regla:
      'La búsqueda de direcciones le avisa al dueño SOLO cuando fallaron todas las opciones: Georef caído con Photon respondiendo, o Photon caído con LocationIQ respondiendo, no avisa. Avisa el último eslabón: el navegador si no hay tercer buscador o el servidor de DOAPP no contesta; el servidor si LocationIQ falla, no tiene clave o no tiene cupo; y el chequeo de cada 10 minutos solo si no contesta ninguno de los tres.',
    decidio: 'dueño, 2026-12-07',
    vive: { archivo: 'shared/geo/direcciones.ts', marca: 'anotar = false' },
    puertas: [
      { archivo: 'shared/geo/direcciones.ts', marca: 'export async function pedirAPhoton' },
      { archivo: 'server/services/buscadorDeRespaldo.ts', marca: 'Fallaron todas las opciones' },
      { archivo: 'server/services/chequeosDeSalud.ts', marca: 'chequearLasDirecciones' },
    ],
    pantallas: [],
    pruebas: ['tests/tercerBuscador.test.ts', 'tests/direccionesAlturas.test.ts', 'tests/integration/saludDeComponentes.test.ts'],
  },
  {
    id: 'publicidad-primero-se-aprueba',
    regla: 'Un aviso primero se aprueba y DESPUÉS se paga; lo público pide aviso publicado Y pago completo.',
    decidio: 'dueño, 2026-11-29',
    vive: { archivo: 'shared/publicidad/avisos.ts', marca: 'export' },
    puertas: [
      { archivo: 'server/services/advertisementService.ts', marca: 'soloLosQueSePuedenMostrar' },
      { archivo: 'server/services/publicidadPagada.ts', marca: 'activarPublicidadDeUnPago' },
    ],
    pantallas: [],
    pruebas: ['tests/integration/circuitoDePublicidad.test.ts', 'tests/e2e-real/casos/publicidad.spec.ts'],
  },
  {
    id: 'pro-quitado-a-mano-se-respeta',
    regla:
      'El PRO que el equipo quita a mano desde el panel se respeta SIEMPRE: la cuenta queda de verdad en el plan free (nivel, vencimiento y comisión) y el barrido que corre el mes de PRO del lanzamiento no se lo devuelve. Queda una marca permanente (`users.launch_pro_revoked_at`) que ninguna tarea borra; para darle PRO de nuevo se lo asigna a mano. Al unir dos cuentas, la decisión se hereda.',
    decidio: 'dueño, 2026-12-11 («que respete el quitado a mano siempre»)',
    vive: { archivo: 'server/models/sql/User.model.ts', marca: 'launch_pro_revoked_at' },
    puertas: [
      { archivo: 'server/routes/admin/users.ts', marca: 'deactivateMembership({ aMano: true })' },
      { archivo: 'server/jobs/vencerElProDeLanzamiento.ts', marca: 'u.launch_pro_revoked_at IS NULL' },
      { archivo: 'server/services/unionDeCuentas.ts', marca: 'launchProRevokedAt' },
      { archivo: 'server/config/ensureSchema.ts', marca: 'launch_pro_revoked_at' },
    ],
    pantallas: [],
    pruebas: ['tests/integration/proQuitadoAMano.test.ts', 'tests/integration/exencionDeComision.test.ts'],
  },
  {
    id: 'publicidad-se-compra-por-dia-semana-o-mes',
    regla:
      'Un aviso se compra por día (hasta 4), por semana de 7 días (hasta 3) o por mes de 30 días (hasta 12). El precio de lista es el del mes y siempre dice por cuánto tiempo es (por día, por semana, por mes); el mes es lo más barato por día y comprar más tiempo nunca sale más caro que comprar menos. Los recargos (día ×2, semana ×1,4) y los topes salen de UN solo lugar; lo comprado se lee del largo del aviso, sin columna nueva.',
    decidio: 'dueño, 2026-12-11 («el precio no explica por cuánto tiempo es» y «poder pagar por semana o día, siendo el precio por mes más barato»); los recargos son un valor de partida que el dueño puede cambiar',
    vive: { archivo: 'shared/publicidad/avisos.ts', marca: 'export const RECARGO_POR_UNIDAD' },
    puertas: [
      { archivo: 'server/services/advertisementService.ts', marca: 'precioDeLaDuracion(' },
      { archivo: 'server/routes/advertisements.ts', marca: 'planDeDuracion(' },
      { archivo: 'server/services/publicidadPagada.ts', marca: 'periodoAlPublicar' },
    ],
    pantallas: [
      { archivo: 'client/pages/AdvertisementManager.tsx', marca: 'ROTULO_POR_UNIDAD' },
      { archivo: 'client/pages/AdvertisementManager.tsx', marca: 'maximoDeLaUnidad' },
    ],
    pruebas: ['tests/publicidadPorDuracion.test.ts', 'tests/integration/circuitoDePublicidad.test.ts', 'tests/e2e-real/casos/publicidad.spec.ts'],
  },
  {
    id: 'cerrar-el-contrato-no-da-por-pagado-al-trabajador',
    regla:
      'Terminar un contrato (a mano o solo a las 24 h) NO cambia el estado de su pago: lo da por completado «Marcar como pagado» cuando el equipo le transfiere al trabajador. Así el contrato sigue en «Pagos a trabajadores» y un pago devuelto nunca vuelve a figurar como completado.',
    decidio: 'Claude, 2026-12-07 (por «ya pagué y sigue apareciendo que debo pagar al trabajador»; las dos puertas de cierre hacían distinto)',
    vive: { archivo: 'server/routes/contracts.ts', marca: 'El estado del pago NO cambia acá' },
    puertas: [
      { archivo: 'server/routes/contracts.ts', marca: 'El estado del pago NO cambia acá' },
      { archivo: 'server/jobs/autoConfirmContracts.ts', marca: 'pagoDelCliente.save()' },
      { archivo: 'server/routes/admin/pendingPayments.ts', marca: "router.post(\"/:contractId/mark-paid\"" },
    ],
    pantallas: [],
    pruebas: ['tests/integration/confirmarContratoUnaSolaVez.test.ts', 'tests/integration/pagoAlTrabajador.test.ts'],
  },
  {
    id: 'cobro-en-el-saldo-no-es-falta-pagar',
    regla:
      'En un trabajo de varios lugares el cobro de cada trabajador se acredita a su saldo al cerrar el contrato y se retira desde «Retiros»: nadie lo transfiere desde «Pagos a trabajadores», así que el contrato queda «pendiente de pago» para siempre. Si el libro tiene ese cobro acreditado, el panel dice «Terminada: cobro en el saldo del trabajador» y la tarjeta «falta pagar» no lo cuenta; si no está acreditado, sigue diciendo «falta pagar» (no se esconde un cobro sin acreditar).',
    decidio: 'Claude, 2026-12-10 (el diagnóstico de la publicación 332372a0 que pasó el dueño: dos contratos terminados con $7.500 en el saldo de cada uno y el panel decía «falta pagar al trabajador»)',
    vive: { archivo: 'shared/admin/resumenDePublicacion.ts', marca: 'const cobroResuelto' },
    puertas: [
      { archivo: 'server/services/panelDePublicaciones.ts', marca: 'cobrosEnSuSaldo' },
      { archivo: 'server/services/estadisticasDeTrabajos.ts', marca: 'fueraDelSaldo' },
    ],
    pantallas: [
      { archivo: 'client/pages/admin/PanelGeneralDePublicaciones.tsx', marca: 'cobro_en_saldo_trabajador' },
      { archivo: 'shared/jobs/situacionParaLaPersona.ts', marca: 'terminada_cobro_en_saldo' },
    ],
    pruebas: ['tests/resumenDePublicacion.test.ts', 'tests/integration/panelDePublicacionesVinculos.test.ts'],
  },
  {
    id: 'el-cobro-del-trabajador-explica-su-cifra',
    regla:
      'Todo cobro de quien trabajó dice de dónde sale su cifra: su parte del trabajo, lo devuelto a quien contrató por un reclamo, lo que le corresponde cobrar y lo que figura registrado. La comisión, el IVA y el costo del medio de pago no se le descuentan (los pagó quien contrató). Si lo registrado no coincide con lo que corresponde, se dice cuánto falta o cuánto sobra y que no es el total (un pago parcial nunca se presenta como el total). Lo ve SOLO quien trabajó, en el historial y en la ficha del contrato.',
    decidio: 'dueño, 2026-12-10 («21: sí»; hallazgo 21 del informe UX 2026-12-05: contrato de $15.000 y cobro registrado de $10.377 sin explicación)',
    vive: { archivo: 'shared/pagos/desgloseDelCobro.ts', marca: 'export function armarDesgloseDelCobro' },
    puertas: [
      { archivo: 'server/services/desgloseDelCobro.ts', marca: 'montoParaElTrabajador' },
      { archivo: 'server/routes/balance.ts', marca: 'desgloseDelCobro(t.relatedContract' },
      { archivo: 'server/routes/contracts.ts', marca: 'desgloseParaQuienMira(contract' },
    ],
    pantallas: [
      { archivo: 'client/components/DesgloseDelCobro.tsx', marca: 'desglose-del-cobro' },
      { archivo: 'client/pages/BalancePage.tsx', marca: 'DesgloseDelCobroPlegable' },
      { archivo: 'client/components/LiquidacionDelPago.tsx', marca: 'liquidacion.cobro' },
      { archivo: 'mobile/components/DesgloseDelCobro.tsx', marca: 'desglose-del-cobro' },
      { archivo: 'mobile/app/balance.tsx', marca: 'DesgloseDelCobroPlegable' },
      { archivo: 'mobile/components/LiquidacionDelPago.tsx', marca: 'liquidacion.cobro' },
    ],
    pruebas: ['tests/desgloseDelCobro.test.ts', 'tests/integration/desgloseDelCobro.test.ts'],
    pendiente: 'No dice POR QUÉ el equipo registró un monto distinto al que corresponde (el pago manual del equipo lo escribe la persona del equipo): soporte lo revisa.',
  },
  {
    id: 'promocion-de-perfil-se-activa-al-pagar',
    regla:
      'Una promoción de perfil no pasa por revisión: se activa sola al pagarse. Sin pagar dice «Reservado, falta pagar», nadie del equipo la aprueba (409), no cuenta entre los avisos para revisar, y quien la reservó ve en el inicio cuántos días le faltan pagar con el enlace para pagarlos.',
    decidio: 'Claude, 2026-12-07 (por «puedo aceptar una publicidad a pesar de que no esté el pago realizado» y «no veo la publicidad de perfiles en el feed»; a confirmar)',
    vive: { archivo: 'shared/publicidad/avisos.ts', marca: 'export const esPromocionDePerfil' },
    puertas: [
      { archivo: 'server/routes/admin/advertisements.ts', marca: 'Una promoción de perfil no se aprueba' },
      { archivo: 'server/routes/admin/advertisements.ts', marca: 'FORMATOS_DE_AVISO] } } as any' },
      { archivo: 'server/routes/profilePromotion.ts', marca: 'diasSinPagar' },
    ],
    pantallas: [
      { archivo: 'client/pages/admin/Publicidad.tsx', marca: 'Las promociones de perfil no se aprueban' },
      { archivo: 'client/components/home/PerfilesDestacados.tsx', marca: 'promocion-sin-pagar' },
    ],
    pruebas: ['tests/integration/circuitoDePublicidad.test.ts'],
  },
  {
    id: 'experiencia-y-curriculum-opcionales',
    regla:
      'La experiencia laboral y el currículum (un PDF de hasta 5 MB) son opcionales: la sección nace apagada y la enciende la persona desde el engranaje de su perfil. Apagada, el perfil público no manda nada de eso. El currículum vive en una carpeta privada y lo descarga solo una persona con sesión (o su dueño); se borra al quitarlo, al pedir la eliminación de la cuenta y al borrar la cuenta. Política de privacidad 1.7.',
    decidio: 'dueño, 2026-12-08 («poder añadir experiencia y currículum descargable… configurarse desde un engranaje»); quién puede descargar (con sesión): dueño, 2026-12-10 («cv sesión ok»); no se avisó como cambio de políticas: dueño, 2026-12-10 («no avises»)',
    vive: { archivo: 'shared/perfil/experiencia.ts', marca: 'export function experienciaParaElPerfilPublico' },
    puertas: [
      { archivo: 'server/routes/users.ts', marca: '...experienciaParaElPerfilPublico(user as any)' },
      { archivo: 'server/routes/users.ts', marca: 'router.get("/:id/curriculum", protect' },
      { archivo: 'server/routes/users.ts', marca: 'router.get("/:id/curriculum/enlace", protect' },
      { archivo: 'server/middleware/archivosPrivados.ts', marca: "case 'cv':" },
      { archivo: 'server/routes/privacy.ts', marca: 'await borrarCurriculum(' },
      { archivo: 'server/services/borrarUsuarioSinRastro.ts', marca: 'rutaDelCurriculum(' },
    ],
    pantallas: [
      { archivo: 'client/components/profile/ExperienciaDelPerfil.tsx', marca: 'export function InterruptorDeExperiencia' },
      { archivo: 'client/pages/ProfilePage.tsx', marca: 'engranaje-del-perfil' },
      { archivo: 'mobile/app/experiencia.tsx', marca: 'NOTA_PARA_SUBIR_EL_PDF' },
      { archivo: 'mobile/components/ExperienciaEnElPerfil.tsx', marca: 'export default function ExperienciaEnElPerfil' },
      { archivo: 'mobile/app/user/[id].tsx', marca: '<ExperienciaEnElPerfil' },
    ],
    pruebas: [
      'tests/experienciaDelPerfil.test.ts',
      'tests/integration/experienciaYTrabajosDelPerfil.test.ts',
      'mobile/__tests__/experienciaDelPerfil.test.ts',
      'mobile/__tests__/experienciaDelPerfilRender.test.tsx',
    ],
    pendiente: 'La app muestra y edita la experiencia y baja el currículum (por un enlace firmado de 10 minutos), pero el PDF se sube y se cambia solo desde la web: la app no tiene selector de archivos y sumar uno es una dependencia nativa nueva (se decide con el dueño).',
  },
  {
    id: 'trabajo-compartido-va-en-trabajados-y-etiquetado',
    regla:
      'La publicación de un trabajo que HIZO una persona no se lista en SUS «Publicaciones» del perfil: se ve en Trabajos → Trabajados de quien trabajó (también cuando la publicó quien contrató y lo etiquetó, si la persona no apagó «que me etiqueten») y en «Etiquetado» de la persona etiquetada. La publicación que hizo quien CONTRATÓ se queda en SUS «Publicaciones» (no es un trabajo suyo en «Trabajados»).',
    decidio: 'dueño, 2026-12-08 («en publicaciones muestra el trabajo realizado cuando esto debe estar en etiquetados y en trabajos > trabajado»); quien contrató la sigue viendo en las suyas: dueño, 2026-12-10',
    vive: { archivo: 'server/routes/posts.ts', marca: "req.query.sinTrabajos === '1'" },
    puertas: [
      { archivo: 'server/routes/posts.ts', marca: "req.query.sinTrabajos === '1'" },
      { archivo: 'server/routes/users.ts', marca: 'await trabajosDondeLoEtiquetaron(' },
      { archivo: 'server/services/etiquetasDePublicaciones.ts', marca: 'export async function trabajosDondeLoEtiquetaron' },
    ],
    pantallas: [{ archivo: 'client/pages/ProfilePage.tsx', marca: '&sinTrabajos=1' }],
    pruebas: ['tests/integration/experienciaYTrabajosDelPerfil.test.ts'],
  },
  {
    id: 'beneficio-de-lanzamiento',
    regla:
      'Las primeras personas que completan el registro y confirman el correo reciben un contrato libre de comisión una sola vez y un mes de PRO gratis (un DNI, un beneficio). Se usan a partir del fin de la beta: si el lugar se da en la beta, el mes de PRO empieza con el lanzamiento (un barrido corre el mes de quien lo recibió antes). Se cuenta SOLO en el aviso «Estás en la beta de DOAPP» (`BetaBanner`, `BetaNotice`), no en la portada. Historia: el 2026-12-08 el dueño pidió sacarlo de la portada; el 2026-12-09 un rediseño le dio una sección propia; el 2026-12-10 pidió dejar los dos primeros bloques nuevos y volver al diseño de antes, después «sacar Tu tranquilidad…, ¿Por qué no arreglarlo por WhatsApp? y Tu próxima solución…; lo demás sigue estando» (la ventaja de lanzamiento quedó) y, al ver «Primeras 2.000» ahí, «mostrarlo solo en "Estás en la beta de DOAPP"»: la sección se borró (recuperable en a11fe00).',
    decidio: 'dueño, 2026-11-06; cuándo se usa: dueño, 2026-12-08 y 2026-12-09; dónde se cuenta: dueño, 2026-12-08 y 2026-12-10 (solo en el aviso de la beta)',
    vive: { archivo: 'server/services/exencionDeComision.ts', marca: 'otorgarContratosLibres' },
    puertas: [
      { archivo: 'server/services/exencionDeComision.ts', marca: 'enElPeriodoSinCostoDelLanzamiento' },
      { archivo: 'server/jobs/vencerElProDeLanzamiento.ts', marca: 'export async function correrElProDeLanzamientoAlLanzamiento' },
    ],
    pantallas: [
      { archivo: 'client/components/BetaBanner.tsx', marca: 'beneficio-de-lanzamiento' },
      { archivo: 'client/components/BetaNotice.tsx', marca: 'PRIMEROS_USUARIOS_CON_CONTRATOS_LIBRES' },
      { archivo: 'mobile/app/(auth)/register.tsx', marca: 'a partir del fin de la beta' },
    ],
    pruebas: ['tests/integration/exencionDeComision.test.ts', 'tests/portadaTextos.test.ts', 'tests/contratosLibresSincronizados.test.ts'],
  },
  {
    id: 'etiquetado-publico',
    regla: 'Las publicaciones donde etiquetaron a una persona (y su trabajo) las ve cualquiera en su perfil; quien apagó «que me etiqueten» no se muestra en ninguna parte.',
    decidio: 'dueño, 2026-12-02',
    vive: { archivo: 'server/services/etiquetasDePublicaciones.ts', marca: 'puedeSerEtiquetado' },
    puertas: [{ archivo: 'server/routes/posts.ts', marca: '/etiquetado/:userId' }],
    pantallas: [
      { archivo: 'client/components/profile/EtiquetadoEnElPerfil.tsx', marca: '/api/posts/etiquetado/' },
      { archivo: 'mobile/components/EtiquetadoEnElPerfil.tsx', marca: 'traerEtiquetado' },
      { archivo: 'mobile/app/user/[id].tsx', marca: '<EtiquetadoEnElPerfil' },
    ],
    pruebas: ['tests/integration/etiquetadoEnElPerfil.test.ts', 'mobile/__tests__/perfilYPublicaciones.test.ts', 'mobile/__tests__/perfilYPublicacionesRender.test.tsx'],
  },
  {
    id: 'horario-publico-en-el-perfil',
    regla: 'El horario disponible se ve en el perfil solo si la persona lo hizo público; sale con los tramos válidos, de lunes a domingo y en hora de Argentina (nunca las excepciones ni sus motivos).',
    decidio: 'dueño, 2026-12-02',
    vive: { archivo: 'shared/perfil/horarioDisponible.ts', marca: 'horarioParaElPerfilPublico' },
    puertas: [{ archivo: 'server/routes/users.ts', marca: 'horarioParaElPerfilPublico' }],
    pantallas: [
      { archivo: 'client/components/profile/HorarioDisponible.tsx', marca: 'horarioPorDia' },
      { archivo: 'mobile/components/HorarioDisponible.tsx', marca: 'horarioPorDia' },
      { archivo: 'mobile/app/user/[id].tsx', marca: '<HorarioDisponible' },
    ],
    pruebas: ['tests/horarioDisponible.test.ts', 'tests/integration/horarioEnElPerfil.test.ts', 'mobile/__tests__/perfilYPublicacionesRender.test.tsx'],
  },
  {
    id: 'fotos-del-pedido-siempre-salen',
    regla: 'La publicación de un trabajo compartido enlaza el trabajo y muestra las fotos del pedido aparte de las del trabajo terminado; las del pedido salen siempre (aceptar el contrato es aceptar que se publiquen).',
    decidio: 'dueño, 2026-12-03',
    vive: { archivo: 'server/services/trabajoDeLaPublicacion.ts', marca: 'presentarTrabajos' },
    puertas: [{ archivo: 'server/routes/posts.ts', marca: 'presentarTrabajos' }],
    pantallas: [
      { archivo: 'client/components/user/TrabajoDeLaPublicacion.tsx', marca: 'Fotos del pedido' },
      { archivo: 'mobile/components/TrabajoDeLaPublicacion.tsx', marca: 'Fotos del pedido' },
      { archivo: 'mobile/app/blog/[id].tsx', marca: 'leerTrabajoRealizado' },
    ],
    pruebas: ['tests/integration/trabajoDeLaPublicacion.test.ts', 'mobile/__tests__/perfilYPublicaciones.test.ts', 'mobile/__tests__/perfilYPublicacionesRender.test.tsx'],
  },
  {
    id: 'promocion-se-mide-sin-personas',
    regla: 'La promoción del perfil se mide con contadores sin personas (vistas, clics, visitas, rebote, tiempo, mensajes); sin datos se dice qué falta y la propia tarjeta no suma nada.',
    decidio: 'dueño, 2026-12-04',
    vive: { archivo: 'shared/promocion/rendimiento.ts', marca: 'rendimientoDe' },
    puertas: [
      { archivo: 'server/services/visitaDePromocion.ts', marca: 'anotarVisitaDeLaTarjeta' },
      { archivo: 'server/services/rendimientoDePromociones.ts', marca: 'resumenDeMisPromociones' },
      { archivo: 'server/routes/profilePromotion.ts', marca: 'resumenDeMisPromociones' },
    ],
    pantallas: [
      { archivo: 'client/components/profile/ProfilePromotion.tsx', marca: 'ComoTeVa' },
      { archivo: 'mobile/components/ComoTeVa.tsx', marca: 'datosDelResumen' },
      { archivo: 'mobile/app/promocion.tsx', marca: 'traerMisPromociones' },
    ],
    pruebas: ['tests/promocionRendimiento.test.ts', 'tests/integration/rendimientoDePromociones.test.ts', 'mobile/__tests__/perfilYPublicaciones.test.ts', 'mobile/__tests__/perfilYPublicacionesRender.test.tsx'],
  },
  {
    id: 'ninguna-falla-en-silencio',
    regla: 'Toda llamada que falla se le dice a la persona; una tarea de fondo avisa con `fallaDeTarea`, nunca con `console.error` solo.',
    decidio: 'dueño, 2026-11-27',
    vive: { archivo: 'shared/errores/redDeErrores.ts', marca: 'DE_FONDO' },
    puertas: [],
    pantallas: [
      { archivo: 'client/utils/redDeErrores.ts', marca: 'redDeErrores' },
      { archivo: 'mobile/services/redDeErrores.ts', marca: 'redDeErrores' },
    ],
    pruebas: ['tests/nadaEnSilencio.test.ts'],
  },
  {
    id: 'regalo-de-la-encuesta-uso-unico',
    regla:
      'Quien termina la encuesta y deja su correo recibe UNA publicación libre de comisión, con un código de un solo uso (por enlace o escrito): un regalo por casilla (con sus variantes de Gmail), una sola vez por cuenta, solo con el correo confirmado; el correo se usa solo para mandarlo y se borra al canjear, vencer (90 días) o no poder enviarlo.',
    decidio: 'dueño, 2026-12-05',
    vive: { archivo: 'server/services/encuesta.ts', marca: 'export async function canjearRegalo' },
    puertas: [
      { archivo: 'server/routes/encuesta.ts', marca: '/regalo/canjear' },
      { archivo: 'server/services/encuesta.ts', marca: 'export async function emitirRegalo' },
      { archivo: 'server/services/encuesta.ts', marca: 'export async function limpiarRegalosViejos' },
      { archivo: 'server/index.ts', marca: 'limpiezaDeLaEncuesta' },
    ],
    pantallas: [
      { archivo: 'client/pages/Encuesta.tsx', marca: '/api/encuesta' },
      { archivo: 'client/pages/Regalo.tsx', marca: '/api/encuesta/regalo/canjear' },
      { archivo: 'shared/legal/privacy.es.ts', marca: 's1_6li3' },
    ],
    pruebas: ['tests/integration/encuesta.test.ts', 'tests/encuesta.test.ts'],
    pendiente:
      'Solo web: la app no tiene la encuesta ni el canje (se comparte por enlace). El regalo suma al contador de contratos libres, que durante la beta no se gasta (la comisión es 0%): se usa en el primer trabajo con comisión. No se avisó como cambio de políticas (participar es voluntario y con su propio consentimiento): si el dueño quiere avisarlo, entrada nueva en `shared/legal/cambiosDePoliticas.ts` + correo desde `/admin/correos`.',
  },
  {
    id: 'encuesta-anonima',
    regla: 'Las respuestas de la encuesta se guardan sin correo, nombre, dirección de internet ni hora (solo el día) y nada las une con el regalo; la pantalla valida con las mismas reglas que el servidor y el servidor descarta lo que no le tocaba a la persona.',
    decidio: 'dueño, 2026-12-05',
    vive: { archivo: 'shared/encuesta/preguntas.ts', marca: 'export function validarRespuestas' },
    puertas: [
      { archivo: 'server/routes/encuesta.ts', marca: 'guardarRespuestas' },
      { archivo: 'server/services/encuesta.ts', marca: 'export async function guardarRespuestas' },
    ],
    pantallas: [{ archivo: 'client/pages/Encuesta.tsx', marca: 'validarSeccion' }],
    pruebas: ['tests/integration/encuesta.test.ts', 'tests/encuesta.test.ts'],
  },
  {
    id: 'resultados-de-la-encuesta-solo-totales',
    regla:
      'Los resultados de la encuesta se leen en /admin/encuesta (solo el dueño y marketing) como TOTALES: sin correos ni personas, lo escrito a mano solo si se pide, y una pregunta que nadie contestó dice que no hay datos (nunca un cero inventado). El panel NO avisa «llegó una respuesta» en vivo (se cruzaría con el correo del regalo: la encuesta es anónima) y se actualiza con su sondeo. El enlace de la encuesta y su mensaje de invitación se ven en el pie de la web y, para copiar, en el panel.',
    decidio: 'dueño, 2026-12-05',
    vive: { archivo: 'server/services/resultadosDeEncuesta.ts', marca: 'export async function resultadosDeLaEncuesta' },
    puertas: [
      { archivo: 'server/routes/admin/encuesta.ts', marca: "requireRole('owner', 'marketing')" },
      { archivo: 'server/scripts/resumenDeEncuesta.ts', marca: 'resultadosDeLaEncuesta' },
    ],
    pantallas: [
      { archivo: 'client/pages/admin/AdminEncuesta.tsx', marca: 'textoDeLaInvitacion' },
      { archivo: 'client/components/app/Footer.tsx', marca: 'pie-encuesta' },
    ],
    pruebas: ['tests/integration/resultadosDeEncuesta.test.ts', 'tests/administracionEnVivo.test.ts'],
  },
  {
    id: 'comprobante-recibido-avisa-a-quien-pago',
    regla:
      'Al subir el comprobante de un pago, quien pagó recibe en DOAPP el aviso «Recibimos tu comprobante»: con el plazo y la indicación de esperar la confirmación de un administrador (antes solo se avisaba al equipo). El cartel de la pantalla de pago dice lo mismo, con el mismo plazo, y los carteles flotantes tienen el fondo SÓLIDO en modo oscuro.',
    decidio: 'dueño, 2026-12-05',
    vive: { archivo: 'shared/pagos/comprobanteRecibido.ts', marca: 'export function avisoDelComprobanteRecibido' },
    puertas: [{ archivo: 'server/routes/payments.ts', marca: 'avisoDelComprobanteRecibido(' }],
    pantallas: [
      { archivo: 'client/pages/JobPayment.tsx', marca: 'tiempoDeVerificacion(' },
      { archivo: 'client/components/ui/Toast.tsx', marca: 'dark:bg-green-950' },
    ],
    pruebas: ['tests/integration/avisoDelComprobanteYDelPagoPendiente.test.ts', 'tests/avisosFlotantesSolidos.test.ts'],
  },
  {
    id: 'publicacion-sin-pagar-se-recuerda-una-vez',
    regla:
      'Una publicación guardada que quedó sin pagar se recuerda UNA vez, en DOAPP, a las 3 horas de la última vez que se tocó (hasta 3 días): con el enlace para pagarla, o, si ya había elegido transferencia, diciendo que falta el comprobante. Una por persona por día, nada a quien todavía no puede pagar (correo sin confirmar) ni a quien apagó los avisos de pagos; cuenta para el tope semanal de avisos pero no lo espera.',
    decidio: 'dueño, 2026-12-05',
    vive: { archivo: 'server/jobs/avisoPublicacionSinPagar.ts', marca: 'export async function avisarPublicacionesSinPagar' },
    puertas: [
      { archivo: 'server/index.ts', marca: 'startAvisoPublicacionSinPagarJob()' },
      { archivo: 'shared/momentos/momentos.ts', marca: "'sin_pagar:'" },
    ],
    pantallas: [],
    pruebas: ['tests/integration/avisoDelComprobanteYDelPagoPendiente.test.ts', 'tests/integration/avisosConContexto.test.ts'],
  },
  {
    id: 'pago-con-saldo-se-distingue-y-dice-el-saldo',
    regla:
      'Un pago hecho con el SALDO de DOAPP se distingue de una transferencia y de Mercado Pago en todo el panel («Saldo», sin comprobante ni verificación, aprobado solo) y su historia dice cuánto saldo había ANTES de pagar, cuánto se descontó y cuánto quedó DESPUÉS. Sin el asiento del libro (datos viejos) lo dice: nunca inventa un saldo. Un pago con saldo nunca se rotula «Transferencia».',
    decidio: 'dueño, 2026-12-05',
    vive: { archivo: 'shared/pagos/saldoDelPago.ts', marca: 'export function emparejarSaldos' },
    puertas: [
      { archivo: 'server/services/saldoDelPago.ts', marca: 'export async function saldosDePagos' },
      { archivo: 'server/routes/admin/payments.ts', marca: 'saldosDePagos(' },
      { archivo: 'server/services/detalleDelPagoDeLaPublicacion.ts', marca: 'saldoDeUnPago(' },
    ],
    pantallas: [
      { archivo: 'client/pages/admin/PendingPayments.tsx', marca: 'SaldoDelPagoTarjeta' },
      { archivo: 'client/components/admin/PaymentProcessTimeline.tsx', marca: 'stepsConSaldo' },
      { archivo: 'client/components/jobs/DetallesDelPago.tsx', marca: 'dato-saldo-antes' },
      { archivo: 'client/components/jobs/ComprobantesDelPagoEquipo.tsx', marca: 'pagadoConSaldo' },
      { archivo: 'mobile/app/admin/payments.tsx', marca: 'item.pagadoConSaldo' },
    ],
    pruebas: ['tests/saldoDelPago.test.ts', 'tests/integration/pagoConSaldoEnElPanel.test.ts', 'tests/e2e-real/casos/pago-con-saldo-en-el-panel.spec.ts'],
    pendiente:
      'Un aumento de precio cubierto en parte con saldo y en parte por la pasarela figura en el panel de Pagos solo como de la pasarela (su descuento de saldo sí sale en «Mi saldo»). La app de usuario (`mobile/app/balance.tsx`) no muestra el saldo por movimiento.',
  },
  {
    id: 'el-contrato-se-ve-igual-en-todas-las-tarjetas',
    regla:
      'La pantalla del trabajo muestra el contrato en varios lugares (tarjeta lateral «Contrato del trabajo», aviso «Confirmar trabajo hecho» y «Estado del contrato» dentro del seguimiento) y TODOS dicen lo mismo, siempre: confirmar desde un lugar cambia los demás sin recargar y sin depender del tiempo real, y si el contrato cambia por otro lado el sondeo (20 s) actualiza todos. La pantalla pasa a la tarjeta de adentro una señal (`firma`) que cambia con cada novedad y la tarjeta le avisa a la pantalla lo que ve (`alVer`).',
    decidio: 'dueño, 2026-12-05',
    vive: { archivo: 'client/pages/ContractDetail.tsx', marca: 'firmaAnterior' },
    puertas: [
      { archivo: 'client/pages/JobDetail.tsx', marca: 'const handleConfirmWork' },
      { archivo: 'client/pages/JobDetail.tsx', marca: 'const handleConfirmarContratoDe' },
      { archivo: 'client/pages/JobDetail.tsx', marca: 'const handleConfirmarTodos' },
    ],
    pantallas: [
      { archivo: 'client/pages/JobDetail.tsx', marca: 'firma={`' },
      { archivo: 'client/pages/JobDetail.tsx', marca: 'alVer={(visto)' },
      { archivo: 'client/pages/ContractDetail.tsx', marca: 'alVerRef' },
    ],
    pruebas: ['tests/sincroniaDelContrato.test.ts', 'tests/e2e-real/casos/sincronia-del-contrato.spec.ts'],
    pendiente:
      'Las demás pantallas que muestran un contrato (Mis contratos, el chat) se actualizan por el aviso en vivo y su propia recarga; no tienen todavía una prueba como la de esta pantalla.',
  },
  {
    id: 'puntuacion-tardia-no-es-un-error',
    regla:
      'Guardar el progreso de una puntuación (`POST /api/reviews/post-work/draft`) cuando la persona YA la terminó no es un error: se contesta 200 con el código ALREADY_RATED, sin tocar lo terminado. Terminarla dos veces sí es 400 ALREADY_RATED. Toda validación que falla dice POR QUÉ (`message`), no solo la lista.',
    decidio: 'Claude, 2026-12-05 (por los 400 que vio el dueño en el navegador; a confirmar)',
    vive: { archivo: 'server/routes/reviews.ts', marca: 'esBorrador' },
    puertas: [
      { archivo: 'server/routes/reviews.ts', marca: '"/post-work/draft"' },
      { archivo: 'server/routes/reviews.ts', marca: '"/post-work",' },
    ],
    pantallas: [{ archivo: 'client/components/user/PostWorkRatingModal.tsx', marca: 'ALREADY_RATED' }],
    pruebas: ['tests/integration/puntuacionPostTrabajoPuertas.test.ts'],
  },
  {
    id: 'tope-de-pedidos-triple-en-staging',
    regla:
      'El tope general de pedidos por IP («Demasiadas solicitudes. Intenta nuevamente más tarde.», 500 cada 15 minutos en producción) vale el TRIPLE en staging (1500), por ahora. Los demás topes (ingreso, correos, códigos, formularios) no cambian.',
    decidio: 'dueño, 2026-12-05',
    vive: { archivo: 'server/middleware/security.ts', marca: 'export const topeSegunElEntorno' },
    puertas: [{ archivo: 'server/index.ts', marca: 'app.use("/api", apiLimiter)' }],
    pantallas: [],
    pruebas: ['tests/topesEnStaging.test.ts'],
    pendiente: 'Es temporal («por ahora»): cuando el dueño lo decida, poner MULTIPLICADOR_DE_TOPES_EN_STAGING en 1.',
  },
  {
    id: 'tarjeta-cuenta-lo-que-lista',
    regla:
      'Cada tarjeta de números cuenta con la MISMA regla que la lista que abre: «Resueltos» de tickets incluye los cerrados, un reclamo cancelado por acuerdo o retiro está resuelto, y en «Mis trabajos» un borrador sin pagar es «Pago pendiente» y las tarjetas siempre suman el total.',
    decidio: 'dueño, 2026-12-05',
    vive: { archivo: 'shared/tickets/estadosDelTicket.ts', marca: 'export function estadosDelFiltro' },
    puertas: [
      { archivo: 'server/routes/admin/tickets.ts', marca: 'estadosDelFiltro' },
      { archivo: 'server/routes/admin/disputes.ts', marca: 'condicionDeReclamosResueltos' },
      { archivo: 'server/services/disputeAnalytics.ts', marca: 'reclamoResuelto' },
    ],
    pantallas: [
      { archivo: 'client/pages/admin/Tickets.tsx', marca: 'resumenDeTickets' },
      { archivo: 'client/pages/HelpPage.tsx', marca: 'estadosDelFiltro' },
      { archivo: 'client/pages/MyDisputes.tsx', marca: 'reclamoResuelto' },
      { archivo: 'client/pages/MyJobsScreen.tsx', marca: 'contarMisTrabajos' },
    ],
    pruebas: ['tests/pedidosDelCincoDeDiciembre.test.ts', 'tests/integration/pedidosDelCincoDeDiciembreServidor.test.ts'],
  },
  {
    id: 'pedido-de-comprobante-por-el-chat',
    regla:
      'Cuando el equipo pide un comprobante por el chat, el mensaje trae un cuadro para adjuntar el archivo y lo manda al pago correcto: solo el equipo puede pedirlo, solo a quien pagó y solo si el pago todavía admite comprobante; un pago ya aprobado no recibe otro.',
    decidio: 'dueño, 2026-12-05',
    vive: { archivo: 'server/services/pedidoDeComprobanteEnElChat.ts', marca: 'export async function validarPedidoDeComprobante' },
    puertas: [
      { archivo: 'server/routes/chat.ts', marca: 'validarPedidoDeComprobante' },
      { archivo: 'server/routes/payments.ts', marca: 'PAGO_YA_PROCESADO' },
    ],
    pantallas: [
      { archivo: 'client/components/chat/PedidoDeComprobante.tsx', marca: 'pedido-comprobante-archivo' },
      { archivo: 'client/pages/MessagesScreen.tsx', marca: 'esPedidoDeComprobante' },
    ],
    pruebas: ['tests/pedidosDelCincoDeDiciembre.test.ts', 'tests/integration/pedidosDelCincoDeDiciembreServidor.test.ts'],
    pendiente: 'Solo web: la app no tiene dónde subir un comprobante de transferencia (se hace en la pantalla de pago de la web).',
  },
  {
    id: 'mensaje-del-equipo-con-etiqueta',
    regla: 'Todo mensaje que escribe una persona del equipo lleva su etiqueta («Admin DOAPP» o «Soporte DOAPP») en cada chat donde se lee, para que nadie lo confunda con otro usuario.',
    decidio: 'dueño, 2026-12-05',
    vive: { archivo: 'shared/chat/remitente.ts', marca: 'export function presentacionDelRemitente' },
    puertas: [],
    pantallas: [
      { archivo: 'client/pages/MessagesScreen.tsx', marca: 'presentacionDelRemitente' },
      { archivo: 'mobile/app/chat/[id].tsx', marca: 'presentacionDelRemitente' },
    ],
    pruebas: ['tests/pedidosDelCincoDeDiciembre.test.ts'],
  },
  {
    id: 'cobro-no-instantaneo-se-avisa-antes',
    regla: 'Antes de postularse o aceptar un contrato, quien va a trabajar lee que su pago no llega al instante y por qué (liberación y plazo para reclamar), con los plazos que salen de las políticas.',
    decidio: 'dueño, 2026-12-05',
    vive: { archivo: 'shared/pagos/cobroEnEspera.ts', marca: 'AVISO_DEL_COBRO_PARA_QUIEN_TRABAJA' },
    puertas: [],
    pantallas: [
      { archivo: 'client/pages/JobApplicationSummary.tsx', marca: 'aviso-del-cobro' },
      { archivo: 'client/pages/ContractDetail.tsx', marca: 'aviso-del-cobro' },
      { archivo: 'mobile/app/job/apply/[id].tsx', marca: 'aviso-del-cobro' },
    ],
    pruebas: ['tests/pedidosDelCincoDeDiciembre.test.ts'],
  },
  {
    id: 'cbu-en-claro-en-el-panel-de-pagos',
    regla:
      'En «Pagos a trabajadores» el equipo ve el CBU completo (si no, no puede transferir); en los listados de pagados y en el balance de la empresa solo los últimos 4 dígitos. Adelantar un pago en retención pide un motivo escrito de al menos 15 caracteres, y un cuadro explica por qué un contrato no aparece en la lista.',
    decidio: 'dueño, 2026-12-05',
    vive: { archivo: 'server/utils/encryption.ts', marca: 'export function cbuEnClaro' },
    puertas: [
      { archivo: 'server/routes/admin/pendingPayments.ts', marca: 'cbuEnClaro' },
      { archivo: 'server/routes/admin/pendingPayments.ts', marca: 'PAYOUT_EN_RETENCION' },
      { archivo: 'server/routes/admin/companyBalance.ts', marca: 'cbuEnClaro' },
      { archivo: 'server/services/pagosAlTrabajador.ts', marca: 'export async function explicarPagoAlTrabajador' },
    ],
    pantallas: [
      { archivo: 'client/pages/admin/PendingPayments.tsx', marca: 'adelantar-pago' },
      { archivo: 'client/components/admin/PorQueNoEstaEnPagos.tsx', marca: '/api/admin/pending-payments/explicar/' },
    ],
    pruebas: ['tests/pedidosDelCincoDeDiciembre.test.ts', 'tests/integration/pedidosDelCincoDeDiciembreServidor.test.ts'],
  },
];

/** Las reglas con algo anotado como pendiente: lo que el dueño todavía tiene que decidir o lo que falta cerrar. */
export const reglasConPendientes = (): ReglaDeNegocio[] => INVENTARIO_DE_REGLAS.filter((r) => !!r.pendiente);

/** El inventario como texto para leer de corrido (lo imprime `server/scripts/inventarioDeReglas.ts`). */
export function inventarioComoTexto(reglas: ReglaDeNegocio[] = INVENTARIO_DE_REGLAS): string {
  return reglas
    .map((r) =>
      [
        `■ ${r.regla}`,
        `   id: ${r.id} · decidió: ${r.decidio}`,
        `   escrita en: ${r.vive.archivo}`,
        `   puertas: ${r.puertas.length ? r.puertas.map((p) => p.archivo).join(', ') : '(ninguna del servidor)'}`,
        `   pantallas: ${r.pantallas.length ? r.pantallas.map((p) => p.archivo).join(', ') : '(ninguna)'}`,
        `   pruebas: ${r.pruebas.join(', ')}`,
        ...(r.pendiente ? [`   ⚠ pendiente: ${r.pendiente}`] : []),
      ].join('\n'),
    )
    .join('\n\n');
}
