import { useState, useEffect } from 'react';
import Pestanas, { MARGEN_DE_PESTANAS } from '../components/ui/Pestanas';
import { useEventoEnVivo, useRecargaJuntada } from '../hooks/useSocket';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  RefreshControl,
  TextInput,
  Alert,
  Platform,
  Linking,
} from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  ArrowLeft,
  Wallet,
  ArrowUpRight,
  ArrowDownLeft,
  Clock,
  CheckCircle,
  XCircle,
  CreditCard,
  FileText,
  Download,
  Filter,
} from 'lucide-react-native';
import { useTheme } from '../context/ThemeContext';
import { esAFavorPendiente, etiquetaDelAFavor, fechaDeLiquidacion, type AFavorPendienteItem, type CobroPendiente } from '../../shared/pagos/aFavorPendiente';
import CobrosPendientes from '../components/CobrosPendientes';
import { useAuth } from '../context/AuthContext';
import { getBalance, getTransactions, requestWithdrawal, getWithdrawals, getRedesDeBinance } from '../services/balance';
import {
  confirmacionDelRetiro,
  cuerpoDelRetiro,
  problemaDelFormulario,
  resumenDelRetiro,
  type DatosDelRetiro,
  type ModoDeCuenta,
  type RedDeBinance,
} from '../utils/retiroDelSaldo';
import { REDES_DE_BINANCE } from '../../shared/pagos/destinoDeRetiro';
import { diasQueFaltan, RECORDATORIO_DE_LIBERACION } from '../../shared/pagos/cobroEnEspera';
import { extraerFacturas, pedirDireccionDeDescarga } from '../services/facturas';
import { get } from '../services/api';
import { BalanceTransaction, WithdrawalRequest, Invoice } from '../types';
import { colors, spacing, borderRadius, fontSize, fontWeight } from '../constants/theme';
import { descripcionDelMovimiento, estadoDelCobro } from '../../shared/pagos/cobroEnEspera';
import DesgloseDelCobroPlegable from '../components/DesgloseDelCobro';

type TabType = 'transactions' | 'withdrawals' | 'invoices';

export default function BalanceScreen() {
  const router = useRouter();
  const { tab } = useLocalSearchParams<{ tab?: string }>();
  const { colors: themeColors } = useTheme();
  const { isAuthenticated, isLoading: authLoading } = useAuth();

  const [balance, setBalance] = useState(0);
  const [enLiberacion, setEnLiberacion] = useState(0);
  const [proximaLiberacion, setProximaLiberacion] = useState<string | null>(null);
  const [aFavorPendiente, setAFavorPendiente] = useState(0);
  const [proximaLiquidacion, setProximaLiquidacion] = useState<string | null>(null);
  const [aFavorDetalle, setAFavorDetalle] = useState<AFavorPendienteItem[]>([]);
  const [cobros, setCobros] = useState<CobroPendiente[]>([]);
  const [pendingBalance, setPendingBalance] = useState(0);
  const [transactions, setTransactions] = useState<BalanceTransaction[]>([]);
  const [withdrawals, setWithdrawals] = useState<WithdrawalRequest[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [activeTab, setActiveTab] = useState<TabType>(
    tab === 'withdrawals' ? 'withdrawals' : tab === 'invoices' ? 'invoices' : 'transactions'
  );
  const [showWithdrawForm, setShowWithdrawForm] = useState(false);
  const [withdrawing, setWithdrawing] = useState(false);
  // Spec 009 (T28c): adónde va el retiro, el freno por conducta y lo que se liquida más adelante.
  const [frenadoPorConducta, setFrenadoPorConducta] = useState<string | null>(null);
  const [aLiquidar, setALiquidar] = useState<Array<{ monto: number; contrato: { id: string; titulo: string } | null; liquidaEl: string }>>([]);
  const [cuentaDelPerfil, setCuentaDelPerfil] = useState<{ etiqueta: string; accountHolder: string; bankName: string } | null>(null);
  const [enfriamientoDelPerfil, setEnfriamientoDelPerfil] = useState<string | null>(null);
  const [modoDeCuenta, setModoDeCuenta] = useState<ModoDeCuenta>('perfil');
  const [datosDelRetiro, setDatosDelRetiro] = useState<DatosDelRetiro>({ accountHolder: '', bankName: '', cbu: '', alias: '', red: 'TRX', direccion: '', guardarEnPerfil: true });
  const [redesDeBinance, setRedesDeBinance] = useState<RedDeBinance[] | null>(null);
  const [errorDeBinance, setErrorDeBinance] = useState<string | null>(null);
  const cambiarDato = (campo: keyof DatosDelRetiro, valor: string | boolean) => setDatosDelRetiro((d) => ({ ...d, [campo]: valor }));

  // Filters
  const [txFilter, setTxFilter] = useState<'all' | 'income' | 'expense'>('all');
  const [withdrawalFilter, setWithdrawalFilter] = useState<'all' | 'pending' | 'completed' | 'rejected'>('all');

  // Un cobro, una devolución, un pago o un retiro que cambia (lo mueva quien lo mueva): el saldo y los movimientos se actualizan solos.
  const recargarSaldo = useRecargaJuntada(() => fetchData());
  useEventoEnVivo(['balance:updated', 'withdrawal:updated', 'payment:updated', 'socket:reconectado'], recargarSaldo);


  const fetchData = async () => {
    try {
      const [balanceRes, transactionsRes, withdrawalsRes, invoicesRes] = await Promise.all([
        getBalance(),
        getTransactions(),
        getWithdrawals(),
        get<any>('/payments/invoices').catch(() => null),
      ]);

      if (balanceRes.success && balanceRes.data) {
        // Lo que se puede retirar ahora; lo que Mercado Pago todavía no liberó se muestra aparte.
        setBalance(balanceRes.data.disponibleParaRetirar ?? balanceRes.data.balance ?? 0);
        setEnLiberacion(balanceRes.data.enLiberacion || 0);
        setProximaLiberacion(balanceRes.data.proximaLiberacion || null);
        setAFavorPendiente(balanceRes.data.aFavorPendiente || 0);
        setProximaLiquidacion(balanceRes.data.proximaLiquidacion || null);
        setAFavorDetalle(balanceRes.data.aFavorPendienteDetalle || []);
        setCobros(balanceRes.data.cobrosPendientes || []);
        setPendingBalance(balanceRes.data.pendingBalance || 0);
        setFrenadoPorConducta(balanceRes.data.frenadoPorConducta?.message || null);
        setALiquidar(Array.isArray(balanceRes.data.aLiquidar) ? balanceRes.data.aLiquidar : []);
        setCuentaDelPerfil(balanceRes.data.cuentaDelPerfil || null);
        setEnfriamientoDelPerfil(balanceRes.data.enfriamientoDelPerfil?.motivo || null);
        // Sin cuenta en el perfil, el retiro empieza en «otra cuenta».
        if (!balanceRes.data.cuentaDelPerfil) setModoDeCuenta((m) => (m === 'perfil' ? 'otra' : m));
      }

      if (transactionsRes.success && transactionsRes.data) {
        setTransactions(transactionsRes.data.transactions || []);
      }

      if (withdrawalsRes.success && withdrawalsRes.data) {
        setWithdrawals(withdrawalsRes.data.withdrawals || []);
      }

      // El servidor responde { success, invoices }: ver services/facturas.ts.
      setInvoices(extraerFacturas(invoicesRes) as Invoice[]);
    } catch (error) {
      console.error('Error fetching balance data:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    await fetchData();
    setRefreshing(false);
  };

  useEffect(() => {
    if (authLoading) return;
    if (!isAuthenticated) {
      router.replace('/(auth)/login');
      return;
    }
    fetchData();
  }, [isAuthenticated, authLoading]);

  // Las comisiones de Binance se consultan al elegir Binance (las da el servidor, consultadas a Binance ahora).
  useEffect(() => {
    if (modoDeCuenta !== 'binance' || redesDeBinance) return;
    let vigente = true;
    getRedesDeBinance()
      .then((r) => {
        if (!vigente) return;
        if (r?.success && Array.isArray(r.redes)) setRedesDeBinance(r.redes);
        else setErrorDeBinance(r?.message || 'No pudimos consultar la comisión de Binance; probá en unos minutos.');
      })
      .catch(() => vigente && setErrorDeBinance('No pudimos consultar la comisión de Binance; probá en unos minutos.'));
    return () => {
      vigente = false;
    };
  }, [modoDeCuenta, redesDeBinance]);

  const redElegida = redesDeBinance?.find((r) => r.red === datosDelRetiro.red);
  const resumen = resumenDelRetiro(
    balance,
    modoDeCuenta,
    modoDeCuenta === 'perfil' ? cuentaDelPerfil?.bankName : datosDelRetiro.bankName,
    redElegida,
  );

  const enviarRetiro = async (aceptaCostoPasarela: boolean) => {
    setWithdrawing(true);
    try {
      const response: any = await requestWithdrawal(cuerpoDelRetiro(balance, modoDeCuenta, datosDelRetiro, aceptaCostoPasarela));
      // El servidor muestra los números (comisión, retención, lo que llega) y la persona confirma antes de pedirlo.
      if (response?.status === 409 && response.requiereConfirmacion) {
        const c = confirmacionDelRetiro(response);
        Alert.alert(c.titulo, c.mensaje, [
          { text: 'Volver', style: 'cancel' },
          { text: c.boton, onPress: () => void enviarRetiro(true) },
        ]);
        return;
      }
      if (response?.success) {
        Alert.alert('Solicitud de retiro enviada', response.message || 'Tu solicitud de retiro está siendo procesada.');
        setShowWithdrawForm(false);
        setDatosDelRetiro((d) => ({ ...d, cbu: '', alias: '', direccion: '' }));
        fetchData();
        return;
      }
      if (response?.code === 'SALDO_FRENADO_POR_CONDUCTA') setFrenadoPorConducta(response.message || null);
      Alert.alert('No se pudo pedir el retiro', response?.message || 'Probá de nuevo en un momento.');
    } catch (error: any) {
      Alert.alert('No se pudo pedir el retiro', error?.message || 'Error de conexión');
    } finally {
      setWithdrawing(false);
    }
  };

  const handleWithdraw = async () => {
    // Retiro "todo o nada": se retira el saldo completo, sin mínimo (spec 009, C5).
    if (frenadoPorConducta) {
      Alert.alert('Tu saldo está frenado', frenadoPorConducta);
      return;
    }
    if (!(balance > 0)) {
      Alert.alert('Sin saldo para retirar', 'No tenés saldo disponible para retirar.');
      return;
    }
    if (modoDeCuenta === 'perfil' && enfriamientoDelPerfil) {
      Alert.alert('Todavía no', enfriamientoDelPerfil);
      return;
    }
    const problema = problemaDelFormulario(modoDeCuenta, datosDelRetiro);
    if (problema) {
      Alert.alert('Revisá los datos', problema);
      return;
    }
    if (resumen?.noAlcanza) {
      Alert.alert('No alcanza', resumen.detalle);
      return;
    }
    await enviarRetiro(false);
  };

  const filteredTransactions = transactions.filter((tx) => {
    if (txFilter === 'income') return tx.amount > 0;
    if (txFilter === 'expense') return tx.amount < 0;
    return true;
  });

  const filteredWithdrawals = withdrawals.filter((w) => {
    if (withdrawalFilter === 'pending') return ['pending', 'approved', 'processing'].includes(w.status);
    if (withdrawalFilter === 'completed') return w.status === 'completed';
    if (withdrawalFilter === 'rejected') return w.status === 'rejected';
    return true;
  });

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
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  const getTransactionIcon = (type: string) => {
    switch (type) {
      case 'payment':
        return <ArrowDownLeft size={20} color={colors.success[500]} />;
      case 'withdrawal':
        return <ArrowUpRight size={20} color={colors.danger[500]} />;
      case 'refund':
        return <ArrowDownLeft size={20} color={colors.warning[500]} />;
      default:
        return <Wallet size={20} color={themeColors.text.secondary} />;
    }
  };

  const getWithdrawalStatusIcon = (status: string) => {
    switch (status) {
      case 'completed':
        return <CheckCircle size={16} color={colors.success[500]} />;
      case 'rejected':
      case 'cancelled':
        return <XCircle size={16} color={colors.danger[500]} />;
      default:
        return <Clock size={16} color={colors.warning[500]} />;
    }
  };

  const getWithdrawalStatusText = (status: string) => {
    const statusMap: Record<string, string> = {
      pending: 'Pendiente',
      approved: 'Aprobado',
      processing: 'Procesando',
      completed: 'Completado',
      rejected: 'Rechazado',
      cancelled: 'Cancelado',
    };
    return statusMap[status] || status;
  };

  const getInvoiceTypeText = (type: string) => {
    const typeMap: Record<string, string> = {
      client_payment: 'Pago de servicio',
      worker_payment: 'Pago recibido',
      commission: 'Comisión',
      withdrawal: 'Retiro',
    };
    return typeMap[type] || type;
  };

  const handleDownloadInvoice = async (invoiceId: string) => {
    try {
      // La descarga protegida pide sesión y el navegador del teléfono no la manda: se pide una dirección firmada de 5 minutos.
      const r = await pedirDireccionDeDescarga(invoiceId);
      if (!r.ok) {
        Alert.alert('No se pudo descargar la factura', r.mensaje);
        return;
      }
      if (Platform.OS === 'web') {
        window.open(r.url, '_blank');
      } else {
        await Linking.openURL(r.url);
      }
    } catch (error: any) {
      console.error('Error downloading invoice:', error);
      Alert.alert('No se pudo descargar la factura', error?.message || 'Probá de nuevo en un momento.');
    }
  };

  if (loading) {
    return (
      <SafeAreaView style={[styles.container, { backgroundColor: themeColors.background }]}>
        <View style={[styles.topBar, { borderBottomColor: themeColors.border }]}>
          <TouchableOpacity onPress={() => router.canGoBack() ? router.back() : router.replace('/(tabs)/profile')} style={styles.backButton}>
            <ArrowLeft size={24} color={themeColors.text.primary} />
          </TouchableOpacity>
          <Text style={[styles.topBarTitle, { color: themeColors.text.primary }]}>
            Mi balance
          </Text>
          <View style={{ width: 40 }} />
        </View>
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color={themeColors.primary[600]} />
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: themeColors.background }]}>
      {/* Header */}
      <View style={[styles.topBar, { borderBottomColor: themeColors.border }]}>
        <TouchableOpacity onPress={() => router.canGoBack() ? router.back() : router.replace('/(tabs)/profile')} style={styles.backButton}>
          <ArrowLeft size={24} color={themeColors.text.primary} />
        </TouchableOpacity>
        <Text style={[styles.topBarTitle, { color: themeColors.text.primary }]}>
          Mi balance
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
        {/* Balance Card */}
        <View style={[styles.balanceCard, { backgroundColor: colors.primary[600] }]}>
          <Text style={styles.balanceLabel}>Saldo disponible</Text>
          <Text style={styles.balanceAmount}>{formatPrice(balance)}</Text>

          {aFavorPendiente > 0 && (
            <View style={styles.pendingRow}>
              <Clock size={14} color="rgba(255,255,255,0.8)" />
              <View style={{ flex: 1 }}>
                <Text style={styles.pendingText}>
                  A favor pendiente: {formatPrice(aFavorPendiente)} (todavía no es tuyo: no lo podés usar ni retirar
                  {aFavorDetalle.length <= 1 && proximaLiquidacion ? `; pasa a tu saldo el ${fechaDeLiquidacion(proximaLiquidacion)}` : ''})
                </Text>
                {aFavorDetalle.length > 1 &&
                  aFavorDetalle.map((a) => (
                    <Text key={a.id} style={styles.pendingText}>
                      • {etiquetaDelAFavor(a.motivo)}: {formatPrice(a.monto)}
                      {a.disponibleDesde ? ` · pasa a tu saldo el ${fechaDeLiquidacion(a.disponibleDesde)}` : ''}
                    </Text>
                  ))}
              </View>
            </View>
          )}

          {enLiberacion > 0 && (
            <View style={styles.pendingRow}>
              <Clock size={14} color="rgba(255,255,255,0.8)" />
              <Text style={styles.pendingText}>
                Todavía no se puede retirar: {formatPrice(enLiberacion)}
                {proximaLiberacion ? ` (faltan ${diasQueFaltan(proximaLiberacion)} ${diasQueFaltan(proximaLiberacion) === 1 ? 'día' : 'días'}; desde el ${new Date(proximaLiberacion).toLocaleDateString('es-AR')})` : ''}
              </Text>
            </View>
          )}

          {pendingBalance > 0 && (
            <View style={styles.pendingRow}>
              <Clock size={14} color="rgba(255,255,255,0.8)" />
              <Text style={styles.pendingText}>
                En escrow: {formatPrice(pendingBalance)}
              </Text>
            </View>
          )}

          {aLiquidar.length > 0 && (
            <View style={{ marginTop: 6 }} testID="a-liquidar">
              {aLiquidar.map((x, i) => (
                <Text key={`${x.contrato?.id ?? 'cobro'}-${i}`} style={styles.pendingText}>
                  • {formatPrice(x.monto)}{x.contrato?.titulo ? ` de «${x.contrato.titulo}»` : ''}: se liquida el {fechaDeLiquidacion(x.liquidaEl)}
                </Text>
              ))}
              <Text style={[styles.pendingText, { marginTop: 2, opacity: 0.9 }]}>{RECORDATORIO_DE_LIBERACION}</Text>
            </View>
          )}

          {!!frenadoPorConducta && (
            <View style={[styles.pendingRow, { backgroundColor: 'rgba(0,0,0,0.18)', borderRadius: 8, padding: 8 }]} testID="saldo-frenado">
              <Clock size={14} color="#fff" />
              <Text style={[styles.pendingText, { color: '#fff', flex: 1 }]}>{frenadoPorConducta}</Text>
            </View>
          )}

          <TouchableOpacity
            style={[styles.withdrawButton, !!frenadoPorConducta && styles.buttonDisabled]}
            disabled={!!frenadoPorConducta}
            accessibilityState={{ disabled: !!frenadoPorConducta }}
            onPress={() => setShowWithdrawForm(!showWithdrawForm)}
          >
            <CreditCard size={18} color={colors.primary[600]} />
            <Text style={styles.withdrawButtonText}>Retirar fondos</Text>
          </TouchableOpacity>
        </View>

        <CobrosPendientes cobros={cobros} />

        {/* Withdraw Form */}
        {showWithdrawForm && (
          <View style={[styles.withdrawForm, { backgroundColor: themeColors.card, borderColor: themeColors.border }]}>
            <Text style={[styles.formTitle, { color: themeColors.text.primary }]}>
              Solicitar retiro
            </Text>

            <Text style={[styles.inputLabel, { color: themeColors.text.secondary }]}>
              Vas a retirar todo tu saldo disponible
            </Text>
            <View
              style={[
                styles.input,
                {
                  backgroundColor: themeColors.slate[50],
                  borderColor: themeColors.border,
                  justifyContent: 'center',
                },
              ]}
            >
              <Text style={{ color: themeColors.text.primary, fontSize: 18, fontWeight: '700' }}>
                {formatPrice(balance)}
              </Text>
            </View>
            <Text style={{ color: themeColors.text.muted, fontSize: 12, marginTop: 4, marginBottom: 8 }}>
              El retiro es por el total del saldo. Tu saldo quedará en $0.
            </Text>

            <Text style={[styles.inputLabel, { color: themeColors.text.secondary }]}>¿Adónde lo mandamos?</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
              {([
                ...(cuentaDelPerfil ? [{ id: 'perfil' as const, texto: 'Mi cuenta' }] : []),
                { id: 'otra' as const, texto: cuentaDelPerfil ? 'Otra cuenta' : 'Cargar una cuenta' },
                { id: 'binance' as const, texto: 'Binance (USDT)' },
              ]).map((op) => (
                <TouchableOpacity
                  key={op.id}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: modoDeCuenta === op.id }}
                  testID={`destino-${op.id}`}
                  onPress={() => setModoDeCuenta(op.id)}
                  style={{
                    borderWidth: 1,
                    borderRadius: 999,
                    paddingHorizontal: 12,
                    paddingVertical: 6,
                    borderColor: modoDeCuenta === op.id ? colors.primary[500] : themeColors.border,
                    backgroundColor: modoDeCuenta === op.id ? colors.primary[50] : 'transparent',
                  }}
                >
                  <Text style={{ fontSize: 13, fontWeight: '600', color: modoDeCuenta === op.id ? colors.primary[700] : themeColors.text.primary }}>{op.texto}</Text>
                </TouchableOpacity>
              ))}
            </View>

            {modoDeCuenta === 'perfil' && cuentaDelPerfil && (
              <View style={{ marginBottom: 8 }}>
                <Text style={{ color: themeColors.text.primary, fontWeight: '600' }}>{cuentaDelPerfil.bankName}</Text>
                <Text style={{ color: themeColors.text.secondary, fontSize: 13 }}>{cuentaDelPerfil.accountHolder} · {cuentaDelPerfil.etiqueta}</Text>
                {!!enfriamientoDelPerfil && <Text style={{ color: colors.warning[700], fontSize: 12, marginTop: 4 }}>{enfriamientoDelPerfil}</Text>}
              </View>
            )}

            {modoDeCuenta === 'otra' && (
              <View>
                <Text style={[styles.inputLabel, { color: themeColors.text.secondary }]}>Titular</Text>
                <TextInput style={[styles.input, {
                    backgroundColor: themeColors.slate[50],
                    borderColor: themeColors.border,
                    color: themeColors.text.primary,
                  }]} value={datosDelRetiro.accountHolder} onChangeText={(v) => cambiarDato('accountHolder', v)} placeholder="Nombre y apellido" placeholderTextColor={themeColors.text.muted} />
                <Text style={[styles.inputLabel, { color: themeColors.text.secondary }]}>Banco o billetera</Text>
                <TextInput style={[styles.input, {
                    backgroundColor: themeColors.slate[50],
                    borderColor: themeColors.border,
                    color: themeColors.text.primary,
                  }]} value={datosDelRetiro.bankName} onChangeText={(v) => cambiarDato('bankName', v)} placeholder="Ej: Mercado Pago, Galicia, Lemon" placeholderTextColor={themeColors.text.muted} />
                <Text style={[styles.inputLabel, { color: themeColors.text.secondary }]}>CBU o CVU (22 dígitos)</Text>
                <TextInput style={[styles.input, {
                    backgroundColor: themeColors.slate[50],
                    borderColor: themeColors.border,
                    color: themeColors.text.primary,
                  }]} value={datosDelRetiro.cbu} onChangeText={(v) => cambiarDato('cbu', v.replace(/\D/g, ''))} keyboardType="numeric" maxLength={22} placeholder="0000000000000000000000" placeholderTextColor={themeColors.text.muted} />
                <Text style={[styles.inputLabel, { color: themeColors.text.secondary }]}>o alias</Text>
                <TextInput style={[styles.input, {
                    backgroundColor: themeColors.slate[50],
                    borderColor: themeColors.border,
                    color: themeColors.text.primary,
                  }]} value={datosDelRetiro.alias} onChangeText={(v) => cambiarDato('alias', v)} autoCapitalize="none" placeholder="mi.alias.mp" placeholderTextColor={themeColors.text.muted} />
                <TouchableOpacity accessibilityRole="checkbox" accessibilityState={{ checked: datosDelRetiro.guardarEnPerfil }} onPress={() => cambiarDato('guardarEnPerfil', !datosDelRetiro.guardarEnPerfil)} style={{ flexDirection: 'row', gap: 8, alignItems: 'center', marginTop: 4, marginBottom: 8 }}>
                  <View style={{ width: 18, height: 18, borderRadius: 4, borderWidth: 1.5, borderColor: themeColors.border, backgroundColor: datosDelRetiro.guardarEnPerfil ? colors.primary[600] : 'transparent' }} />
                  <Text style={{ color: themeColors.text.secondary, fontSize: 13 }}>Guardarla en mi perfil</Text>
                </TouchableOpacity>
                <Text style={{ color: themeColors.text.muted, fontSize: 12, marginBottom: 8 }}>
                  Por seguridad, un retiro a una cuenta nueva se procesa unas horas después y te avisamos para que lo puedas frenar.
                </Text>
              </View>
            )}

            {modoDeCuenta === 'binance' && (
              <View>
                <Text style={[styles.inputLabel, { color: themeColors.text.secondary }]}>Red</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
                  {REDES_DE_BINANCE.map((r) => {
                    const datos = redesDeBinance?.find((x) => x.red === r.red);
                    const apagada = datos ? !datos.habilitada : false;
                    return (
                      <TouchableOpacity
                        key={r.red}
                        disabled={apagada}
                        accessibilityRole="radio"
                        accessibilityState={{ selected: datosDelRetiro.red === r.red, disabled: apagada }}
                        onPress={() => cambiarDato('red', r.red)}
                        style={{
                          borderWidth: 1,
                          borderRadius: 8,
                          paddingHorizontal: 10,
                          paddingVertical: 6,
                          opacity: apagada ? 0.4 : 1,
                          borderColor: datosDelRetiro.red === r.red ? colors.primary[500] : themeColors.border,
                        }}
                      >
                        <Text style={{ fontSize: 12, color: themeColors.text.primary }}>{r.nombre}{datos ? ` · ${datos.comisionUsdt} USDT` : ''}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
                {!!errorDeBinance && <Text style={{ color: colors.danger[600], fontSize: 12, marginBottom: 8 }}>{errorDeBinance}</Text>}
                <Text style={[styles.inputLabel, { color: themeColors.text.secondary }]}>Tu dirección de depósito de USDT en Binance</Text>
                <TextInput style={[styles.input, {
                    backgroundColor: themeColors.slate[50],
                    borderColor: themeColors.border,
                    color: themeColors.text.primary,
                  }]} value={datosDelRetiro.direccion} onChangeText={(v) => cambiarDato('direccion', v)} autoCapitalize="none" autoCorrect={false} placeholder="Copiala de Binance: Depositar → USDT → la red" placeholderTextColor={themeColors.text.muted} />
              </View>
            )}

            {resumen && (
              <View style={{ borderWidth: 1, borderColor: themeColors.border, borderRadius: 8, padding: 10, marginBottom: 8 }} testID="resumen-del-retiro">
                <Text style={{ color: themeColors.text.secondary, fontSize: 13 }}>Retirás: {formatPrice(resumen.monto)}</Text>
                <Text style={{ color: themeColors.text.secondary, fontSize: 13 }}>Comisión: {formatPrice(resumen.comision)}</Text>
                <Text style={{ color: themeColors.text.primary, fontSize: 15, fontWeight: '700' }}>
                  Te llega: {formatPrice(resumen.neto)}{resumen.usdt !== null ? ` (≈ ${resumen.usdt.toLocaleString('es-AR')} USDT)` : ''}
                </Text>
                <Text style={{ color: themeColors.text.muted, fontSize: 12, marginTop: 4 }}>{resumen.detalle}</Text>
              </View>
            )}

            <View style={styles.formActions}>
              <TouchableOpacity
                style={[styles.cancelButton, { borderColor: themeColors.border }]}
                onPress={() => setShowWithdrawForm(false)}
              >
                <Text style={[styles.cancelButtonText, { color: themeColors.text.secondary }]}>
                  Cancelar
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.submitButton, withdrawing && styles.buttonDisabled]}
                onPress={handleWithdraw}
                disabled={withdrawing}
              >
                {withdrawing ? (
                  <ActivityIndicator color="#fff" size="small" />
                ) : (
                  <Text style={styles.submitButtonText}>Solicitar</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        )}

        {/* Tabs */}
        <Pestanas
          estilo={MARGEN_DE_PESTANAS}
          etiqueta="Movimientos, retiros y facturas"
          valor={activeTab}
          onCambiar={setActiveTab}
          opciones={[
            { id: 'transactions' as const, texto: 'Transacciones' },
            { id: 'withdrawals' as const, texto: 'Retiros' },
            { id: 'invoices' as const, texto: 'Facturas' },
          ]}
        />

        {/* Transaction Filters */}
        {activeTab === 'transactions' && (
          <Pestanas
            tamano="compacto"
            estilo={MARGEN_DE_PESTANAS}
            etiqueta="Filtrar movimientos"
            valor={txFilter}
            onCambiar={setTxFilter}
            opciones={[
              { id: 'all' as const, texto: 'Todos' },
              { id: 'income' as const, texto: '↓ Ingresos' },
              { id: 'expense' as const, texto: '↑ Egresos' },
            ]}
          />
        )}

        {/* Withdrawal Filters */}
        {activeTab === 'withdrawals' && (
          <Pestanas
            tamano="compacto"
            estilo={MARGEN_DE_PESTANAS}
            etiqueta="Filtrar retiros"
            valor={withdrawalFilter}
            onCambiar={setWithdrawalFilter}
            opciones={[
              { id: 'all' as const, texto: 'Todos' },
              { id: 'pending' as const, texto: 'En proceso' },
              { id: 'completed' as const, texto: 'Completados' },
              { id: 'rejected' as const, texto: 'Rechazados' },
            ]}
          />
        )}

        {/* Transactions List */}
        {activeTab === 'transactions' && (
          <View style={styles.listContainer}>
            {filteredTransactions.length === 0 ? (
              <View style={styles.emptyContainer}>
                <Wallet size={48} color={themeColors.text.muted} />
                <Text style={[styles.emptyText, { color: themeColors.text.muted }]}>
                  Tus movimientos van a aparecer acá
                </Text>
              </View>
            ) : (
              filteredTransactions.map((tx) => (
                <View
                  key={tx.id}
                  style={[styles.transactionItem, { backgroundColor: themeColors.card, borderColor: themeColors.border }]}
                >
                  <View style={[styles.txIconContainer, { backgroundColor: themeColors.slate[50] }]}>
                    {getTransactionIcon(tx.type)}
                  </View>
                  <View style={styles.txContent}>
                    <Text style={[styles.txDescription, { color: themeColors.text.primary }]}>
                      {descripcionDelMovimiento(tx as any)}
                    </Text>
                    <Text style={[styles.txDate, { color: themeColors.text.muted }]}>
                      {formatDate(tx.createdAt)}
                    </Text>
                    {estadoDelCobro(tx as any) && (
                      <Text style={[styles.txDate, { color: estadoDelCobro(tx as any)!.clave === 'pendiente' ? colors.warning[600] : estadoDelCobro(tx as any)!.clave === 'a_liquidar' ? colors.primary[600] : colors.success[600] }]}>
                        {estadoDelCobro(tx as any)!.rotulo}
                      </Text>
                    )}
                    {/* A favor pendiente: figura acá pero todavía no sumó al saldo (el pago original sigue en Mercado Pago). */}
                    {esAFavorPendiente(tx) && (
                      <Text style={[styles.txDate, { color: colors.primary[600] }]}>
                        A favor pendiente
                        {tx.metadata?.disponibleDesde ? ` · pasa a tu saldo el ${fechaDeLiquidacion(String(tx.metadata.disponibleDesde))}` : ''}
                      </Text>
                    )}
                    {/* De dónde sale el monto de un cobro por un trabajo (hallazgo 21 del informe UX). */}
                    <DesgloseDelCobroPlegable desglose={(tx as any).desglose} />
                  </View>
                  <Text
                    style={[
                      styles.txAmount,
                      { color: esAFavorPendiente(tx) ? colors.primary[600] : tx.amount >= 0 ? colors.success[500] : colors.danger[500] },
                    ]}
                  >
                    {tx.amount >= 0 ? '+' : ''}
                    {formatPrice(tx.amount)}
                  </Text>
                </View>
              ))
            )}
          </View>
        )}

        {/* Withdrawals List */}
        {activeTab === 'withdrawals' && (
          <View style={styles.listContainer}>
            {filteredWithdrawals.length === 0 ? (
              <View style={styles.emptyContainer}>
                <CreditCard size={48} color={themeColors.text.muted} />
                <Text style={[styles.emptyText, { color: themeColors.text.muted }]}>
                  Cuando pidas un retiro, lo vas a seguir desde acá
                </Text>
              </View>
            ) : (
              filteredWithdrawals.map((withdrawal) => (
                <View
                  key={withdrawal.id}
                  style={[styles.withdrawalItem, { backgroundColor: themeColors.card, borderColor: themeColors.border }]}
                >
                  <View style={styles.withdrawalHeader}>
                    <Text style={[styles.withdrawalAmount, { color: themeColors.text.primary }]}>
                      {formatPrice(withdrawal.amount)}
                    </Text>
                    <View style={styles.withdrawalStatus}>
                      {getWithdrawalStatusIcon(withdrawal.status)}
                      <Text style={[styles.withdrawalStatusText, { color: themeColors.text.secondary }]}>
                        {getWithdrawalStatusText(withdrawal.status)}
                      </Text>
                    </View>
                  </View>
                  <Text style={[styles.withdrawalDate, { color: themeColors.text.muted }]}>
                    {formatDate(withdrawal.createdAt)}
                  </Text>
                  {withdrawal.rejectionReason && (
                    <Text style={[styles.rejectionReason, { color: colors.danger[500] }]}>
                      Razón: {withdrawal.rejectionReason}
                    </Text>
                  )}
                </View>
              ))
            )}
          </View>
        )}

        {/* Invoices List */}
        {activeTab === 'invoices' && (
          <View style={styles.listContainer}>
            {invoices.length === 0 ? (
              <View style={styles.emptyContainer}>
                <FileText size={48} color={themeColors.text.muted} />
                <Text style={[styles.emptyText, { color: themeColors.text.muted }]}>
                  Tus facturas van a aparecer acá
                </Text>
              </View>
            ) : (
              invoices.map((invoice) => (
                <View
                  key={invoice.id}
                  style={[styles.invoiceItem, { backgroundColor: themeColors.card, borderColor: themeColors.border }]}
                >
                  <View style={styles.invoiceHeader}>
                    <View style={[styles.txIconContainer, { backgroundColor: themeColors.slate[50] }]}>
                      <FileText size={20} color={colors.primary[600]} />
                    </View>
                    <View style={styles.invoiceContent}>
                      <Text style={[styles.invoiceNumber, { color: themeColors.text.primary }]}>
                        {invoice.invoiceNumber}
                      </Text>
                      <Text style={[styles.invoiceType, { color: themeColors.text.secondary }]}>
                        {getInvoiceTypeText(invoice.type)}
                      </Text>
                      <Text style={[styles.txDate, { color: themeColors.text.muted }]}>
                        {formatDate(invoice.createdAt)}
                      </Text>
                    </View>
                    <View style={styles.invoiceRight}>
                      <Text style={[styles.invoiceTotal, { color: themeColors.text.primary }]}>
                        {formatPrice(invoice.total)}
                      </Text>
                      <TouchableOpacity
                        style={styles.downloadButton}
                        onPress={() => handleDownloadInvoice(invoice.id)}
                      >
                        <Download size={16} color={colors.primary[600]} />
                        <Text style={styles.downloadText}>PDF</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                </View>
              ))
            )}
          </View>
        )}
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
  scrollContent: {
    padding: spacing.lg,
    paddingBottom: spacing['3xl'],
  },
  balanceCard: {
    padding: spacing.xl,
    borderRadius: borderRadius['2xl'],
    marginBottom: spacing.lg,
  },
  balanceLabel: {
    color: 'rgba(255,255,255,0.8)',
    fontSize: fontSize.sm,
    marginBottom: spacing.xs,
  },
  balanceAmount: {
    color: '#fff',
    fontSize: fontSize['4xl'],
    fontWeight: fontWeight.bold,
    marginBottom: spacing.md,
  },
  pendingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    marginBottom: spacing.lg,
  },
  pendingText: {
    color: 'rgba(255,255,255,0.8)',
    fontSize: fontSize.sm,
  },
  withdrawButton: {
    backgroundColor: '#fff',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.md,
    borderRadius: borderRadius.lg,
  },
  withdrawButtonText: {
    color: colors.primary[600],
    fontSize: fontSize.base,
    fontWeight: fontWeight.semibold,
  },
  withdrawForm: {
    padding: spacing.lg,
    borderRadius: borderRadius.xl,
    borderWidth: 1,
    marginBottom: spacing.lg,
  },
  formTitle: {
    fontSize: fontSize.lg,
    fontWeight: fontWeight.semibold,
    marginBottom: spacing.lg,
  },
  inputLabel: {
    fontSize: fontSize.sm,
    fontWeight: fontWeight.medium,
    marginBottom: spacing.xs,
    marginTop: spacing.md,
  },
  input: {
    height: 48,
    borderRadius: borderRadius.lg,
    borderWidth: 1,
    paddingHorizontal: spacing.md,
    fontSize: fontSize.base,
  },
  formActions: {
    flexDirection: 'row',
    gap: spacing.md,
    marginTop: spacing.xl,
  },
  cancelButton: {
    flex: 1,
    height: 48,
    borderRadius: borderRadius.lg,
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  cancelButtonText: {
    fontSize: fontSize.base,
    fontWeight: fontWeight.medium,
  },
  submitButton: {
    flex: 1,
    height: 48,
    borderRadius: borderRadius.lg,
    backgroundColor: colors.primary[600],
    justifyContent: 'center',
    alignItems: 'center',
  },
  submitButtonText: {
    color: '#fff',
    fontSize: fontSize.base,
    fontWeight: fontWeight.semibold,
  },
  buttonDisabled: {
    opacity: 0.7,
  },
  listContainer: {
    gap: spacing.md,
  },
  emptyContainer: {
    alignItems: 'center',
    paddingVertical: spacing['3xl'],
  },
  emptyText: {
    fontSize: fontSize.base,
    marginTop: spacing.md,
  },
  transactionItem: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: spacing.md,
    borderRadius: borderRadius.lg,
    borderWidth: 1,
  },
  txIconContainer: {
    width: 40,
    height: 40,
    borderRadius: 20,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: spacing.md,
  },
  txContent: {
    flex: 1,
  },
  txDescription: {
    fontSize: fontSize.sm,
    fontWeight: fontWeight.medium,
    marginBottom: spacing.xs,
  },
  txDate: {
    fontSize: fontSize.xs,
  },
  txAmount: {
    fontSize: fontSize.base,
    fontWeight: fontWeight.semibold,
  },
  withdrawalItem: {
    padding: spacing.lg,
    borderRadius: borderRadius.lg,
    borderWidth: 1,
  },
  withdrawalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.xs,
  },
  withdrawalAmount: {
    fontSize: fontSize.lg,
    fontWeight: fontWeight.semibold,
  },
  withdrawalStatus: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  withdrawalStatusText: {
    fontSize: fontSize.sm,
  },
  withdrawalDate: {
    fontSize: fontSize.xs,
  },
  rejectionReason: {
    fontSize: fontSize.sm,
    marginTop: spacing.sm,
  },
  invoiceItem: {
    padding: spacing.md,
    borderRadius: borderRadius.lg,
    borderWidth: 1,
  },
  invoiceHeader: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  invoiceContent: {
    flex: 1,
  },
  invoiceNumber: {
    fontSize: fontSize.sm,
    fontWeight: fontWeight.semibold,
    marginBottom: 2,
  },
  invoiceType: {
    fontSize: fontSize.xs,
    marginBottom: 2,
  },
  invoiceRight: {
    alignItems: 'flex-end',
    gap: spacing.xs,
  },
  invoiceTotal: {
    fontSize: fontSize.base,
    fontWeight: fontWeight.semibold,
  },
  downloadButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    backgroundColor: colors.primary[50],
    borderRadius: borderRadius.md,
  },
  downloadText: {
    fontSize: fontSize.xs,
    fontWeight: fontWeight.medium,
    color: colors.primary[600],
  },
});
