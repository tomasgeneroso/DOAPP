import { Link } from "react-router-dom";
import { useTranslation, Trans } from 'react-i18next';
import { Helmet } from "react-helmet-async";
import { ArrowLeft, Home, Shield } from "lucide-react";

export default function PrivacyPolicy() {
  const { t } = useTranslation();
  return (
    <>
      <Helmet>
        <title>{t('privacy.metaTitle', 'Política de Privacidad - DOAPP')}</title>
        <meta
          name="description"
          content={t('privacy.metaDescription', 'Política de privacidad y protección de datos de DOAPP')}
        />
      </Helmet>
      <div className="min-h-screen bg-slate-50 dark:bg-slate-900">
        <div className="container mx-auto px-4 py-8 max-w-4xl">
          {/* Navegación */}
          <div className="flex items-center justify-between mb-8">
            <Link
              to="/"
              className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors"
            >
              <ArrowLeft className="h-4 w-4" />
              {t('privacy.back', 'Volver')}
            </Link>
            <Link
              to="/"
              className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors"
            >
              <Home className="h-4 w-4" />
              {t('privacy.home', 'Inicio')}
            </Link>
          </div>

          {/* Contenido */}
          <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-lg p-8 md:p-12">
            <div className="flex items-center gap-3 mb-6">
              <Shield className="h-8 w-8 text-sky-600" />
              <h1 className="text-3xl md:text-4xl font-bold text-slate-900 dark:text-white">
                {t('privacy.title', 'Política de Privacidad')}
              </h1>
            </div>

            <p className="text-sm text-slate-500 dark:text-slate-400 mb-8">
              {t('privacy.lastUpdated', 'Última actualización: 10 de Diciembre de 2026')}
            </p>

            <div className="prose prose-slate dark:prose-invert max-w-none">
              <section className="mb-8">
                <h2 className="text-2xl font-semibold text-slate-900 dark:text-white mb-4">
                  {t('privacy.s1Title', '1. Información que Recopilamos')}
                </h2>
                <p className="text-slate-600 dark:text-slate-300 mb-4">
                  {t('privacy.s1p', 'En DOAPP, recopilamos diferentes tipos de información para brindarte un mejor servicio:')}
                </p>

                <h3 className="text-xl font-semibold text-slate-900 dark:text-white mb-3">
                  {t('privacy.s1_1Title', '1.1 Información de Registro')}
                </h3>
                <ul className="list-disc list-inside text-slate-600 dark:text-slate-300 mb-4 space-y-2">
                  <li>{t('privacy.s1_1li1', 'Nombre completo y datos de contacto')}</li>
                  <li>{t('privacy.s1_1li2', 'Correo electrónico y número de teléfono')}</li>
                  <li>{t('privacy.s1_1li3', 'Información de perfil profesional')}</li>
                  <li>{t('privacy.s1_1li4', 'Fotografía de perfil (opcional)')}</li>
                </ul>

                <h3 className="text-xl font-semibold text-slate-900 dark:text-white mb-3">
                  {t('privacy.s1_2Title', '1.2 Información Financiera')}
                </h3>
                <ul className="list-disc list-inside text-slate-600 dark:text-slate-300 mb-4 space-y-2">
                  <li>{t('privacy.s1_2li1', 'Datos bancarios para transferencias (CBU/CVU)')}</li>
                  <li>{t('privacy.s1_2li2', 'Información de pagos procesada a través de MercadoPago')}</li>
                  <li>{t('privacy.s1_2li3', 'Historial de transacciones en la plataforma')}</li>
                </ul>

                <h3 className="text-xl font-semibold text-slate-900 dark:text-white mb-3">
                  {t('privacy.s1_3Title', '1.3 Información de Uso')}
                </h3>
                <ul className="list-disc list-inside text-slate-600 dark:text-slate-300 mb-4 space-y-2">
                  <li>{t('privacy.s1_3li1', 'Contratos publicados y completados')}</li>
                  <li>{t('privacy.s1_3li2', 'Mensajes y comunicaciones en la plataforma')}</li>
                  <li>{t('privacy.s1_3li3', 'Calificaciones y reseñas')}</li>
                  <li>{t('privacy.s1_3li4', 'Actividad de navegación y preferencias')}</li>
                </ul>

                <h3 className="text-xl font-semibold text-slate-900 dark:text-white mb-3">
                  {t('privacy.s1_4Title', '1.4 Matrícula Profesional (opcional)')}
                </h3>
                <ul className="list-disc list-inside text-slate-600 dark:text-slate-300 mb-4 space-y-2">
                  <li>{t('privacy.s1_4li1', 'Número de matrícula, que declarás vos')}</li>
                  <li>{t('privacy.s1_4li2', 'Hasta dos archivos de la matrícula (frente y reverso, si corresponde)')}</li>
                  <li>{t('privacy.s1_4li3', 'DOAPP no verifica la matrícula: se basa en tu buena fe. El usuario que te contrata puede verificarla por sus propios medios una vez que ambos están vinculados en un contrato')}</li>
                </ul>

                <h3 className="text-xl font-semibold text-slate-900 dark:text-white mb-3">
                  {t('privacy.s1_5Title', '1.5 Registro de Uso')}
                </h3>
                <ul className="list-disc list-inside text-slate-600 dark:text-slate-300 mb-4 space-y-2">
                  <li>{t('privacy.s1_5li1', 'Qué días usás DOAPP, cuántas visitas hacés, cuánto duran y si entrás por la web, por Android o por iOS')}</li>
                  <li>{t('privacy.s1_5li2', 'Lo medimos nosotros y no lo compartimos con terceros. Este registro no guarda qué pantallas mirás ni tu dirección de internet (lo que escribís en el buscador se explica en 1.8). Sirve para saber si DOAPP funciona y mejorarlo; quienes lo analizan ven totales')}</li>
                  <li>{t('privacy.s1_5li3', 'Se borra a los 400 días (unos 13 meses), y antes si pedís la eliminación de tu cuenta. Además contamos, sin identificar a nadie, las descargas de la app y las veces que se abre por primera vez')}</li>
                  <li>{t('privacy.s1_5li4', 'Si pagaste días de promoción de tu perfil, contamos por cada día, sin identificar a nadie, cuántas veces se mostró tu tarjeta, cuántas veces se tocó y, de quienes entraron a tu perfil desde ahí, cuánto tiempo se quedaron, si se fueron enseguida y si te escribieron. Son solo totales: vos y nuestro equipo ven esos totales para saber si la promoción sirve, nunca quién fue cada visita')}</li>
                </ul>

                <h3 className="text-xl font-semibold text-slate-900 dark:text-white mb-3">
                  {t('privacy.s1_6Title', '1.6 Encuesta de Mercado')}
                </h3>
                <ul className="list-disc list-inside text-slate-600 dark:text-slate-300 mb-4 space-y-2">
                  <li>{t('privacy.s1_6li1', 'Si contestás nuestra encuesta (no hace falta tener cuenta), guardamos tus respuestas sin tu nombre, sin tu correo, sin tu dirección de internet y sin la hora: solo el día en que se contestaron. No podemos saber quién respondió qué. Las analizamos como totales, para decidir qué construir. Es voluntaria y solo para mayores de 18 años')}</li>
                  <li>{t('privacy.s1_6li2', 'El correo del último paso es opcional y lo usamos únicamente para enviarte el regalo (una publicación libre de comisión, con un código de un solo uso). Se guarda aparte de tus respuestas y sin unirse a ellas, no te anota en ninguna lista de correos y no se comparte con nadie, salvo con el servicio que envía los correos de DOAPP')}</li>
                  <li>{t('privacy.s1_6li3', 'El correo se borra cuando canjeás el regalo, cuando vence (a los 90 días) o, si no pudimos enviártelo, a los pocos días. Durante 400 días (unos 13 meses) conservamos solo una huella del correo y otra del código, que no permiten volver a leerlos, para no enviar dos regalos a la misma casilla y para que el código sirva una sola vez')}</li>
                  <li>{t('privacy.s1_6li4', 'Cuando canjeás el regalo con tu cuenta, anotamos qué cuenta lo canjeó y cuándo: es lo que hace que sea de un solo uso y lo que nos permite revisarlo si hubiera un problema')}</li>
                </ul>

                <h3 className="text-xl font-semibold text-slate-900 dark:text-white mb-3">
                  {t('privacy.s1_7Title', '1.7 Experiencia y Currículum (opcional)')}
                </h3>
                <ul className="list-disc list-inside text-slate-600 dark:text-slate-300 mb-4 space-y-2">
                  <li>{t('privacy.s1_7li1', 'Si encendés la sección desde el engranaje de tu perfil, guardamos los puestos que cargues (qué hacías, dónde, desde y hasta cuándo, y una descripción) y, si lo subís, tu currículum en PDF (hasta 5 MB). La sección nace apagada y es voluntaria')}</li>
                  <li>{t('privacy.s1_7li2', 'Con la sección encendida, tu experiencia se ve en tu perfil público y tu currículum lo puede descargar cualquier persona con cuenta en DOAPP que mire tu perfil (sin cuenta no se descarga). Antes de subirlo, sacale lo que no quieras mostrar, como tu DNI, tu dirección o tu teléfono. Lo guardamos en una carpeta privada, no lo usamos para otra cosa y no lo compartimos con terceros')}</li>
                  <li>{t('privacy.s1_7li3', 'Apagar la sección la oculta en el momento y queda guardada para cuando la vuelvas a encender. Quitar el currículum lo borra de DOAPP, y si pedís la eliminación de tu cuenta se borran la experiencia y el currículum. Tu experiencia y la fecha en que subiste el currículum salen en «descargar mis datos». Una copia que otra persona ya descargó queda en su poder y DOAPP no puede borrarla')}</li>
                </ul>

                <h3 className="text-xl font-semibold text-slate-900 dark:text-white mb-3">
                  {t('privacy.s1_8Title', '1.8 Búsquedas')}
                </h3>
                <ul className="list-disc list-inside text-slate-600 dark:text-slate-300 mb-4 space-y-2">
                  <li>{t('privacy.s1_8li1', 'Cuando buscás en DOAPP (trabajos o perfiles) y tocás «Buscar» o Enter, guardamos el texto que escribiste, el día y cuántas veces se buscó lo mismo y cuántas no encontró nada. No guardamos quién lo escribió, ni tu cuenta, ni tu dirección de internet, ni la hora: no podemos saber quién buscó qué. Lo que se va escribiendo letra por letra antes de tocar «Buscar» no se guarda')}</li>
                  <li>{t('privacy.s1_8li2', 'Sirve para saber qué se pide y no hay (por ejemplo, un oficio que falta) y para mejorar los resultados. Quienes lo ven en nuestro equipo (el dueño y marketing) ven la lista del texto con sus totales. No lo compartimos con terceros. Se borra a los 400 días (unos 13 meses)')}</li>
                  <li>{t('privacy.s1_8li3', 'Como el texto lo escribís vos, podría ser un nombre: no escribas datos que no quieras que se guarden. No guardamos los textos que parecen un correo, una dirección web, un teléfono o un número de documento. Si en la búsqueda de perfiles elegís «Cerca de mí», o ordenás los trabajos por cercanía, usamos tu ubicación aproximada (redondeada a unos 1.000 metros) solo para ordenar esa lista: no la guardamos. En la app, el teléfono te pide el permiso de ubicación recién cuando tocás una de esas opciones, y solo la usamos en ese momento')}</li>
                </ul>

                <h3 className="text-xl font-semibold text-slate-900 dark:text-white mb-3">
                  {t('privacy.s1_9Title', '1.9 Sugerencias e invitaciones')}
                </h3>
                <ul className="list-disc list-inside text-slate-600 dark:text-slate-300 mb-4 space-y-2">
                  <li>{t('privacy.s1_9li1', 'Cuando publicás un trabajo, te mostramos personas que podrían hacerlo: quienes eligieron ese rubro y trabajan cerca. Para ordenarlas comparamos la ubicación del trabajo con la ubicación aproximada que cada persona cargó en su perfil (redondeada a unos 1.000 metros). Nunca mostramos esa ubicación ni la distancia: solo etiquetas como «Cerca del trabajo». Las cuentas con membresía PRO aparecen unos puestos antes y llevan su insignia; pagar la promoción de un perfil no da lugar en estas listas')}</li>
                  <li>{t('privacy.s1_9li2', 'Si buscás trabajo, te sugerimos trabajos según los rubros que elegiste en tu perfil y la cercanía: usamos la ubicación que compartís o agregás y, si no compartís ninguna, la dirección aproximada de tu perfil (la que ya cargaste). No guardamos la ubicación que compartís. Algunos trabajos sugeridos son de cuentas con membresía PRO y llevan su insignia')}</li>
                  <li>{t('privacy.s1_9li3', 'Si invitás a una persona a postularse, guardamos a qué trabajo, a quién y cuándo la invitaste, y le mandamos un aviso dentro de DOAPP con tu nombre y el título del trabajo. La persona puede ignorarlo: invitar no la elige ni la contrata. La invitación se borra cuando se borra el trabajo o cualquiera de las dos cuentas. Para evitar los mensajes no deseados hay topes: una persona recibe hasta 5 invitaciones por día y quien invita puede mandar hasta 20 por día')}</li>
                </ul>
              </section>

              <section className="mb-8">
                <h2 className="text-2xl font-semibold text-slate-900 dark:text-white mb-4">
                  {t('privacy.s2Title', '2. Cómo Utilizamos tu Información')}
                </h2>
                <p className="text-slate-600 dark:text-slate-300 mb-4">
                  {t('privacy.s2p', 'Utilizamos la información recopilada para:')}
                </p>
                <ul className="list-disc list-inside text-slate-600 dark:text-slate-300 mb-4 space-y-2">
                  <li>{t('privacy.s2li1', 'Proporcionar y mejorar nuestros servicios')}</li>
                  <li>{t('privacy.s2li2', 'Procesar pagos y transacciones de manera segura')}</li>
                  <li>{t('privacy.s2li3', 'Verificar la identidad de los usuarios')}</li>
                  <li>{t('privacy.s2li4', 'Detectar y prevenir fraudes')}</li>
                  <li>{t('privacy.s2li5', 'Enviar notificaciones importantes sobre tu cuenta')}</li>
                  <li>{t('privacy.s2li6', 'Personalizar tu experiencia en la plataforma')}</li>
                  <li>{t('privacy.s2li7', 'Cumplir con obligaciones legales y regulatorias')}</li>
                </ul>
              </section>

              <section className="mb-8">
                <h2 className="text-2xl font-semibold text-slate-900 dark:text-white mb-4">
                  {t('privacy.s3Title', '3. Compartir Información')}
                </h2>
                <p className="text-slate-600 dark:text-slate-300 mb-4">
                  {t('privacy.s3p', 'No vendemos tu información personal. Compartimos información solo en los siguientes casos:')}
                </p>
                <ul className="list-disc list-inside text-slate-600 dark:text-slate-300 mb-4 space-y-2">
                  <li><Trans i18nKey="privacy.s3li1" components={{ b: <strong /> }} defaults="<b>Con otros usuarios:</b> Tu perfil público, calificaciones y portfolio son visibles para otros usuarios" /></li>
                  <li><Trans i18nKey="privacy.s3li2" components={{ b: <strong /> }} defaults="<b>Proveedores de servicios:</b> MercadoPago para procesamiento de pagos, servicios de email, etc." /></li>
                  <li><Trans i18nKey="privacy.s3li5" components={{ b: <strong /> }} defaults="<b>Verificación de identidad:</b> Didit (didit.me) actúa como encargado del tratamiento para verificar tu identidad. Le transmitimos las imágenes de tu documento y de tu rostro, junto con los datos biométricos derivados necesarios para la prueba de vida, con la única finalidad de comprobar que sos vos y prevenir el fraude. No utilizamos esos datos para ningún otro fin ni los cedemos a terceros." /></li>
                  <li><Trans i18nKey="privacy.s3li3" components={{ b: <strong /> }} defaults="<b>Cumplimiento legal:</b> Cuando sea requerido por ley o para proteger nuestros derechos" /></li>
                  <li><Trans i18nKey="privacy.s3li4" components={{ b: <strong /> }} defaults="<b>Transferencias empresariales:</b> En caso de fusión, venta o reorganización" /></li>
                  <li><Trans i18nKey="privacy.s3li6" components={{ b: <strong /> }} defaults="<b>Matrícula profesional:</b> el número que declarás puede verse en tu perfil y en tus propuestas. Los archivos de la matrícula solo los ve el personal autorizado de administración y, una vez que ambas partes están vinculadas en un contrato, el usuario contratante, para que pueda verificarla" /></li>
                  <li><Trans i18nKey="privacy.s3li7" components={{ b: <strong /> }} defaults="<b>Mapas y búsqueda de direcciones:</b> cuando escribís una dirección o una zona, o abrís un mapa, tu navegador o la app consulta a servicios de terceros para sugerir lugares y dibujar el mapa: Photon (de komoot, para buscar lugares), OpenStreetMap (las imágenes de los mapas), Georef (datos.gob.ar, del Estado argentino) y, en el buscador de la web, Mapbox. Cada uno de esos servicios recibe tu dirección de internet (IP), el texto o las coordenadas que consultás y, si dibuja un mapa, la zona que mirás, y se rige por su propia política de privacidad. Cuando Photon no responde, la consulta pasa por nuestros servidores a LocationIQ (locationiq.com), que se rige por su propia política de privacidad y recibe solo el texto o las coordenadas que consultás, sin tu dirección de internet. A ninguno le enviamos tu nombre, tu correo ni ningún otro dato de tu cuenta" /></li>
                  <li><Trans i18nKey="privacy.s3li8" components={{ b: <strong /> }} defaults="<b>Antes y después:</b> al aceptar un contrato aceptás que las fotos del trabajo se publiquen en DOAPP, en el perfil de quien las publica (Términos, punto 6.8). Quien trabajó puede mostrar en su perfil el trabajo que hizo, aunque la otra parte haya retirado una publicación anterior. Quien contrató puede retirar las de su propio perfil, y quien trabajó, cualquiera. Si muestran personas o datos personales, podés pedir a soporte que se retiren. Al retirarse se borran la publicación y las copias de las fotos. En los contratos anteriores a esa cláusula se publican solo si lo aceptan las dos partes" /></li>
                </ul>
                <h3 className="text-lg font-semibold text-slate-900 dark:text-white mt-6 mb-2">
                  {t('privacy.s3intlTitle', 'Transferencia internacional de datos')}
                </h3>
                <p className="text-slate-600 dark:text-slate-300 mb-4">
                  {t('privacy.s3intl', 'Algunos de los proveedores mencionados procesan y almacenan información fuera de la República Argentina. En particular, la verificación de identidad y las imágenes asociadas son tratadas por Didit en servidores ubicados en el exterior. Conforme al artículo 12 de la Ley 25.326 de Protección de los Datos Personales, al iniciar la verificación de identidad prestás tu consentimiento expreso para dicha transferencia internacional, que se realiza únicamente con la finalidad descripta y bajo obligaciones contractuales de confidencialidad y seguridad. Podés revocar tu consentimiento en cualquier momento escribiéndonos, teniendo en cuenta que sin verificación de identidad no es posible operar en la Plataforma.')}
                </p>
              </section>

              <section className="mb-8">
                <h2 className="text-2xl font-semibold text-slate-900 dark:text-white mb-4">
                  {t('privacy.s4Title', '4. Seguridad de Datos')}
                </h2>
                <p className="text-slate-600 dark:text-slate-300 mb-4">
                  {t('privacy.s4p', 'Implementamos medidas de seguridad para proteger tu información:')}
                </p>
                <ul className="list-disc list-inside text-slate-600 dark:text-slate-300 mb-4 space-y-2">
                  <li>{t('privacy.s4li1', 'Cifrado de datos sensibles (contraseñas, información bancaria)')}</li>
                  <li>{t('privacy.s4li2', 'Autenticación de dos factores (2FA) disponible')}</li>
                  <li>{t('privacy.s4li3', 'Conexiones seguras mediante HTTPS/SSL')}</li>
                  <li>{t('privacy.s4li4', 'Monitoreo continuo de seguridad')}</li>
                  <li>{t('privacy.s4li5', 'Acceso restringido a información personal')}</li>
                  <li>{t('privacy.s4li6', 'Cifrado de la matrícula profesional (número y archivos) en el almacenamiento, con acceso restringido')}</li>
                </ul>
              </section>

              <section className="mb-8">
                <h2 className="text-2xl font-semibold text-slate-900 dark:text-white mb-4">
                  {t('privacy.s5Title', '5. Tus Derechos')}
                </h2>
                <p className="text-slate-600 dark:text-slate-300 mb-4">
                  {t('privacy.s5p', 'Conforme a la Ley de Protección de Datos Personales de Argentina (Ley 25.326), tienes derecho a:')}
                </p>
                <ul className="list-disc list-inside text-slate-600 dark:text-slate-300 mb-4 space-y-2">
                  <li><Trans i18nKey="privacy.s5li1" components={{ b: <strong /> }} defaults="<b>Acceso:</b> Solicitar una copia de tu información personal" /></li>
                  <li><Trans i18nKey="privacy.s5li2" components={{ b: <strong /> }} defaults="<b>Rectificación:</b> Corregir información inexacta o incompleta" /></li>
                  <li><Trans i18nKey="privacy.s5li3" components={{ b: <strong /> }} defaults="<b>Supresión:</b> Solicitar la eliminación de tu información (sujeto a limitaciones legales)" /></li>
                  <li><Trans i18nKey="privacy.s5li4" components={{ b: <strong /> }} defaults="<b>Oposición:</b> Oponerte al procesamiento de tus datos para ciertos fines" /></li>
                  <li><Trans i18nKey="privacy.s5li5" components={{ b: <strong /> }} defaults="<b>Portabilidad:</b> Recibir tus datos en un formato estructurado y transferible" /></li>
                </ul>
                <p className="text-slate-600 dark:text-slate-300 mb-4">
                  {t('privacy.s5contact', 'Para ejercer estos derechos, contáctanos en support@doapparg.com')}
                </p>
              </section>

              <section className="mb-8">
                <h2 className="text-2xl font-semibold text-slate-900 dark:text-white mb-4">
                  {t('privacy.s6Title', '6. Cookies y Tecnologías Similares')}
                </h2>
                <p className="text-slate-600 dark:text-slate-300 mb-4">
                  {t('privacy.s6p', 'Utilizamos cookies y tecnologías similares para:')}
                </p>
                <ul className="list-disc list-inside text-slate-600 dark:text-slate-300 mb-4 space-y-2">
                  <li>{t('privacy.s6li1', 'Mantener tu sesión iniciada')}</li>
                  <li>{t('privacy.s6li2', 'Recordar tus preferencias (idioma, tema)')}</li>
                  <li>{t('privacy.s6li3', 'Analizar el uso de la plataforma con Google Analytics, solo si lo aceptás en el cartel de cookies')}</li>
                  <li>{t('privacy.s6li4', 'Mejorar el rendimiento del sitio')}</li>
                </ul>
                <p className="text-slate-600 dark:text-slate-300 mb-4">
                  <Trans i18nKey="privacy.s6more" components={{ lnk: <Link to="/legal/cookies" className="text-sky-600 hover:text-sky-700 font-medium" /> }} defaults="Para más información, consulta nuestra <lnk>Política de Cookies</lnk>." />
                </p>
              </section>

              <section className="mb-8">
                <h2 className="text-2xl font-semibold text-slate-900 dark:text-white mb-4">
                  {t('privacy.s7Title', '7. Retención de Datos')}
                </h2>
                <p className="text-slate-600 dark:text-slate-300 mb-4">
                  {t('privacy.s7p', 'Conservamos tu información personal mientras:')}
                </p>
                <ul className="list-disc list-inside text-slate-600 dark:text-slate-300 mb-4 space-y-2">
                  <li>{t('privacy.s7li1', 'Tu cuenta esté activa')}</li>
                  <li>{t('privacy.s7li2', 'Sea necesaria para proporcionar servicios')}</li>
                  <li>{t('privacy.s7li3', 'Tengamos obligaciones legales de conservarla')}</li>
                  <li>{t('privacy.s7li4', 'Sea necesaria para resolver disputas')}</li>
                </ul>
                <p className="text-slate-600 dark:text-slate-300 mb-4">
                  {t('privacy.s7note', 'Tras eliminar tu cuenta, conservaremos cierta información según lo requiera la ley (registros contables, historial de transacciones para auditorías).')}
                </p>
              </section>

              <section className="mb-8">
                <h2 className="text-2xl font-semibold text-slate-900 dark:text-white mb-4">
                  {t('privacy.s8Title', '8. Menores de Edad')}
                </h2>
                <p className="text-slate-600 dark:text-slate-300 mb-4">
                  {t('privacy.s8p', 'DOAPP no está dirigida a menores de 18 años. No recopilamos intencionalmente información de menores. Si descubrimos que hemos recopilado información de un menor, la eliminaremos inmediatamente.')}
                </p>
              </section>

              <section className="mb-8">
                <h2 className="text-2xl font-semibold text-slate-900 dark:text-white mb-4">
                  {t('privacy.s9Title', '9. Cambios a esta Política')}
                </h2>
                <p className="text-slate-600 dark:text-slate-300 mb-4">
                  {t('privacy.s9p', 'Podemos actualizar esta política periódicamente. Te notificaremos sobre cambios significativos mediante:')}
                </p>
                <ul className="list-disc list-inside text-slate-600 dark:text-slate-300 mb-4 space-y-2">
                  <li>{t('privacy.s9li1', 'Un aviso destacado en la plataforma')}</li>
                  <li>{t('privacy.s9li2', 'Notificación por correo electrónico')}</li>
                  <li>{t('privacy.s9li3', 'Actualización de la fecha "Última actualización" al inicio de este documento')}</li>
                </ul>
              </section>

              <section className="mb-8">
                <h2 className="text-2xl font-semibold text-slate-900 dark:text-white mb-4">
                  {t('privacy.s10Title', '10. Contacto')}
                </h2>
                <p className="text-slate-600 dark:text-slate-300 mb-4">
                  {t('privacy.s10p', 'Para preguntas sobre esta política de privacidad o el manejo de tus datos:')}
                </p>
                <ul className="text-slate-600 dark:text-slate-300 space-y-2">
                  <li><Trans i18nKey="privacy.emailLine" components={{ b: <strong /> }} defaults="<b>Email:</b> support@doapparg.com" /></li>
                  <li><Trans i18nKey="privacy.dpoLine" components={{ b: <strong /> }} defaults="<b>Responsable de Protección de Datos:</b> support@doapparg.com" /></li>
                  <li><Trans i18nKey="privacy.addressLine" components={{ b: <strong /> }} defaults="<b>Dirección:</b> Buenos Aires, Argentina" /></li>
                </ul>
                <p className="text-slate-600 dark:text-slate-300 mt-4">
                  {t('privacy.s10note', 'También puedes presentar una queja ante la Agencia de Acceso a la Información Pública (AAIP) de Argentina.')}
                </p>
              </section>

              <div className="mt-12 p-6 bg-sky-50 dark:bg-sky-900/20 border-l-4 border-sky-500 rounded-r-lg">
                <p className="text-sm text-sky-900 dark:text-sky-100">
                  <Trans i18nKey="privacy.commitment" components={{ b: <strong /> }} defaults="<b>Compromiso de privacidad:</b> En DOAPP valoramos tu privacidad y nos comprometemos a proteger tu información personal. Si tienes alguna pregunta o inquietud, no dudes en contactarnos." />
                </p>
              </div>
            </div>
          </div>

          {/* Footer con enlaces relacionados */}
          <div className="mt-8 flex flex-wrap justify-center gap-4">
            <Link
              to="/legal/terminos-y-condiciones"
              className="text-sm text-slate-600 dark:text-slate-400 hover:text-sky-600 dark:hover:text-sky-400 transition-colors"
            >
              {t('privacy.linkTerms', 'Términos y Condiciones')}
            </Link>
            <span className="text-slate-400">•</span>
            <Link
              to="/legal/cookies"
              className="text-sm text-slate-600 dark:text-slate-400 hover:text-sky-600 dark:hover:text-sky-400 transition-colors"
            >
              {t('privacy.linkCookies', 'Política de Cookies')}
            </Link>
            <span className="text-slate-400">•</span>
            <Link
              to="/legal/disputas"
              className="text-sm text-slate-600 dark:text-slate-400 hover:text-sky-600 dark:hover:text-sky-400 transition-colors"
            >
              {t('privacy.linkDisputes', 'Resolución de Disputas')}
            </Link>
          </div>
        </div>
      </div>
    </>
  );
}
