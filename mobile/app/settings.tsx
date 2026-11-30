import { useState, useEffect, useRef } from 'react';
import Pestanas, { MARGEN_DE_PESTANAS } from '../components/ui/Pestanas';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  Switch,
  Alert,
  TextInput,
  ActivityIndicator,
} from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  ArrowLeft,
  Bell,
  Moon,
  Shield,
  HelpCircle,
  FileText,
  LogOut,
  ChevronRight,
  Smartphone,
  Mail,
  Lock,
  Trash2,
  Building2,
  MapPin,
  Save,
  AtSign,
} from 'lucide-react-native';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import { updateSettings } from '../services/auth';
import { post } from '../services/api';
import { colors, spacing, borderRadius, fontSize, fontWeight } from '../constants/theme';
import AttentionDot from '../components/AttentionDot';
import CredibilityBadge from '../components/CredibilityBadge';
import PhoneVerification from '../components/PhoneVerification';
import SelectorDeBanco from '../components/SelectorDeBanco';
import CuentasVinculadas from '../components/CuentasVinculadas';
import CodigoDeFamilia from '../components/CodigoDeFamilia';
import DireccionConSugerencias from '../components/DireccionConSugerencias';
import { usePendingTasks, type SettingsSection } from '../hooks/usePendingTasks';

type SettingsTab = 'general' | 'verificacion' | 'seguridad' | 'banking' | 'address';

export default function SettingsScreen() {
  const router = useRouter();
  const { isDarkMode, themeMode, setThemeMode, colors: themeColors } = useTheme();
  const { logout, user, refreshUser } = useAuth();

  const { section, tab } = useLocalSearchParams<{ section?: string; tab?: string }>();
  const { pending, countFor } = usePendingTasks();
  const scrollRef = useRef<React.ElementRef<typeof ScrollView>>(null);

  const [activeTab, setActiveTab] = useState<SettingsTab>('general');
  const [saving, setSaving] = useState(false);

  const basicTasks = pending.filter((task) => task.section === 'basic');

  // Mobile settings has its own tab names; map them onto the shared registry.
  const SECTION_OF_TAB: Record<SettingsTab, SettingsSection | null> = {
    general: null,
    verificacion: 'basic',
    seguridad: null,
    banking: 'banking',
    address: null,
  };

  const tabDotFor = (tab: SettingsTab) => {
    const target = SECTION_OF_TAB[tab];
    if (!target) return null;
    const count = countFor(target);
    if (!count) return null;
    const priority = pending.find((task) => task.section === target)?.priority ?? null;
    return (
      <AttentionDot
        priority={priority}
        count={count}
        ringColor={themeColors.background}
        style={{ marginLeft: 6 }}
      />
    );
  };

  // Deep links: /settings?section=verificacion (el rastro de atención) y /settings?tab=seguridad (al volver de enlazar Google o X).
  useEffect(() => {
    if (section === 'verificacion') setActiveTab('verificacion');
    else if (tab === 'seguridad') setActiveTab('seguridad');
  }, [section, tab]);

  const [notifications, setNotifications] = useState({
    push: true,
    email: true,
    messages: true,
    jobs: true,
    contracts: true,
  });

  // Banking info
  const [bankingInfo, setBankingInfo] = useState({
    cbu: user?.bankingInfo?.cbu || '',
    alias: user?.bankingInfo?.alias || '',
    bankName: user?.bankingInfo?.bankName || '',
    accountHolder: user?.bankingInfo?.accountHolder || '',
    accountType: user?.bankingInfo?.accountType || 'savings',
  });

  // Address
  const [cpSugerido, setCpSugerido] = useState<string | null>(null);
  const [address, setAddress] = useState({
    street: user?.address?.street || '',
    city: user?.address?.city || '',
    state: user?.address?.state || '',
    postalCode: user?.address?.postalCode || '',
    country: user?.address?.country || 'Argentina',
  });

  const saveBankingInfo = async () => {
    if (bankingInfo.cbu && bankingInfo.cbu.length !== 22) {
      Alert.alert('Error', 'El CBU debe tener 22 digitos');
      return;
    }
    setSaving(true);
    try {
      const res = await updateSettings({ bankingInfo });
      if (res.success) {
        if (refreshUser) await refreshUser();
        Alert.alert('Guardado', 'Informacion bancaria actualizada');
      } else {
        Alert.alert('Error', (res as any).message || 'No se pudo guardar');
      }
    } catch {
      Alert.alert('Error', 'Error de conexion');
    } finally {
      setSaving(false);
    }
  };

  const saveAddress = async () => {
    setSaving(true);
    try {
      const res = await updateSettings({ address });
      if (res.success) {
        if (refreshUser) await refreshUser();
        Alert.alert('Guardado', 'Direccion actualizada');
      } else {
        Alert.alert('Error', (res as any).message || 'No se pudo guardar');
      }
    } catch {
      Alert.alert('Error', 'Error de conexion');
    } finally {
      setSaving(false);
    }
  };

  const handleLogout = () => {
    Alert.alert(
      'Cerrar sesión',
      '¿Estás seguro de que quieres cerrar sesión?',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Cerrar sesión',
          style: 'destructive',
          onPress: async () => {
            await logout();
            router.replace('/(auth)/login');
          },
        },
      ]
    );
  };

  const cerrarTodasLasSesiones = () => {
    Alert.alert('Cerrar sesión en todos los dispositivos', 'Se cierra en todos lados, incluido este teléfono: vas a tener que ingresar de nuevo.', [
      { text: 'Volver', style: 'cancel' },
      {
        text: 'Cerrar todas',
        style: 'destructive',
        onPress: async () => {
          const res: any = await post('/auth/logout-all', {});
          if (!res.success) {
            Alert.alert('No se pudieron cerrar', res.message || 'Probá de nuevo.');
            return;
          }
          await logout();
          router.replace('/(auth)/login' as any);
        },
      },
    ]);
  };

  const handleEmailChangeRequest = () => {
    Alert.alert(
      'Cambiar email',
      'Para cambiar tu email, tenemos que confirmar que sos vos. Se creará un ticket de soporte y nuestro equipo te contactará.\n\n¿Querés continuar?',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Solicitar cambio',
          onPress: async () => {
            try {
              const res = await post<any>('/tickets', {
                subject: 'Solicitud de cambio de email',
                message: `El usuario ${user?.name} (${user?.email}) solicita cambiar su dirección de email. Por favor verificar identidad antes de proceder.`,
                category: 'support',
                priority: 'medium',
              });
              if (res.success) {
                Alert.alert('Solicitud enviada', 'Creamos un ticket de soporte. Nuestro equipo te contactará para confirmar que sos vos y completar el cambio.');
              } else {
                Alert.alert('Error', (res as any).message || 'No se pudo crear la solicitud');
              }
            } catch {
              Alert.alert('Error', 'Error de conexión. Intentá de nuevo.');
            }
          },
        },
      ]
    );
  };

  const handleDeleteAccount = () => {
    Alert.alert(
      'Eliminar cuenta',
      'Esta acción es irreversible. ¿Estás seguro de que quieres eliminar tu cuenta?',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Eliminar',
          style: 'destructive',
          onPress: () => {
            Alert.alert('Contactar soporte', 'Para eliminar tu cuenta, contacta a support@doapparg.com');
          },
        },
      ]
    );
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: themeColors.background }]}>
      {/* Header */}
      <View style={[styles.topBar, { borderBottomColor: themeColors.border }]}>
        <TouchableOpacity onPress={() => router.canGoBack() ? router.back() : router.replace('/(tabs)/profile')} style={styles.backButton}>
          <ArrowLeft size={24} color={themeColors.text.primary} />
        </TouchableOpacity>
        <Text style={[styles.topBarTitle, { color: themeColors.text.primary }]}>
          Configuración
        </Text>
        <View style={{ width: 40 }} />
      </View>

      {/* Tab Selector */}
      <Pestanas
        estilo={MARGEN_DE_PESTANAS}
        etiqueta="Secciones de configuración"
        valor={activeTab}
        onCambiar={setActiveTab}
        opciones={([
          { id: 'general' as SettingsTab, texto: 'General' },
          { id: 'verificacion' as SettingsTab, texto: 'Verificación' },
          { id: 'seguridad' as SettingsTab, texto: 'Seguridad' },
          { id: 'banking' as SettingsTab, texto: 'Bancaria' },
          { id: 'address' as SettingsTab, texto: 'Dirección' },
        ]).map((o) => ({ ...o, extra: tabDotFor(o.id) }))}
      />

      <ScrollView
        ref={scrollRef}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Banking Tab */}
        {activeTab === 'banking' && (
          <View style={styles.section}>
            <Text style={[styles.sectionTitle, { color: themeColors.text.muted }]}>Informacion bancaria</Text>
            <View style={[styles.card, { backgroundColor: themeColors.card, borderColor: themeColors.border }]}>
              <View style={styles.inputGroup}>
                <Text style={[styles.inputLabel, { color: themeColors.text.secondary }]}>CBU (22 digitos)</Text>
                <TextInput
                  style={[styles.textInput, { color: themeColors.text.primary, borderColor: themeColors.border }]}
                  value={bankingInfo.cbu}
                  onChangeText={(v) => setBankingInfo({ ...bankingInfo, cbu: v.replace(/\D/g, '').slice(0, 22) })}
                  keyboardType="numeric"
                  placeholder="0000000000000000000000"
                  placeholderTextColor={themeColors.text.muted}
                  maxLength={22}
                />
              </View>
              <View style={styles.inputGroup}>
                <Text style={[styles.inputLabel, { color: themeColors.text.secondary }]}>Alias</Text>
                <TextInput
                  style={[styles.textInput, { color: themeColors.text.primary, borderColor: themeColors.border }]}
                  value={bankingInfo.alias}
                  onChangeText={(v) => setBankingInfo({ ...bankingInfo, alias: v })}
                  placeholder="mi.alias.mp"
                  placeholderTextColor={themeColors.text.muted}
                />
              </View>
              <View style={styles.inputGroup}>
                <Text style={[styles.inputLabel, { color: themeColors.text.secondary }]}>Nombre del banco</Text>
                <SelectorDeBanco
                  value={bankingInfo.bankName}
                  onChange={(v) => setBankingInfo({ ...bankingInfo, bankName: v })}
                  cbu={bankingInfo.cbu}
                />
              </View>
              <View style={styles.inputGroup}>
                <Text style={[styles.inputLabel, { color: themeColors.text.secondary }]}>Titular de la cuenta</Text>
                <TextInput
                  style={[styles.textInput, { color: themeColors.text.primary, borderColor: themeColors.border }]}
                  value={bankingInfo.accountHolder}
                  onChangeText={(v) => setBankingInfo({ ...bankingInfo, accountHolder: v })}
                  placeholder="Nombre completo"
                  placeholderTextColor={themeColors.text.muted}
                />
              </View>
              <TouchableOpacity
                style={[styles.saveBtn, { backgroundColor: colors.primary[600] }, saving && { opacity: 0.6 }]}
                onPress={saveBankingInfo}
                disabled={saving}
              >
                {saving ? (
                  <ActivityIndicator color="#fff" size="small" />
                ) : (
                  <>
                    <Save size={16} color="#fff" />
                    <Text style={styles.saveBtnText}>Guardar</Text>
                  </>
                )}
              </TouchableOpacity>
            </View>
          </View>
        )}

        {/* Address Tab */}
        {activeTab === 'address' && (
          <View style={styles.section}>
            <Text style={[styles.sectionTitle, { color: themeColors.text.muted }]}>Direccion</Text>
            <View style={[styles.card, { backgroundColor: themeColors.card, borderColor: themeColors.border }]}>
              <View style={styles.inputGroup}>
                <Text style={[styles.inputLabel, { color: themeColors.text.secondary }]}>Calle y numero</Text>
                <DireccionConSugerencias
                  style={[styles.textInput, { color: themeColors.text.primary, borderColor: themeColors.border }]}
                  value={address.street}
                  onChangeText={(v) => setAddress({ ...address, street: v })}
                  // Elegir una sugerencia completa la calle, la ciudad y la provincia; con la dirección completa, también sugiere el código postal
                  onSelect={(sug) => { setAddress((a) => ({ ...a, street: sug.calle, city: sug.ciudad || a.city, state: sug.provincia || a.state })); setCpSugerido(null); }}
                  onCodigoPostal={(cp) => { setCpSugerido(cp); setAddress((a) => ({ ...a, postalCode: a.postalCode || cp })); }}
                  placeholder="Av. Corrientes 1234"
                  placeholderTextColor={themeColors.text.muted}
                />
              </View>
              <View style={styles.inputGroup}>
                <Text style={[styles.inputLabel, { color: themeColors.text.secondary }]}>Ciudad</Text>
                <TextInput
                  style={[styles.textInput, { color: themeColors.text.primary, borderColor: themeColors.border }]}
                  value={address.city}
                  onChangeText={(v) => setAddress({ ...address, city: v })}
                  placeholder="Buenos Aires"
                  placeholderTextColor={themeColors.text.muted}
                />
              </View>
              <View style={styles.inputGroup}>
                <Text style={[styles.inputLabel, { color: themeColors.text.secondary }]}>Provincia</Text>
                <TextInput
                  style={[styles.textInput, { color: themeColors.text.primary, borderColor: themeColors.border }]}
                  value={address.state}
                  onChangeText={(v) => setAddress({ ...address, state: v })}
                  placeholder="CABA"
                  placeholderTextColor={themeColors.text.muted}
                />
              </View>
              <View style={styles.inputGroup}>
                <Text style={[styles.inputLabel, { color: themeColors.text.secondary }]}>Codigo postal</Text>
                <TextInput
                  style={[styles.textInput, { color: themeColors.text.primary, borderColor: themeColors.border }]}
                  value={address.postalCode}
                  onChangeText={(v) => setAddress({ ...address, postalCode: v })}
                  placeholder="C1043"
                  placeholderTextColor={themeColors.text.muted}
                />
                {cpSugerido && address.postalCode !== cpSugerido && (
                  <TouchableOpacity onPress={() => setAddress((a) => ({ ...a, postalCode: cpSugerido }))}>
                    <Text style={{ color: colors.primary[600], fontSize: 12, marginTop: 4 }}>Sugerido por la ubicación: {cpSugerido} · usar</Text>
                  </TouchableOpacity>
                )}
                {cpSugerido && address.postalCode === cpSugerido && <Text style={{ color: themeColors.text.muted, fontSize: 12, marginTop: 4 }}>Sugerido según la ubicación de la dirección: revisalo.</Text>}
              </View>
              <TouchableOpacity
                style={[styles.saveBtn, { backgroundColor: colors.primary[600] }, saving && { opacity: 0.6 }]}
                onPress={saveAddress}
                disabled={saving}
              >
                {saving ? (
                  <ActivityIndicator color="#fff" size="small" />
                ) : (
                  <>
                    <Save size={16} color="#fff" />
                    <Text style={styles.saveBtnText}>Guardar</Text>
                  </>
                )}
              </TouchableOpacity>
            </View>
          </View>
        )}

        {activeTab === 'verificacion' && <>
        {/* Verification — end of the attention trail (Perfil → Configuración → acá) */}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: themeColors.text.muted }]}>
            Verificar mi perfil
          </Text>
          <View style={[styles.card, { backgroundColor: themeColors.card, borderColor: themeColors.border }]}>
            <View style={{ padding: spacing.md, gap: spacing.sm }}>
              <CredibilityBadge credibility={user?.credibility} variant="full" />

              {basicTasks.length > 0 && (
                <View style={{ gap: spacing.xs, marginTop: spacing.sm }}>
                  <Text style={[styles.inputLabel, { color: themeColors.text.secondary }]}>
                    Te falta completar:
                  </Text>
                  {basicTasks.map((task) => (
                    <View key={task.id} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm }}>
                      <AttentionDot
                        priority={task.priority}
                        ringColor={themeColors.card}
                        style={{ marginTop: 5 }}
                      />
                      <View style={{ flex: 1 }}>
                        <Text style={{ color: themeColors.text.primary, fontSize: fontSize.sm, fontWeight: fontWeight.medium }}>
                          {task.label}
                          {task.status === 'in_review' ? ' — en revisión' : ''}
                          {task.status === 'rejected' ? ' — rechazado' : ''}
                        </Text>
                        <Text style={{ color: themeColors.text.muted, fontSize: fontSize.xs }}>
                          {task.desc}
                        </Text>
                      </View>
                    </View>
                  ))}
                </View>
              )}

              {/* Con la versión real: en la beta el servidor no ofrece la verificación del teléfono */}
              {!!user?.capabilities?.phoneVerification && (
                <View style={{ marginTop: spacing.sm }}>
                  <PhoneVerification
                    phone={user?.phone}
                    verified={user?.phoneVerified}
                    onVerified={() => refreshUser?.()}
                  />
                </View>
              )}
            </View>
          </View>
        </View>

        </>}

        {activeTab === 'seguridad' && <>
        {/* Security */}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: themeColors.text.muted }]}>
            Seguridad
          </Text>
          <View style={[styles.card, { backgroundColor: themeColors.card, borderColor: themeColors.border }]}>
            <TouchableOpacity
              style={styles.settingRow}
              onPress={() => router.push('/cambiar-contrasena' as any)}
            >
              <View style={styles.settingLeft}>
                <Lock size={20} color={themeColors.text.secondary} />
                <Text style={[styles.settingLabel, { color: themeColors.text.primary }]}>
                  Cambiar contraseña
                </Text>
              </View>
              <ChevronRight size={20} color={themeColors.text.muted} />
            </TouchableOpacity>

            <View style={[styles.divider, { backgroundColor: themeColors.border }]} />

            <TouchableOpacity style={styles.settingRow} onPress={cerrarTodasLasSesiones} accessibilityRole="button">
              <View style={styles.settingLeft}>
                <LogOut size={20} color={themeColors.text.secondary} />
                <Text style={[styles.settingLabel, { color: themeColors.text.primary }]}>
                  Cerrar sesión en todos los dispositivos
                </Text>
              </View>
              <ChevronRight size={20} color={themeColors.text.muted} />
            </TouchableOpacity>

            <View style={[styles.divider, { backgroundColor: themeColors.border }]} />

            <TouchableOpacity
              style={styles.settingRow}
              onPress={handleEmailChangeRequest}
            >
              <View style={styles.settingLeft}>
                <AtSign size={20} color={themeColors.text.secondary} />
                <View>
                  <Text style={[styles.settingLabel, { color: themeColors.text.primary }]}>
                    Cambiar email
                  </Text>
                  <Text style={[styles.settingValue, { color: themeColors.text.muted }]}>
                    Requiere verificación de identidad
                  </Text>
                </View>
              </View>
              <ChevronRight size={20} color={themeColors.text.muted} />
            </TouchableOpacity>

            <View style={[styles.divider, { backgroundColor: themeColors.border }]} />

            <TouchableOpacity
              style={styles.settingRow}
              onPress={() => Alert.alert('Autenticación de dos factores', 'Próximamente')}
            >
              <View style={styles.settingLeft}>
                <Shield size={20} color={themeColors.text.secondary} />
                <Text style={[styles.settingLabel, { color: themeColors.text.primary }]}>
                  Autenticación de dos factores
                </Text>
              </View>
              <ChevronRight size={20} color={themeColors.text.muted} />
            </TouchableOpacity>
          </View>
        </View>

        {/* Cuentas enlazadas: Google y X */}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: themeColors.text.muted }]}>
            Ingreso con Google o X
          </Text>
          <View style={[styles.card, { backgroundColor: themeColors.card, borderColor: themeColors.border }]}>
            <CuentasVinculadas />
          </View>
          <View style={[styles.card, { backgroundColor: themeColors.card, borderColor: themeColors.border, marginTop: spacing.md }]}>
            <CodigoDeFamilia />
          </View>
        </View>
        </>}

        {activeTab === 'general' && <>
        {/* Appearance */}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: themeColors.text.muted }]}>
            Apariencia
          </Text>
          <View style={[styles.card, { backgroundColor: themeColors.card, borderColor: themeColors.border }]}>
            <View style={styles.settingRow}>
              <View style={styles.settingLeft}>
                <Moon size={20} color={themeColors.text.secondary} />
                <Text style={[styles.settingLabel, { color: themeColors.text.primary }]}>
                  Modo oscuro
                </Text>
              </View>
              <Switch
                value={isDarkMode}
                onValueChange={() => setThemeMode(isDarkMode ? 'light' : 'dark')}
                trackColor={{ false: colors.slate[300], true: colors.primary[600] }}
                thumbColor="#fff"
              />
            </View>

            <View style={[styles.divider, { backgroundColor: themeColors.border }]} />

            <TouchableOpacity
              style={styles.settingRow}
              onPress={() => {
                Alert.alert(
                  'Tema',
                  'Selecciona el tema de la aplicación',
                  [
                    { text: 'Claro', onPress: () => setThemeMode('light') },
                    { text: 'Oscuro', onPress: () => setThemeMode('dark') },
                    { text: 'Sistema', onPress: () => setThemeMode('system') },
                  ]
                );
              }}
            >
              <View style={styles.settingLeft}>
                <Smartphone size={20} color={themeColors.text.secondary} />
                <View>
                  <Text style={[styles.settingLabel, { color: themeColors.text.primary }]}>
                    Seguir tema del sistema
                  </Text>
                  <Text style={[styles.settingValue, { color: themeColors.text.muted }]}>
                    {themeMode === 'system' ? 'Activado' : 'Desactivado'}
                  </Text>
                </View>
              </View>
              <ChevronRight size={20} color={themeColors.text.muted} />
            </TouchableOpacity>
          </View>
        </View>

        {/* Notifications */}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: themeColors.text.muted }]}>
            Notificaciones
          </Text>
          <View style={[styles.card, { backgroundColor: themeColors.card, borderColor: themeColors.border }]}>
            <View style={styles.settingRow}>
              <View style={styles.settingLeft}>
                <Bell size={20} color={themeColors.text.secondary} />
                <Text style={[styles.settingLabel, { color: themeColors.text.primary }]}>
                  Notificaciones push
                </Text>
              </View>
              <Switch
                value={notifications.push}
                onValueChange={(value) => setNotifications({ ...notifications, push: value })}
                trackColor={{ false: colors.slate[300], true: colors.primary[600] }}
                thumbColor="#fff"
              />
            </View>

            <View style={[styles.divider, { backgroundColor: themeColors.border }]} />

            <View style={styles.settingRow}>
              <View style={styles.settingLeft}>
                <Mail size={20} color={themeColors.text.secondary} />
                <Text style={[styles.settingLabel, { color: themeColors.text.primary }]}>
                  Notificaciones por email
                </Text>
              </View>
              <Switch
                value={notifications.email}
                onValueChange={(value) => setNotifications({ ...notifications, email: value })}
                trackColor={{ false: colors.slate[300], true: colors.primary[600] }}
                thumbColor="#fff"
              />
            </View>

            <View style={[styles.divider, { backgroundColor: themeColors.border }]} />

            <View style={styles.settingRow}>
              <View style={styles.settingLeft}>
                <Text style={[styles.settingLabel, { color: themeColors.text.primary, marginLeft: 28 }]}>
                  Mensajes nuevos
                </Text>
              </View>
              <Switch
                value={notifications.messages}
                onValueChange={(value) => setNotifications({ ...notifications, messages: value })}
                trackColor={{ false: colors.slate[300], true: colors.primary[600] }}
                thumbColor="#fff"
              />
            </View>

            <View style={[styles.divider, { backgroundColor: themeColors.border }]} />

            <View style={styles.settingRow}>
              <View style={styles.settingLeft}>
                <Text style={[styles.settingLabel, { color: themeColors.text.primary, marginLeft: 28 }]}>
                  Actualizaciones de trabajos
                </Text>
              </View>
              <Switch
                value={notifications.jobs}
                onValueChange={(value) => setNotifications({ ...notifications, jobs: value })}
                trackColor={{ false: colors.slate[300], true: colors.primary[600] }}
                thumbColor="#fff"
              />
            </View>

            <View style={[styles.divider, { backgroundColor: themeColors.border }]} />

            <View style={styles.settingRow}>
              <View style={styles.settingLeft}>
                <Text style={[styles.settingLabel, { color: themeColors.text.primary, marginLeft: 28 }]}>
                  Actualizaciones de contratos
                </Text>
              </View>
              <Switch
                value={notifications.contracts}
                onValueChange={(value) => setNotifications({ ...notifications, contracts: value })}
                trackColor={{ false: colors.slate[300], true: colors.primary[600] }}
                thumbColor="#fff"
              />
            </View>
          </View>
        </View>

        {/* Help */}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: themeColors.text.muted }]}>
            Ayuda
          </Text>
          <View style={[styles.card, { backgroundColor: themeColors.card, borderColor: themeColors.border }]}>
            <TouchableOpacity
              style={styles.settingRow}
              onPress={() => router.push('/help')}
            >
              <View style={styles.settingLeft}>
                <HelpCircle size={20} color={themeColors.text.secondary} />
                <Text style={[styles.settingLabel, { color: themeColors.text.primary }]}>
                  Centro de ayuda
                </Text>
              </View>
              <ChevronRight size={20} color={themeColors.text.muted} />
            </TouchableOpacity>

            <View style={[styles.divider, { backgroundColor: themeColors.border }]} />

            <TouchableOpacity
              style={styles.settingRow}
              onPress={() => router.push('/legal/terms')}
            >
              <View style={styles.settingLeft}>
                <FileText size={20} color={themeColors.text.secondary} />
                <Text style={[styles.settingLabel, { color: themeColors.text.primary }]}>
                  Términos de servicio
                </Text>
              </View>
              <ChevronRight size={20} color={themeColors.text.muted} />
            </TouchableOpacity>

            <View style={[styles.divider, { backgroundColor: themeColors.border }]} />

            <TouchableOpacity
              style={styles.settingRow}
              onPress={() => router.push('/legal/privacy')}
            >
              <View style={styles.settingLeft}>
                <FileText size={20} color={themeColors.text.secondary} />
                <Text style={[styles.settingLabel, { color: themeColors.text.primary }]}>
                  Política de privacidad
                </Text>
              </View>
              <ChevronRight size={20} color={themeColors.text.muted} />
            </TouchableOpacity>
          </View>
        </View>

        {/* Account */}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: themeColors.text.muted }]}>
            Cuenta
          </Text>
          <View style={[styles.card, { backgroundColor: themeColors.card, borderColor: themeColors.border }]}>
            <TouchableOpacity style={styles.settingRow} onPress={handleLogout}>
              <View style={styles.settingLeft}>
                <LogOut size={20} color={colors.danger[500]} />
                <Text style={[styles.settingLabel, { color: colors.danger[500] }]}>
                  Cerrar sesión
                </Text>
              </View>
            </TouchableOpacity>

            <View style={[styles.divider, { backgroundColor: themeColors.border }]} />

            <TouchableOpacity style={styles.settingRow} onPress={handleDeleteAccount}>
              <View style={styles.settingLeft}>
                <Trash2 size={20} color={colors.danger[500]} />
                <Text style={[styles.settingLabel, { color: colors.danger[500] }]}>
                  Eliminar cuenta
                </Text>
              </View>
            </TouchableOpacity>
          </View>
        </View>

        {/* Version */}
        <Text style={[styles.version, { color: themeColors.text.muted }]}>
          DoApp v1.0.0
        </Text>
        </>}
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
  scrollContent: {
    padding: spacing.lg,
    paddingBottom: spacing['3xl'],
  },
  section: {
    marginBottom: spacing.xl,
  },
  sectionTitle: {
    fontSize: fontSize.xs,
    fontWeight: fontWeight.semibold,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: spacing.sm,
    marginLeft: spacing.sm,
  },
  card: {
    borderRadius: borderRadius.xl,
    borderWidth: 1,
    overflow: 'hidden',
  },
  settingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    minHeight: 52,
  },
  settingLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    flex: 1,
  },
  settingLabel: {
    fontSize: fontSize.base,
    fontWeight: fontWeight.medium,
  },
  settingValue: {
    fontSize: fontSize.sm,
    marginTop: 2,
  },
  divider: {
    height: 1,
    marginLeft: spacing.lg + 28,
  },
  version: {
    fontSize: fontSize.sm,
    textAlign: 'center',
    marginTop: spacing.lg,
  },
  inputGroup: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  inputLabel: {
    fontSize: fontSize.xs,
    fontWeight: fontWeight.medium,
    marginBottom: spacing.xs,
  },
  textInput: {
    borderWidth: 1,
    borderRadius: borderRadius.lg,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    fontSize: fontSize.base,
  },
  saveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    marginHorizontal: spacing.lg,
    marginVertical: spacing.md,
    paddingVertical: spacing.md,
    borderRadius: borderRadius.lg,
  },
  saveBtnText: {
    color: '#fff',
    fontSize: fontSize.sm,
    fontWeight: fontWeight.semibold,
  },
});
