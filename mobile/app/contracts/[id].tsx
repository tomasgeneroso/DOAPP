import { useState, useEffect } from 'react';
import { useEventoEnVivo, useRecargaJuntada } from '../../hooks/useSocket';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  RefreshControl,
  Alert,
  TextInput,
  Platform,
  Linking,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  ArrowLeft,
  Calendar,
  DollarSign,
  User,
  CheckCircle,
  AlertTriangle,
  MessageCircle,
  Clock,
  Shield,
  XCircle,
  MapPin,
  Navigation,
} from 'lucide-react-native';
import { useTheme } from '../../context/ThemeContext';
import { useAuth } from '../../context/AuthContext';
import { getContract, confirmContract, rejectConfirmation, uploadDeliveryPhotos, type FotoElegida } from '../../services/contracts';
import { fechaYHoraLocal, instanteDeLoEscrito } from '../../../shared/fechas/horaLocal';
import FotosDeEntrega, { SelectorDeFotos } from '../../components/FotosDeEntrega';
import { leerClave } from '../../services/respuesta';
import { post } from '../../services/api';
import DailyLogPanel from '../../components/DailyLogPanel';
import OrdenDePago from '../../components/OrdenDePago';
import PagoDelContrato from '../../components/PagoDelContrato';
import EmparejamientoDelContrato from '../../components/EmparejamientoDelContrato';
import SolicitudesDelContrato from '../../components/SolicitudesDelContrato';
import { puedePagarElContrato } from '../../services/pagos';
import EmergencyButton from '../../components/EmergencyButton';
import EscribirASoporte from '../../components/EscribirASoporte';
import CompartirContrato from '../../components/CompartirContrato';
import LiquidacionDelPago from '../../components/LiquidacionDelPago';
import HuboProblemas, { AvisoDeProblemaAbierto } from '../../components/HuboProblemas';
import EstadoDeConfirmaciones from '../../components/EstadoDeConfirmaciones';
import CodigoDeEmparejamiento from '../../components/CodigoDeEmparejamiento';
import RecordatorioDeConfirmacion from '../../components/RecordatorioDeConfirmacion';
import SituacionDeLaOperacion from '../../components/SituacionDeLaOperacion';
import { AVISO_DE_FINALIZAR_ANTES, terminaAntesDeLaHora } from '../../../shared/contratos/inicioYFinDelContrato';
import { Contract, Job, User as UserType } from '../../types';
import { colors, spacing, borderRadius, fontSize, fontWeight } from '../../constants/theme';

export default function ContractDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { colors: themeColors } = useTheme();
  const { user } = useAuth();

  const [contract, setContract] = useState<Contract | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  // Confirmation hours form
  const [showHoursForm, setShowHoursForm] = useState(false);
  const [proposedStartDate, setProposedStartDate] = useState('');
  const [proposedStartTime, setProposedStartTime] = useState('');
  const [proposedEndDate, setProposedEndDate] = useState('');
  const [proposedEndTime, setProposedEndTime] = useState('');
  const [confirmNotes, setConfirmNotes] = useState('');
  // Fotos de cómo quedó el trabajo, que se ofrecen al confirmar las horas (opcional; se suben antes de confirmar).
  const [fotosAlTerminar, setFotosAlTerminar] = useState<FotoElegida[]>([]);
  // Rejection
  const [showRejectForm, setShowRejectForm] = useState(false);
  const [rejectionReason, setRejectionReason] = useState('');

  // El contrato cambió (la otra parte confirmó, empezó solo, se acreditó el pago…) o volvió la conexión: se vuelve a pedir.
  const recargarContrato = useRecargaJuntada(() => fetchContract());
  // Un pago o el trabajo que cambian (por ejemplo: le pagaron al trabajador) cambian lo que dice la situación.
  useEventoEnVivo(['payment:updated', 'job:updated'], () => recargarContrato());
  useEventoEnVivo(['contract:updated', 'socket:reconectado'], (datos?: { contractId?: string; reconexion?: boolean }) => {
    if (!datos?.contractId || datos.reconexion || String(datos.contractId) === String(id)) recargarContrato();
  });

  const fetchContract = async () => {
    if (!id) return;

    try {
      const response = await getContract(id);
      // El servidor manda { success, contract }: ver services/respuesta.ts.
      const encontrado = leerClave(response, 'contract');
      if (encontrado) {
        setContract(encontrado);
      }
    } catch (error) {
      console.error('Error fetching contract:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    await fetchContract();
    setRefreshing(false);
  };

  useEffect(() => {
    fetchContract();
  }, [id]);

  const handleOpenHoursForm = () => {
    if (contract) {
      // Fecha y hora del reloj de la persona (antes la fecha salía en hora universal: de noche cargaba el día siguiente).
      const inicio = fechaYHoraLocal(contract.startDate);
      const fin = fechaYHoraLocal(contract.endDate);
      setProposedStartDate(inicio.fecha);
      setProposedStartTime(inicio.hora);
      setProposedEndDate(fin.fecha);
      setProposedEndTime(fin.hora);
      setConfirmNotes('');
      setShowHoursForm(true);
    }
  };

  const handleProposeHours = async () => {
    if (!proposedStartDate || !proposedStartTime || !proposedEndDate || !proposedEndTime) {
      Alert.alert('Error', 'Debes indicar fecha y hora de inicio y fin');
      return;
    }
    const startISO = `${proposedStartDate}T${proposedStartTime}:00`;
    const endISO = `${proposedEndDate}T${proposedEndTime}:00`;
    if (new Date(endISO) <= new Date(startISO)) {
      Alert.alert('Error', 'La hora de fin debe ser posterior a la de inicio');
      return;
    }

    setConfirming(true);
    try {
      // Las fotos van primero: la otra parte las ve cuando le llega el aviso. Si no se pueden subir, no se confirma y se puede reintentar.
      if (fotosAlTerminar.length > 0) {
        const subida = await uploadDeliveryPhotos(id!, fotosAlTerminar);
        if (!subida.success) {
          Alert.alert('No se pudieron subir las fotos', subida.message || 'Probá de nuevo o confirmá sin fotos.');
          setConfirming(false);
          return;
        }
        setFotosAlTerminar([]);
      }
      const response = await confirmContract(id!, {
        proposedStartTime: instanteDeLoEscrito(startISO),
        proposedEndTime: instanteDeLoEscrito(endISO),
        notes: confirmNotes || undefined,
      });
      if (response.success) {
        setShowHoursForm(false);
        Alert.alert('Confirmado', 'Tus horas han sido registradas. Esperando revisión.');
        fetchContract();
      } else {
        Alert.alert('Error', response.message || 'No se pudo confirmar');
      }
    } catch (error: any) {
      Alert.alert('Error', error.message || 'Error de conexión');
    } finally {
      setConfirming(false);
    }
  };

  const handleConfirmOtherParty = () => {
    Alert.alert(
      'Confirmar trabajo',
      '¿Confirmas que las horas reportadas son correctas y el trabajo fue completado?',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Confirmar',
          onPress: async () => {
            setConfirming(true);
            try {
              const response = await confirmContract(id!);
              if (response.success) {
                Alert.alert('Completado', 'Contrato completado. El pago ha sido liberado.');
                fetchContract();
              } else {
                Alert.alert('Error', response.message || 'No se pudo confirmar');
              }
            } catch (error: any) {
              Alert.alert('Error', error.message || 'Error de conexión');
            } finally {
              setConfirming(false);
            }
          },
        },
      ]
    );
  };

  const handleReject = async () => {
    if (!rejectionReason.trim()) {
      Alert.alert('Error', 'Debes proporcionar un motivo');
      return;
    }
    setConfirming(true);
    try {
      const response = await rejectConfirmation(id!, { reason: rejectionReason.trim() });
      if (response.success) {
        setShowRejectForm(false);
        Alert.alert('Rechazado', 'Se ha creado una disputa automáticamente.');
        fetchContract();
      } else {
        Alert.alert('Error', response.message || 'No se pudo rechazar');
      }
    } catch (error: any) {
      Alert.alert('Error', error.message || 'Error de conexión');
    } finally {
      setConfirming(false);
    }
  };

  const formatPrice = (price: number) => {
    return new Intl.NumberFormat('es-AR', {
      style: 'currency',
      currency: 'ARS',
      minimumFractionDigits: 0,
    }).format(price);
  };

  const formatDate = (dateString: string) => {
    return new Date(dateString).toLocaleDateString('es-AR', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'completed':
        return colors.success[500];
      case 'in_progress':
      case 'accepted':
        return colors.primary[500];
      case 'pending':
      case 'ready':
      case 'awaiting_confirmation':
        return colors.warning[500];
      case 'cancelled':
      case 'disputed':
        return colors.danger[500];
      default:
        return colors.slate[500];
    }
  };

  const getStatusText = (status: string) => {
    const statusMap: Record<string, string> = {
      pending: 'Por empezar', // empieza solo a la hora de inicio: no hay aprobación de por medio
      ready: 'Listo para comenzar',
      accepted: 'Aceptado',
      in_progress: 'En progreso',
      awaiting_confirmation: 'Esperando confirmación',
      completed: 'Completado',
      cancelled: 'Cancelado',
      disputed: 'En disputa',
    };
    return statusMap[status] || status;
  };

  if (loading) {
    return (
      <SafeAreaView style={[styles.container, { backgroundColor: themeColors.background }]}>
        <View style={[styles.topBar, { borderBottomColor: themeColors.border }]}>
          <TouchableOpacity onPress={() => router.canGoBack() ? router.back() : router.replace('/contracts')} style={styles.backButton}>
            <ArrowLeft size={24} color={themeColors.text.primary} />
          </TouchableOpacity>
          <Text style={[styles.topBarTitle, { color: themeColors.text.primary }]}>
            Contrato
          </Text>
          <View style={{ width: 40 }} />
        </View>
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color={themeColors.primary[600]} />
        </View>
      </SafeAreaView>
    );
  }

  if (!contract) {
    return (
      <SafeAreaView style={[styles.container, { backgroundColor: themeColors.background }]}>
        <View style={[styles.topBar, { borderBottomColor: themeColors.border }]}>
          <TouchableOpacity onPress={() => router.canGoBack() ? router.back() : router.replace('/contracts')} style={styles.backButton}>
            <ArrowLeft size={24} color={themeColors.text.primary} />
          </TouchableOpacity>
          <Text style={[styles.topBarTitle, { color: themeColors.text.primary }]}>
            Contrato
          </Text>
          <View style={{ width: 40 }} />
        </View>
        <View style={styles.errorContainer}>
          <AlertTriangle size={48} color={colors.danger[500]} />
          <Text style={[styles.errorText, { color: themeColors.text.primary }]}>
            Contrato no encontrado
          </Text>
        </View>
      </SafeAreaView>
    );
  }

  const job = contract.job as Job;
  const client = contract.client as UserType;
  const doer = contract.doer as UserType;
  const userId = user?.id || user?.id;
  const isClient = client?.id === userId || client?.id === userId;
  const isDoer = doer?.id === userId || doer?.id === userId;
  // Can this party propose hours? (first to confirm)
  /**
   * Avisar que el trabajador no puede sólo tiene sentido antes de empezar.
   * Después hay trabajo hecho que valorar, y eso se resuelve por disputa.
   */
  // También en curso: el que abandona a mitad de camino avisa y renuncia a lo
  // hecho; lo que no se resuelve por acá es un trabajo ya entregado (reclamo).
  const puedeAvisarNoDisponible =
    ['pending', 'ready', 'accepted', 'in_progress'].includes(contract.status) && (isClient || isDoer);

  /** El trabajador avisa; el cliente decide, porque es su plata. */
  const avisarNoDisponible = () => {
    Alert.prompt(
      'No puedo hacer este trabajo',
      'Contale al cliente qué pasó. Avisar a tiempo no te penaliza; desaparecer sí.',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Avisar',
          onPress: async (motivo?: string) => {
            if (!motivo || motivo.trim().length < 5) {
              Alert.alert('Falta el motivo', 'Contá brevemente por qué no podés.');
              return;
            }
            const res = await post<any>(`/contracts/${contract.id || contract.id}/worker-unavailable`, {
              motivo: motivo.trim(),
            });
            Alert.alert(
              res.success ? 'Listo' : 'Error',
              (res as any).message || 'No se pudo enviar el aviso',
            );
            if (res.success) fetchContract();
          },
        },
      ],
      'plain-text',
    );
  };

  /**
   * El cliente elige qué hacer con la plata.
   *
   * Las tres opciones se le muestran juntas y no escondidas en un menú: son
   * decisiones distintas sobre su dinero y tiene que verlas al mismo tiempo
   * para poder compararlas.
   */
  const resolverNoDisponible = () => {
    Alert.alert(
      'El trabajador no puede',
      'Ya pagaste este trabajo. ¿Qué preferís hacer con ese dinero?',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Dejarlo publicado igual',
          onPress: () => enviarResolucion('liberar'),
        },
        {
          text: 'Republicar por menos',
          onPress: () =>
            Alert.prompt(
              'Republicar por menos',
              '¿Por cuánto lo republicamos? La diferencia te queda a favor; si Mercado Pago todavía no liberó el pago, figura como «a favor pendiente» y no se puede usar ni retirar hasta que lo libere.',
              [
                { text: 'Cancelar', style: 'cancel' },
                {
                  text: 'Republicar',
                  onPress: (monto?: string) => enviarResolucion('parcial', Number(monto)),
                },
              ],
              'plain-text',
              '',
              'numeric',
            ),
        },
        {
          text: 'Pasar el precio a mi saldo',
          onPress: () =>
            Alert.alert(
              'Saldo a favor',
              'El precio del trabajo pasa a tu saldo a favor. La comisión de publicación no se devuelve porque ya había un trabajador seleccionado. Si Mercado Pago todavía no liberó el pago, queda como «a favor pendiente» y pasa a tu saldo cuando lo libere; recién ahí se usa en la app o se retira al banco, sin costo en los dos casos.',
              [
                { text: 'Volver', style: 'cancel' },
                { text: 'Sí, a mi saldo', onPress: () => enviarResolucion('saldo') },
              ],
            ),
        },
      ],
    );
  };

  const enviarResolucion = async (opcion: string, nuevoPrecio?: number) => {
    const res = await post<any>(`/contracts/${contract.id || contract.id}/worker-unavailable`, {
      opcion,
      nuevoPrecio,
      motivo: 'El trabajador informó que no puede realizar el trabajo',
    });
    Alert.alert(res.success ? 'Listo' : 'No se pudo', (res as any).message || '');
    if (res.success) fetchContract();
  };

  const canProposeHours = contract.status === 'in_progress' && !contract.clientConfirmed && !contract.doerConfirmed;
  // Can this party review the other's proposal?
  const canReview = contract.status === 'awaiting_confirmation' && contract.confirmationProposedBy !== userId && (isClient || isDoer);
  // Is doer past 30% threshold?
  const doerCanConfirmYet = (() => {
    if (!isDoer || !contract.startDate || !contract.endDate) return true;
    const totalDuration = new Date(contract.endDate).getTime() - new Date(contract.startDate).getTime();
    const elapsed = Date.now() - new Date(contract.startDate).getTime();
    return elapsed >= totalDuration * 0.3;
  })();

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: themeColors.background }]}>
      {/* Header */}
      <View style={[styles.topBar, { borderBottomColor: themeColors.border }]}>
        <TouchableOpacity onPress={() => router.canGoBack() ? router.back() : router.replace('/contracts')} style={styles.backButton}>
          <ArrowLeft size={24} color={themeColors.text.primary} />
        </TouchableOpacity>
        <Text style={[styles.topBarTitle, { color: themeColors.text.primary }]}>
          Contrato
        </Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={handleRefresh} />
        }
        showsVerticalScrollIndicator={false}
      >
        {/* Status */}
        <View style={[styles.statusCard, { backgroundColor: getStatusColor(contract.status) + '15' }]}>
          <View style={[styles.statusIconContainer, { backgroundColor: getStatusColor(contract.status) }]}>
            {contract.status === 'completed' ? (
              <CheckCircle size={24} color="#fff" />
            ) : contract.status === 'disputed' ? (
              <AlertTriangle size={24} color="#fff" />
            ) : (
              <Clock size={24} color="#fff" />
            )}
          </View>
          <Text style={[styles.statusTitle, { color: getStatusColor(contract.status) }]}>
            {getStatusText(contract.status)}
          </Text>
        </View>
        {/* En qué está de punta a punta, dicho para quien lo mira (el mismo estado que ve el equipo). */}
        <SituacionDeLaOperacion situacion={(contract as any).situacion} conExplicacion />

        {/* Job Info */}
        <TouchableOpacity
          style={[styles.section, { backgroundColor: themeColors.card, borderColor: themeColors.border }]}
          onPress={() => router.push(`/job/${job?.id || job?.id}`)}
        >
          <Text style={[styles.sectionTitle, { color: themeColors.text.primary }]}>
            Trabajo
          </Text>
          <Text style={[styles.jobTitle, { color: themeColors.text.primary }]}>
            {job?.title || 'Trabajo'}
          </Text>
          <Text style={[styles.jobCategory, { color: themeColors.text.secondary }]}>
            {job?.category}
          </Text>
        </TouchableOpacity>

        {/* Aceptar el contrato y emparejarse con el código (cuando corresponde). */}
        <SolicitudesDelContrato contractId={String(contract.id || (contract as any)._id)} userId={user?.id} estado={String((contract as any).status || '')} />
        <EmparejamientoDelContrato contract={contract} isClient={isClient} isDoer={isDoer} onChanged={fetchContract} />

        {/* El cliente paga la garantía por Mercado Pago (sólo con el contrato aprobado y sin pago hecho). */}
        {puedePagarElContrato(contract, isClient) && (
          <PagoDelContrato
            contractId={contract.id || (contract as any)._id}
            precio={Number(contract.price)}
            comision={Number(contract.commission) || 0}
            total={Number(contract.totalPrice ?? contract.price)}
          />
        )}

        {/* El contrato sale del presupuesto que el cliente ya pagó al publicar: no hay que pagar de nuevo. */}
        {isClient && (contract as any).cubiertoPorLaPublicacion === true && ['pending', 'ready', 'accepted', 'in_progress'].includes(String(contract.status)) && (
          <View style={[styles.section, { backgroundColor: colors.success[50], borderColor: colors.success[200] }]} testID="contrato-ya-pago">
            <Text style={[styles.sectionTitle, { color: colors.success[700] }]}>El pago ya está hecho</Text>
            <Text style={{ color: colors.success[700], fontSize: fontSize.sm, lineHeight: 19 }}>
              Este contrato está cubierto por el pago que hiciste al publicar el trabajo: queda en custodia y no tenés que pagar nada más. Si el trabajo es de varios trabajadores, el presupuesto se reparte entre ellos.
            </Text>
          </View>
        )}

        {/* Contract Details */}
        <View style={[styles.section, { backgroundColor: themeColors.card, borderColor: themeColors.border }]}>
          <Text style={[styles.sectionTitle, { color: themeColors.text.primary }]}>
            Detalles
          </Text>

          <View style={styles.detailRow}>
            <DollarSign size={18} color={themeColors.text.secondary} />
            <View style={styles.detailContent}>
              <Text style={[styles.detailLabel, { color: themeColors.text.muted }]}>
                Monto
              </Text>
              <Text style={[styles.detailValue, { color: themeColors.text.primary }]}>
                {formatPrice(contract.price)}
              </Text>
            </View>
          </View>

          <View style={styles.detailRow}>
            <Calendar size={18} color={themeColors.text.secondary} />
            <View style={styles.detailContent}>
              <Text style={[styles.detailLabel, { color: themeColors.text.muted }]}>
                Fechas
              </Text>
              <Text style={[styles.detailValue, { color: themeColors.text.primary }]}>
                {formatDate(contract.startDate)} - {formatDate(contract.endDate)}
              </Text>
            </View>
          </View>

          <View style={styles.detailRow}>
            <Shield size={18} color={themeColors.text.secondary} />
            <View style={styles.detailContent}>
              <Text style={[styles.detailLabel, { color: themeColors.text.muted }]}>
                Estado del pago
              </Text>
              <Text style={[styles.detailValue, { color: themeColors.text.primary }]}>
                {/*
                  En el modo sin proteccion no hay nada retenido, asi que decir
                  "Retenido en escrow" seria falso. Se dice lo que hay.
                */}
                {contract.paymentMode === 'on_completion'
                  ? 'Se paga al terminar (sin retencion)'
                  : contract.paymentStatus === 'pending_verification'
                  ? 'Pago recibido: un administrador lo verifica'
                  : contract.paymentStatus === 'held_escrow' || contract.paymentStatus === 'escrow'
                  ? 'Retenido en escrow'
                  : contract.paymentStatus === 'released'
                  ? 'Liberado'
                  : contract.paymentStatus === 'completed'
                  ? 'Pagado'
                  : contract.paymentStatus === 'pending'
                  ? 'Pendiente de pago'
                  : contract.paymentStatus}
              </Text>
            </View>
          </View>

          {/* Cuándo se libera el dinero y desde cuándo lo puede retirar el trabajador. */}
          <LiquidacionDelPago liquidacion={(contract as any).liquidacion} rol={isDoer ? 'trabajador' : isClient ? 'cliente' : 'otro'} />

          {/*
            El panel de la orden. Se dibuja solo si el contrato es de los que
            se pagan al terminar -consulta el modo por su cuenta- y adentro ya
            lleva el aviso con el rol, asi que no va tambien el aviso suelto:
            seria decir lo mismo dos veces en la misma pantalla.
          */}
          <OrdenDePago
            contractId={contract.id || (contract as any)._id}
            estadoDelContrato={contract.status}
            esCliente={isClient}
          />
        </View>

        {/* Parties */}
        <View style={[styles.section, { backgroundColor: themeColors.card, borderColor: themeColors.border }]}>
          <Text style={[styles.sectionTitle, { color: themeColors.text.primary }]}>
            Partes
          </Text>

          <TouchableOpacity
            style={styles.partyRow}
            onPress={() => router.push(`/user/${client?.id || client?.id}`)}
          >
            <View style={[styles.partyAvatar, { backgroundColor: themeColors.slate[100] }]}>
              <User size={20} color={themeColors.text.secondary} />
            </View>
            <View style={styles.partyInfo}>
              <Text style={[styles.partyRole, { color: themeColors.text.muted }]}>
                Cliente
              </Text>
              <Text style={[styles.partyName, { color: themeColors.text.primary }]}>
                {client?.name || 'Usuario'}
                {isClient && ' (Tú)'}
              </Text>
            </View>
            {contract.clientConfirmed && (
              <CheckCircle size={20} color={colors.success[500]} />
            )}
          </TouchableOpacity>

          <View style={[styles.divider, { backgroundColor: themeColors.border }]} />

          <TouchableOpacity
            style={styles.partyRow}
            onPress={() => router.push(`/user/${doer?.id || doer?.id}`)}
          >
            <View style={[styles.partyAvatar, { backgroundColor: themeColors.slate[100] }]}>
              <User size={20} color={themeColors.text.secondary} />
            </View>
            <View style={styles.partyInfo}>
              <Text style={[styles.partyRole, { color: themeColors.text.muted }]}>
                Trabajador
              </Text>
              <Text style={[styles.partyName, { color: themeColors.text.primary }]}>
                {doer?.name || 'Usuario'}
                {isDoer && ' (Tú)'}
              </Text>
            </View>
            {contract.doerConfirmed && (
              <CheckCircle size={20} color={colors.success[500]} />
            )}
          </TouchableOpacity>
        </View>

        {/* Ubicación del trabajo */}
        {(job?.location || job?.neighborhood || (job as any)?.address) && (
          <View style={[styles.section, { backgroundColor: themeColors.card, borderColor: themeColors.border }]}>
            <Text style={[styles.sectionTitle, { color: themeColors.text.primary }]}>
              Ubicación
            </Text>
            <View style={styles.locationCard}>
              <View style={[styles.locationIconWrap, { backgroundColor: themeColors.primary[50] }]}>
                <MapPin size={22} color={themeColors.primary[600]} strokeWidth={2} />
              </View>
              <View style={styles.locationInfo}>
                <Text style={[styles.locationMain, { color: themeColors.text.primary }]}>
                  {job?.neighborhood ? `${job.neighborhood}, ` : ''}{job?.location}
                </Text>
                {(job as any)?.postalCode ? (
                  <Text style={[styles.locationSub, { color: themeColors.text.muted }]}>
                    CP {(job as any).postalCode}
                  </Text>
                ) : null}
              </View>
            </View>
            <TouchableOpacity
              style={[styles.openMapBtn, { backgroundColor: themeColors.primary[600] }]}
              onPress={() => {
                const query = encodeURIComponent(
                  [job?.neighborhood, job?.location].filter(Boolean).join(', ')
                );
                const url = Platform.OS === 'ios'
                  ? `maps://maps.apple.com/?q=${query}`
                  : `https://www.google.com/maps/search/?api=1&query=${query}`;
                Linking.openURL(url).catch(() =>
                  Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${query}`)
                );
              }}
            >
              <Navigation size={16} color="#fff" strokeWidth={2} />
              <Text style={styles.openMapBtnText}>Abrir en mapa</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Seguridad: avisarle a alguien quién viene, y el botón de emergencia. */}
        {(isClient || isDoer) && ['accepted', 'in_progress', 'awaiting_confirmation'].includes(contract.status) && (
          <>
            <CompartirContrato
              datos={{
                nombreDeLaOtraParte: (isClient ? (contract.doer as any)?.name : (contract.client as any)?.name) || 'la otra parte',
                rolDeLaOtraParte: isClient ? 'trabajador' : 'cliente',
                tituloDelTrabajo: (contract.job as any)?.title || 'Trabajo en DOAPP',
                cuando: (contract as any).startDate || (contract.job as any)?.startDate || null,
                zona: (contract.job as any)?.neighborhood || (contract.job as any)?.location || null,
                verificacion: (isClient ? (contract.doer as any)?.verificationLevel : (contract.client as any)?.verificationLevel) || null,
                foto: (isClient ? (contract.doer as any)?.avatar : (contract.client as any)?.avatar) || null,
                perfil: null,
                quienComparte: (user as any)?.name || null,
              }}
            />
            <EmergencyButton contractId={contract.id || contract.id || ''} />
          </>
        )}

        {/* Fotos de entrega: cómo quedó el trabajo (opcional, al terminar). Evidencia, no dinero. */}
        {(isClient || isDoer) && ['in_progress', 'awaiting_confirmation', 'completed', 'disputed'].includes(contract.status) && (
          <FotosDeEntrega
            contractId={contract.id || ''}
            fotos={contract.deliveryPhotos || []}
            puedeAgregar={['in_progress', 'awaiting_confirmation'].includes(contract.status)}
            onCambio={fetchContract}
          />
        )}

        {/* Control diario: marcas por día + fotos del avance. Evidencia, no dinero. */}
        {(isClient || isDoer) &&
          ['accepted', 'in_progress', 'awaiting_confirmation', 'completed', 'disputed'].includes(contract.status) && (
          <DailyLogPanel
            contractId={contract.id || contract.id || ''}
            rol={isClient ? 'client' : 'worker'}
            soloLectura={!['accepted', 'in_progress', 'awaiting_confirmation'].includes(contract.status)}
          />
        )}

        {/* Verificación de Trabajo */}
        {['in_progress', 'awaiting_confirmation', 'completed'].includes(contract.status) && (
          <View style={[styles.section, { backgroundColor: themeColors.card, borderColor: themeColors.border }]}>
            <Text style={[styles.sectionTitle, { color: themeColors.text.primary }]}>
              Verificación de Trabajo
            </Text>

            {/* Horario original siempre visible */}
            <View style={[styles.originalHours, { backgroundColor: themeColors.slate[100] }]}>
              <Text style={[styles.originalHoursLabel, { color: themeColors.text.muted }]}>
                Horario original del contrato
              </Text>
              <Text style={[styles.originalHoursText, { color: themeColors.text.primary }]}>
                {new Date(contract.startDate).toLocaleString('es-AR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} - {new Date(contract.endDate).toLocaleString('es-AR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
              </Text>
            </View>

            {/* El código de emparejamiento lo ven las dos partes (pedido del dueño, 2026-11-22). */}
            {(isClient || isDoer) && contract.pairingCode && ['pending', 'ready', 'accepted', 'in_progress', 'awaiting_confirmation'].includes(String(contract.status)) && (
              <CodigoDeEmparejamiento codigo={contract.pairingCode} vence={(contract as any).pairingExpiry} rol={isDoer ? 'trabajador' : 'cliente'} />
            )}

            {/* Quién terminó y quién aceptó el trabajo, para las dos partes (pedido del dueño, 2026-11-21). */}
            {(isClient || isDoer) && ['in_progress', 'awaiting_confirmation', 'completed', 'disputed'].includes(String(contract.status)) && (
              <EstadoDeConfirmaciones terminoElTrabajador={!!contract.doerConfirmed} acepto={!!contract.clientConfirmed} />
            )}

            {/* El reclamo de este contrato, para las dos partes (pedido del dueño, 2026-11-21). */}
            {(contract as any).disputeId && (
              <TouchableOpacity
                style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderWidth: 2, borderColor: colors.danger[300], borderRadius: borderRadius.lg, paddingVertical: spacing.md, marginTop: spacing.md }}
                onPress={() => router.push(`/disputes/${(contract as any).disputeId}` as any)}
                accessibilityRole="link"
                testID="ver-el-reclamo-del-contrato"
              >
                <Text style={{ color: colors.danger[700], fontWeight: fontWeight.semibold, fontSize: fontSize.sm }}>Ver el reclamo de este contrato</Text>
              </TouchableOpacity>
            )}

            {/* Trabajador: recordatorio de tocar «Completé el trabajo» (si no, se confirma solo a las 24 h sin oposición). Quien contrató: «Hubo problemas durante el trabajo». */}
            {isDoer && !contract.doerConfirmed && ['in_progress', 'awaiting_confirmation'].includes(String(contract.status)) && <RecordatorioDeConfirmacion />}
            {isDoer && (contract as any).problemaAbierto && ['in_progress', 'awaiting_confirmation'].includes(String(contract.status)) && <AvisoDeProblemaAbierto problema={(contract as any).problemaAbierto} soyQuienContrato={false} />}
            {isClient && ['in_progress', 'awaiting_confirmation'].includes(String(contract.status)) && <HuboProblemas contractId={String(contract.id || (contract as any)._id)} problema={(contract as any).problemaAbierto || null} />}

            {/* Horas propuestas */}
            {contract.proposedStartTime && (
              <View style={[styles.proposedHours, { backgroundColor: colors.primary[50], borderColor: colors.primary[200] }]}>
                <Text style={[styles.proposedHoursLabel, { color: colors.primary[700] }]}>
                  Horas reportadas por {contract.confirmationProposedBy === (client?.id || client?.id) ? (client?.name || 'Cliente') : (doer?.name || 'Trabajador')}
                </Text>
                <Text style={[styles.proposedHoursText, { color: colors.primary[800] }]}>
                  {new Date(contract.proposedStartTime).toLocaleString('es-AR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} - {new Date(contract.proposedEndTime!).toLocaleString('es-AR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                </Text>
                {contract.confirmationNotes ? (
                  <Text style={[styles.confirmNotesText, { color: colors.primary[600] }]}>
                    Notas: {contract.confirmationNotes}
                  </Text>
                ) : null}
              </View>
            )}

            {/* Completado */}
            {contract.clientConfirmed && contract.doerConfirmed && (
              <View style={[styles.completedBanner, { backgroundColor: colors.success[50], borderColor: colors.success[200] }]}>
                <CheckCircle size={18} color={colors.success[600]} />
                <Text style={{ color: colors.success[700], fontSize: fontSize.sm, fontWeight: fontWeight.medium, flex: 1 }}>
                  Ambas partes han confirmado. Contrato completado.
                </Text>
              </View>
            )}

            {/* El trabajador no puede hacerlo: él avisa (le corre la escalera),
                el cliente decide qué hacer con su plata. Al cliente sólo se le
                muestra si hay un aviso registrado: sin aviso, cancelar es suyo
                y no puede cargarle la penalidad al otro. */}
            {puedeAvisarNoDisponible && (isDoer ? !(contract as any).avisoTrabajadorNoDisponible : !!(contract as any).avisoTrabajadorNoDisponible) && (
              <TouchableOpacity
                style={[styles.cancelFormButton, { borderColor: colors.warning[400], marginTop: spacing.sm }]}
                onPress={isDoer ? avisarNoDisponible : resolverNoDisponible}
              >
                <AlertTriangle size={18} color={colors.warning[600]} />
                <Text style={{ color: colors.warning[600], fontWeight: "600" }}>
                  {isDoer ? 'No puedo hacer este trabajo' : 'El trabajador avisó que no puede: decidí qué hacer'}
                </Text>
              </TouchableOpacity>
            )}
            {isDoer && (contract as any).avisoTrabajadorNoDisponible && (
              <Text style={{ color: colors.warning[600], fontSize: 12, marginTop: spacing.sm }}>
                Avisaste que no podés. El cliente está decidiendo qué hacer con su pago.
              </Text>
            )}

            {/* in_progress: nadie confirmó — boton para proponer horas */}
            {canProposeHours && !showHoursForm && (
              <>
                {isDoer && !doerCanConfirmYet && (
                  <View style={[styles.warningBanner, { backgroundColor: colors.warning[50], borderColor: colors.warning[200] }]}>
                    <Clock size={16} color={colors.warning[600]} />
                    <Text style={{ color: colors.warning[700], fontSize: fontSize.sm, flex: 1 }}>
                      Podrás confirmar después del {new Date(new Date(contract.startDate).getTime() + (new Date(contract.endDate).getTime() - new Date(contract.startDate).getTime()) * 0.3).toLocaleString('es-AR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} (30% del tiempo)
                    </Text>
                  </View>
                )}
                <TouchableOpacity
                  style={[styles.confirmButton, (isDoer && !doerCanConfirmYet) && styles.buttonDisabled]}
                  onPress={handleOpenHoursForm}
                  disabled={isDoer && !doerCanConfirmYet}
                >
                  <Clock size={20} color="#fff" />
                  <Text style={styles.confirmButtonText}>{terminaAntesDeLaHora((contract as any).job?.endDateFlexible ? null : contract.endDate) ? 'Finalizar antes' : 'Confirmar / Cambiar Horas'}</Text>
                </TouchableOpacity>
                {terminaAntesDeLaHora((contract as any).job?.endDateFlexible ? null : contract.endDate) && (
                  <Text style={{ color: themeColors.text.secondary, fontSize: fontSize.sm, marginTop: spacing.sm }} testID="aviso-de-finalizar-antes">{AVISO_DE_FINALIZAR_ANTES}</Text>
                )}
              </>
            )}

            {/* Formulario de horas */}
            {showHoursForm && (
              <View style={[styles.hoursForm, { backgroundColor: themeColors.background, borderColor: themeColors.border }]}>
                <Text style={[styles.hoursFormTitle, { color: themeColors.text.primary }]}>
                  Indica las horas reales trabajadas
                </Text>
                <View style={styles.hoursRow}>
                  <View style={styles.hoursField}>
                    <Text style={[styles.hoursLabel, { color: themeColors.text.muted }]}>Fecha inicio</Text>
                    <TextInput style={[styles.hoursInput, { borderColor: themeColors.border, color: themeColors.text.primary }]} value={proposedStartDate} onChangeText={setProposedStartDate} placeholder="YYYY-MM-DD" placeholderTextColor={themeColors.text.muted} />
                  </View>
                  <View style={styles.hoursField}>
                    <Text style={[styles.hoursLabel, { color: themeColors.text.muted }]}>Hora inicio</Text>
                    <TextInput style={[styles.hoursInput, { borderColor: themeColors.border, color: themeColors.text.primary }]} value={proposedStartTime} onChangeText={setProposedStartTime} placeholder="HH:MM" placeholderTextColor={themeColors.text.muted} />
                  </View>
                </View>
                <View style={styles.hoursRow}>
                  <View style={styles.hoursField}>
                    <Text style={[styles.hoursLabel, { color: themeColors.text.muted }]}>Fecha fin</Text>
                    <TextInput style={[styles.hoursInput, { borderColor: themeColors.border, color: themeColors.text.primary }]} value={proposedEndDate} onChangeText={setProposedEndDate} placeholder="YYYY-MM-DD" placeholderTextColor={themeColors.text.muted} />
                  </View>
                  <View style={styles.hoursField}>
                    <Text style={[styles.hoursLabel, { color: themeColors.text.muted }]}>Hora fin</Text>
                    <TextInput style={[styles.hoursInput, { borderColor: themeColors.border, color: themeColors.text.primary }]} value={proposedEndTime} onChangeText={setProposedEndTime} placeholder="HH:MM" placeholderTextColor={themeColors.text.muted} />
                  </View>
                </View>
                <TextInput style={[styles.hoursInput, styles.notesInput, { borderColor: themeColors.border, color: themeColors.text.primary }]} value={confirmNotes} onChangeText={setConfirmNotes} placeholder="Notas (opcional)" placeholderTextColor={themeColors.text.muted} multiline />
                <SelectorDeFotos fotos={fotosAlTerminar} onChange={setFotosAlTerminar} disabled={confirming} yaHay={(contract.deliveryPhotos || []).length} />
                <View style={styles.hoursActions}>
                  <TouchableOpacity style={[styles.confirmButton, { flex: 1 }, confirming && styles.buttonDisabled]} onPress={handleProposeHours} disabled={confirming}>
                    {confirming ? <ActivityIndicator color="#fff" /> : (
                      <>
                        <CheckCircle size={18} color="#fff" />
                        <Text style={styles.confirmButtonText}>Confirmar Horas</Text>
                      </>
                    )}
                  </TouchableOpacity>
                  <TouchableOpacity style={[styles.cancelFormButton, { borderColor: themeColors.border }]} onPress={() => setShowHoursForm(false)}>
                    <Text style={{ color: themeColors.text.secondary, fontSize: fontSize.sm }}>Cancelar</Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}

            {/* awaiting_confirmation: soy quien propuso → esperando */}
            {contract.status === 'awaiting_confirmation' && contract.confirmationProposedBy === userId && (
              <View style={[styles.infoBanner, { backgroundColor: colors.primary[50], borderColor: colors.primary[200] }]}>
                <Clock size={16} color={colors.primary[600]} />
                <Text style={{ color: colors.primary[700], fontSize: fontSize.sm, flex: 1 }}>
                  Has confirmado tus horas. Esperando revisión de la otra parte. (Auto-confirmación en 5 horas)
                </Text>
              </View>
            )}

            {/* awaiting_confirmation: soy quien debe revisar → confirmar/rechazar */}
            {canReview && !showRejectForm && (
              <View style={styles.reviewActions}>
                <TouchableOpacity style={[styles.confirmButton, confirming && styles.buttonDisabled]} onPress={handleConfirmOtherParty} disabled={confirming}>
                  {confirming ? <ActivityIndicator color="#fff" /> : (
                    <>
                      <CheckCircle size={20} color="#fff" />
                      <Text style={styles.confirmButtonText}>Confirmar y Liberar Pago</Text>
                    </>
                  )}
                </TouchableOpacity>
                <TouchableOpacity style={styles.rejectButton} onPress={() => { setRejectionReason(''); setShowRejectForm(true); }}>
                  <XCircle size={20} color="#fff" />
                  <Text style={styles.rejectButtonText}>Rechazar y Abrir Disputa</Text>
                </TouchableOpacity>
              </View>
            )}

            {/* Formulario de rechazo */}
            {showRejectForm && (
              <View style={[styles.hoursForm, { backgroundColor: themeColors.background, borderColor: colors.danger[200] }]}>
                <Text style={[styles.hoursFormTitle, { color: colors.danger[700] }]}>
                  Motivo del rechazo
                </Text>
                <Text style={{ color: themeColors.text.muted, fontSize: fontSize.xs, marginBottom: spacing.sm }}>
                  Se creará una disputa automáticamente para que un administrador resuelva.
                </Text>
                <TextInput style={[styles.hoursInput, styles.notesInput, { borderColor: colors.danger[300], color: themeColors.text.primary }]} value={rejectionReason} onChangeText={setRejectionReason} placeholder="Describe el motivo del rechazo" placeholderTextColor={themeColors.text.muted} multiline />
                <View style={styles.hoursActions}>
                  <TouchableOpacity style={[styles.rejectButton, { flex: 1 }, (confirming || !rejectionReason.trim()) && styles.buttonDisabled]} onPress={handleReject} disabled={confirming || !rejectionReason.trim()}>
                    {confirming ? <ActivityIndicator color="#fff" /> : <Text style={styles.rejectButtonText}>Rechazar y Crear Disputa</Text>}
                  </TouchableOpacity>
                  <TouchableOpacity style={[styles.cancelFormButton, { borderColor: themeColors.border }]} onPress={() => setShowRejectForm(false)}>
                    <Text style={{ color: themeColors.text.secondary, fontSize: fontSize.sm }}>Cancelar</Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}
          </View>
        )}

        {/* Actions */}
        <View style={styles.actions}>
          <TouchableOpacity
            style={[styles.chatButton, { borderColor: themeColors.primary[600] }]}
            onPress={() => {
              // Navigate to chat
            }}
          >
            <MessageCircle size={20} color={themeColors.primary[600]} />
            <Text style={[styles.chatButtonText, { color: themeColors.primary[600] }]}>
              Ir al chat
            </Text>
          </TouchableOpacity>
        </View>

        {/* Soporte: siempre se puede reportar un problema o dejar una sugerencia, sea cual sea el estado del contrato */}
        <EscribirASoporte contratoId={contract.id} titulo={(contract.job as any)?.title} usuario={isClient ? doer : client} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
  },
  backButton: {
    width: 40,
    height: 40,
    justifyContent: 'center',
    alignItems: 'center',
  },
  topBarTitle: {
    fontSize: fontSize.lg,
    fontWeight: fontWeight.semibold,
    textAlign: 'center',
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  errorContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.xl,
  },
  errorText: {
    fontSize: fontSize.lg,
    fontWeight: fontWeight.medium,
    marginTop: spacing.lg,
  },
  scrollContent: {
    padding: spacing.lg,
    paddingBottom: spacing['3xl'],
  },
  statusCard: {
    padding: spacing.xl,
    borderRadius: borderRadius.xl,
    alignItems: 'center',
    marginBottom: spacing.lg,
  },
  statusIconContainer: {
    width: 48,
    height: 48,
    borderRadius: 24,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  statusTitle: {
    fontSize: fontSize.lg,
    fontWeight: fontWeight.semibold,
  },
  section: {
    padding: spacing.lg,
    borderRadius: borderRadius.xl,
    borderWidth: 1,
    marginBottom: spacing.lg,
  },
  sectionTitle: {
    fontSize: fontSize.base,
    fontWeight: fontWeight.semibold,
    marginBottom: spacing.md,
  },
  jobTitle: {
    fontSize: fontSize.lg,
    fontWeight: fontWeight.semibold,
    marginBottom: spacing.xs,
  },
  jobCategory: {
    fontSize: fontSize.sm,
  },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: spacing.md,
    gap: spacing.md,
  },
  detailContent: {
    flex: 1,
  },
  detailLabel: {
    fontSize: fontSize.xs,
    marginBottom: spacing.xs,
  },
  detailValue: {
    fontSize: fontSize.base,
    fontWeight: fontWeight.medium,
  },
  partyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: spacing.sm,
  },
  partyAvatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: spacing.md,
  },
  partyInfo: {
    flex: 1,
  },
  partyRole: {
    fontSize: fontSize.xs,
    marginBottom: spacing.xs,
  },
  partyName: {
    fontSize: fontSize.base,
    fontWeight: fontWeight.medium,
  },
  divider: {
    height: 1,
    marginVertical: spacing.sm,
  },
  confirmTitle: {
    fontSize: fontSize.base,
    fontWeight: fontWeight.semibold,
    marginBottom: spacing.sm,
  },
  confirmText: {
    fontSize: fontSize.sm,
    marginBottom: spacing.md,
  },
  confirmStatus: {
    gap: spacing.sm,
  },
  confirmItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  confirmItemText: {
    fontSize: fontSize.sm,
  },
  actions: {
    gap: spacing.md,
  },
  confirmButton: {
    height: 52,
    backgroundColor: colors.success[500],
    borderRadius: borderRadius.lg,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: spacing.sm,
  },
  confirmButtonText: {
    color: '#fff',
    fontSize: fontSize.base,
    fontWeight: fontWeight.semibold,
  },
  chatButton: {
    height: 52,
    borderRadius: borderRadius.lg,
    borderWidth: 2,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: spacing.sm,
  },
  chatButtonText: {
    fontSize: fontSize.base,
    fontWeight: fontWeight.semibold,
  },
  buttonDisabled: {
    opacity: 0.7,
  },
  originalHours: {
    padding: spacing.md,
    borderRadius: borderRadius.lg,
    marginBottom: spacing.md,
  },
  originalHoursLabel: {
    fontSize: fontSize.xs,
    fontWeight: fontWeight.medium,
    marginBottom: spacing.xs,
  },
  originalHoursText: {
    fontSize: fontSize.sm,
    fontWeight: fontWeight.medium,
  },
  proposedHours: {
    padding: spacing.md,
    borderRadius: borderRadius.lg,
    borderWidth: 1,
    marginBottom: spacing.md,
  },
  proposedHoursLabel: {
    fontSize: fontSize.xs,
    fontWeight: fontWeight.medium,
    marginBottom: spacing.xs,
  },
  proposedHoursText: {
    fontSize: fontSize.sm,
    fontWeight: fontWeight.semibold,
  },
  confirmNotesText: {
    fontSize: fontSize.xs,
    marginTop: spacing.xs,
  },
  completedBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: borderRadius.lg,
    borderWidth: 1,
    marginBottom: spacing.md,
  },
  warningBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: borderRadius.lg,
    borderWidth: 1,
    marginBottom: spacing.md,
  },
  infoBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: borderRadius.lg,
    borderWidth: 1,
    marginTop: spacing.md,
  },
  hoursForm: {
    padding: spacing.lg,
    borderRadius: borderRadius.lg,
    borderWidth: 1,
    marginTop: spacing.md,
    gap: spacing.md,
  },
  hoursFormTitle: {
    fontSize: fontSize.base,
    fontWeight: fontWeight.semibold,
  },
  hoursRow: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  hoursField: {
    flex: 1,
  },
  hoursLabel: {
    fontSize: fontSize.xs,
    marginBottom: spacing.xs,
  },
  hoursInput: {
    borderWidth: 1,
    borderRadius: borderRadius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    fontSize: fontSize.sm,
  },
  notesInput: {
    minHeight: 60,
    textAlignVertical: 'top',
  },
  hoursActions: {
    flexDirection: 'row',
    gap: spacing.md,
    alignItems: 'center',
  },
  cancelFormButton: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderWidth: 1,
    borderRadius: borderRadius.lg,
  },
  reviewActions: {
    gap: spacing.md,
    marginTop: spacing.md,
  },
  rejectButton: {
    height: 52,
    backgroundColor: colors.danger[500],
    borderRadius: borderRadius.lg,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: spacing.sm,
  },
  rejectButtonText: {
    color: '#fff',
    fontSize: fontSize.base,
    fontWeight: fontWeight.semibold,
  },
  // Location map section
  locationCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    marginBottom: spacing.md,
  },
  locationIconWrap: {
    width: 48,
    height: 48,
    borderRadius: borderRadius.xl,
    justifyContent: 'center',
    alignItems: 'center',
  },
  locationInfo: {
    flex: 1,
  },
  locationMain: {
    fontSize: fontSize.base,
    fontWeight: fontWeight.medium,
  },
  locationSub: {
    fontSize: fontSize.sm,
    marginTop: 2,
  },
  openMapBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    height: 44,
    borderRadius: borderRadius.lg,
  },
  openMapBtnText: {
    color: '#fff',
    fontSize: fontSize.sm,
    fontWeight: fontWeight.semibold,
  },
});
