// App.js - Contenedor Principal, Autenticación Real con Supabase y Control de Roles (RF01, RNF05)
// Autor: Fabián Andrés Peña González
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Platform,
  SafeAreaView,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { supabase, isSupabaseConfigured } from './src/services/supabaseClient';
import DenunciasComponent from './src/components/DenunciasComponent';
import AdopcionEducacionComponent from './src/components/AdopcionEducacionComponent';

export default function App() {
  const [cargandoSesion, setCargandoSesion] = useState(true);
  const [procesandoAuth, setProcesandoAuth] = useState(false);
  const [modoAuth, setModoAuth] = useState('login'); // 'login' | 'registro'

  // Estado de sesión real (Supabase Auth + tabla usuarios)
  const [sesion, setSesion] = useState(null);
  const [perfil, setPerfil] = useState(null); // { id, nombreCompleto, correo, rol, municipio, albergueId }
  const [moduloActivo, setModuloActivo] = useState('denuncias'); // 'denuncias' | 'adopcion'

  // Campos del formulario de autenticación
  const [correo, setCorreo] = useState('');
  const [contrasena, setContrasena] = useState('');
  const [nombreCompleto, setNombreCompleto] = useState('');
  const [municipio, setMunicipio] = useState('Bogotá D.C.');
  const [rolRegistro, setRolRegistro] = useState('ciudadano'); // 'ciudadano' | 'albergue'
  const [nombreAlbergue, setNombreAlbergue] = useState('');
  const [aceptaHabeasData, setAceptaHabeasData] = useState(false);

  // Consulta o inicializa el perfil del usuario autenticado en public.usuarios y public.albergues
  const sincronizarPerfilUsuario = async (user, datosRegistro = null) => {
    if (!supabase || !user) return null;

    const { data: existente, error: errorConsulta } = await supabase
      .from('usuarios')
      .select('id, nombre_completo, correo_electronico, municipio, acepta_habeas_data, roles(nombre)')
      .eq('id', user.id)
      .maybeSingle();

    if (errorConsulta) {
      throw errorConsulta;
    }

    let perfilFinal = existente;

    if (!perfilFinal) {
      const meta = user.user_metadata || {};
      const rolObjetivo = datosRegistro?.rol || meta.rol || 'ciudadano';
      const nombreObjetivo =
        (datosRegistro?.nombreCompleto || meta.nombre_completo || user.email?.split('@')[0] || 'Usuario').trim();
      const municipioObjetivo = datosRegistro?.municipio || meta.municipio || 'Bogotá D.C.';

      const { data: rolRow, error: errorRol } = await supabase
        .from('roles')
        .select('id, nombre')
        .eq('nombre', rolObjetivo)
        .single();

      if (errorRol) throw errorRol;

      const { data: creado, error: errorInsert } = await supabase
        .from('usuarios')
        .upsert(
          {
            id: user.id,
            nombre_completo: nombreObjetivo,
            correo_electronico: user.email,
            municipio: municipioObjetivo,
            rol_id: rolRow.id,
            acepta_habeas_data: true,
          },
          { onConflict: 'id' }
        )
        .select('id, nombre_completo, correo_electronico, municipio, acepta_habeas_data, roles(nombre)')
        .single();

      if (errorInsert) throw errorInsert;
      perfilFinal = creado;
    }

    const rolNombre = perfilFinal.roles?.nombre || 'ciudadano';
    let albergueId = null;

    if (rolNombre === 'albergue') {
      const { data: albergueExistente } = await supabase
        .from('albergues')
        .select('id')
        .eq('responsable_id', user.id)
        .limit(1)
        .maybeSingle();

      if (albergueExistente) {
        albergueId = albergueExistente.id;
      } else {
        const meta = user.user_metadata || {};
        const nombreRefugio = (
          datosRegistro?.nombreAlbergue ||
          meta.nombre_albergue ||
          `Albergue ${perfilFinal.nombre_completo}`
        ).trim();

        const { data: albergueCreado } = await supabase
          .from('albergues')
          .insert({
            responsable_id: user.id,
            nombre_albergue: nombreRefugio,
            municipio: perfilFinal.municipio || 'Bogotá D.C.',
            localidad_barrio: 'Corredor Bogotá–Soacha',
          })
          .select('id')
          .single();

        albergueId = albergueCreado?.id || null;
      }
    }

    return {
      id: perfilFinal.id,
      nombreCompleto: perfilFinal.nombre_completo,
      correo: perfilFinal.correo_electronico || user.email,
      rol: rolNombre,
      municipio: perfilFinal.municipio || 'Bogotá D.C.',
      albergueId,
    };
  };

  // Restaura la sesión persistida en SecureStore al reiniciar la aplicación
  useEffect(() => {
    let montado = true;

    const cargarSesionInicial = async () => {
      if (!isSupabaseConfigured || !supabase) {
        if (montado) setCargandoSesion(false);
        return;
      }

      try {
        const {
          data: { session },
        } = await supabase.auth.getSession();

        if (session?.user && montado) {
          setSesion(session);
          const datosPerfil = await sincronizarPerfilUsuario(session.user);
          if (montado) setPerfil(datosPerfil);
        }
      } catch (err) {
        console.warn('Error al restaurar sesión:', err?.message);
      } finally {
        if (montado) setCargandoSesion(false);
      }
    };

    cargarSesionInicial();

    if (!isSupabaseConfigured || !supabase) return undefined;

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(async (_event, nextSession) => {
      if (!montado) return;
      setSesion(nextSession);

      if (!nextSession?.user) {
        setPerfil(null);
        return;
      }

      try {
        const datosPerfil = await sincronizarPerfilUsuario(nextSession.user);
        if (montado) setPerfil(datosPerfil);
      } catch (err) {
        console.warn('Error al sincronizar perfil:', err?.message);
      }
    });

    return () => {
      montado = false;
      subscription?.unsubscribe();
    };
  }, []);

  const abrirLey1581 = async () => {
    try {
      await Linking.openURL(
        'https://www.funcionpublica.gov.co/eva/gestornormativo/norma.php?i=49981'
      );
    } catch (_e) {
      Alert.alert(
        'No se pudo abrir el enlace',
        'Consulta la Ley 1581 de 2012 en www.funcionpublica.gov.co (Gestor Normativo).'
      );
    }
  };

  const manejarAutenticacion = async () => {
    if (!isSupabaseConfigured || !supabase) {
      Alert.alert(
        'Supabase no configurado',
        'Verifica que el archivo .env tenga EXPO_PUBLIC_SUPABASE_URL y EXPO_PUBLIC_SUPABASE_ANON_KEY y reinicia Expo con "npx expo start -c".'
      );
      return;
    }

    const correoLimpio = correo.trim().toLowerCase();
    if (!correoLimpio || !correoLimpio.includes('@')) {
      Alert.alert('Correo inválido', 'Ingresa un correo electrónico válido.');
      return;
    }

    if (contrasena.length < 6) {
      Alert.alert('Contraseña muy corta', 'La contraseña debe tener al menos 6 caracteres.');
      return;
    }

    if (!aceptaHabeasData) {
      Alert.alert(
        'Consentimiento requerido (Ley 1581 de 2012)',
        'Debes autorizar el tratamiento de datos personales para ingresar a AnimalGuard.'
      );
      return;
    }

    if (modoAuth === 'registro' && !nombreCompleto.trim()) {
      Alert.alert('Campo obligatorio', 'Ingresa tu nombre completo.');
      return;
    }

    if (modoAuth === 'registro' && rolRegistro === 'albergue' && !nombreAlbergue.trim()) {
      Alert.alert('Campo obligatorio', 'Ingresa el nombre del albergue o fundación.');
      return;
    }

    setProcesandoAuth(true);

    try {
      if (modoAuth === 'registro') {
        const { data, error } = await supabase.auth.signUp({
          email: correoLimpio,
          password: contrasena,
          options: {
            data: {
              nombre_completo: nombreCompleto.trim(),
              rol: rolRegistro,
              municipio,
              nombre_albergue: rolRegistro === 'albergue' ? nombreAlbergue.trim() : null,
              acepta_habeas_data: true,
            },
          },
        });

        if (error) throw error;

        if (!data.session) {
          Alert.alert(
            'Cuenta creada',
            'Revisa tu correo para confirmar la cuenta y luego inicia sesión (o desactiva "Confirm email" en Supabase Auth para pruebas inmediatas).'
          );
          setModoAuth('login');
          return;
        }

        const datosPerfil = await sincronizarPerfilUsuario(data.user, {
          nombreCompleto: nombreCompleto.trim(),
          rol: rolRegistro,
          municipio,
          nombreAlbergue: nombreAlbergue.trim(),
        });

        setSesion(data.session);
        setPerfil(datosPerfil);
      } else {
        const { data, error } = await supabase.auth.signInWithPassword({
          email: correoLimpio,
          password: contrasena,
        });

        if (error) throw error;

        const datosPerfil = await sincronizarPerfilUsuario(data.user);
        setSesion(data.session);
        setPerfil(datosPerfil);
      }
    } catch (err) {
      Alert.alert('Error de autenticación', err?.message || 'No fue posible iniciar sesión.');
    } finally {
      setProcesandoAuth(false);
    }
  };

  const cerrarSesion = async () => {
    try {
      if (supabase) {
        await supabase.auth.signOut();
      }
    } finally {
      setSesion(null);
      setPerfil(null);
      setContrasena('');
      setAceptaHabeasData(false);
    }
  };

  if (cargandoSesion) {
    return (
      <SafeAreaView style={[styles.contenedor, styles.centrado]}>
        <StatusBar barStyle="light-content" backgroundColor="#1B4332" />
        <ActivityIndicator size="large" color="#1B4332" />
        <Text style={styles.textoCarga}>Verificando sesión segura en Supabase...</Text>
      </SafeAreaView>
    );
  }

  // PANTALLA DE AUTENTICACIÓN REAL, ROLES Y CONSENTIMIENTO HABEAS DATA (LEY 1581 DE 2012)
  if (!sesion || !perfil) {
    return (
      <SafeAreaView style={styles.contenedor}>
        <StatusBar barStyle="light-content" backgroundColor="#1B4332" />
        <ScrollView contentContainerStyle={styles.loginBox} keyboardShouldPersistTaps="handled">
          <Text style={styles.logoTitulo}>🐾 AnimalGuard</Text>
          <Text style={styles.subtitulo}>Bogotá D.C. – Soacha | Prototipo TRL 5 (Supabase)</Text>

          {!isSupabaseConfigured && (
            <View style={styles.alertaConfig}>
              <Text style={styles.alertaConfigTexto}>
                Configuración pendiente: agrega EXPO_PUBLIC_SUPABASE_URL y
                EXPO_PUBLIC_SUPABASE_ANON_KEY en el archivo .env y reinicia Expo.
              </Text>
            </View>
          )}

          <View style={styles.card}>
            <Text style={styles.cardTitulo}>Autenticación y Control de Privacidad (RF01)</Text>

            <View style={styles.fila}>
              <TouchableOpacity
                style={[styles.btnTab, modoAuth === 'login' && styles.btnTabActivo]}
                onPress={() => setModoAuth('login')}
              >
                <Text style={[styles.txtTab, modoAuth === 'login' && styles.txtTabActivo]}>
                  Iniciar sesión
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.btnTab, modoAuth === 'registro' && styles.btnTabActivo]}
                onPress={() => setModoAuth('registro')}
              >
                <Text style={[styles.txtTab, modoAuth === 'registro' && styles.txtTabActivo]}>
                  Crear cuenta
                </Text>
              </TouchableOpacity>
            </View>

            {modoAuth === 'registro' && (
              <>
                <Text style={styles.label}>Nombre completo:</Text>
                <TextInput
                  style={styles.input}
                  placeholder="Ej. Fabián Peña"
                  value={nombreCompleto}
                  onChangeText={setNombreCompleto}
                />

                <Text style={styles.label}>Rol del sistema (RNF05):</Text>
                <View style={styles.fila}>
                  <TouchableOpacity
                    style={[styles.btnRol, rolRegistro === 'ciudadano' && styles.btnRolActivo]}
                    onPress={() => setRolRegistro('ciudadano')}
                  >
                    <Text style={styles.txtRol}>Ciudadano</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.btnRol, rolRegistro === 'albergue' && styles.btnRolActivo]}
                    onPress={() => setRolRegistro('albergue')}
                  >
                    <Text style={styles.txtRol}>Albergue</Text>
                  </TouchableOpacity>
                </View>

                {rolRegistro === 'albergue' && (
                  <>
                    <Text style={styles.label}>Nombre del albergue o fundación:</Text>
                    <TextInput
                      style={styles.input}
                      placeholder="Ej. Refugio Patitas San Luis"
                      value={nombreAlbergue}
                      onChangeText={setNombreAlbergue}
                    />
                  </>
                )}

                <Text style={styles.label}>Municipio de residencia / operación:</Text>
                <View style={styles.fila}>
                  <TouchableOpacity
                    style={[styles.btnRol, municipio === 'Bogotá D.C.' && styles.btnRolActivo]}
                    onPress={() => setMunicipio('Bogotá D.C.')}
                  >
                    <Text style={styles.txtRol}>Bogotá D.C.</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.btnRol, municipio === 'Soacha' && styles.btnRolActivo]}
                    onPress={() => setMunicipio('Soacha')}
                  >
                    <Text style={styles.txtRol}>Soacha</Text>
                  </TouchableOpacity>
                </View>
              </>
            )}

            <Text style={styles.label}>Correo electrónico:</Text>
            <TextInput
              style={styles.input}
              placeholder="correo@ejemplo.com"
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              value={correo}
              onChangeText={setCorreo}
            />

            <Text style={styles.label}>Contraseña:</Text>
            <TextInput
              style={styles.input}
              placeholder="Mínimo 6 caracteres"
              secureTextEntry
              value={contrasena}
              onChangeText={setContrasena}
            />

            <View style={styles.avisoBox}>
              <Text style={styles.avisoTexto}>
                Aviso Ley 1581 de 2012: AnimalGuard autentica tu cuenta con tokens JWT en
                Supabase, aplica políticas RLS para restringir el acceso público y elimina
                metadatos EXIF de las evidencias. Actúa como canal de orientación preliminar,
                sin sustituir los canales oficiales (Fiscalía GELMA, IDPYBA o Inspecciones de
                Policía).
              </Text>
              <TouchableOpacity
                onPress={abrirLey1581}
                accessibilityRole="link"
                accessibilityLabel="Leer la Ley 1581 de 2012"
                accessibilityHint="Abre el texto oficial de la ley en el navegador"
                style={{ alignSelf: 'flex-start', minHeight: 40, justifyContent: 'center' }}
              >
                <Text style={styles.linkLey}>Leer la Ley 1581 de 2012</Text>
              </TouchableOpacity>
            </View>

            <TouchableOpacity
              style={styles.checkFila}
              onPress={() => setAceptaHabeasData(!aceptaHabeasData)}
            >
              <Text style={{ fontSize: 18, marginRight: 8 }}>
                {aceptaHabeasData ? '☑️' : '⬜'}
              </Text>
              <Text style={{ flex: 1, fontSize: 12 }}>
                Autorizo de forma previa, expresa e informada el tratamiento de mis datos
                personales conforme a la Ley 1581 de 2012.
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.btnPrimario,
                (!aceptaHabeasData || procesandoAuth) && { backgroundColor: '#94A3B8' },
              ]}
              disabled={!aceptaHabeasData || procesandoAuth}
              onPress={manejarAutenticacion}
            >
              {procesandoAuth ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text style={styles.txtBtnPrimario}>
                  {modoAuth === 'registro' ? 'Registrarme e ingresar' : 'Ingresar a AnimalGuard'}
                </Text>
              )}
            </TouchableOpacity>
          </View>
        </ScrollView>
      </SafeAreaView>
    );
  }

  // CONTENEDOR PRINCIPAL DE MÓDULOS (SESIÓN VERIFICADA EN SUPABASE)
  return (
    <SafeAreaView style={styles.contenedor}>
      <StatusBar barStyle="light-content" backgroundColor="#1B4332" />
      <View style={styles.header}>
        <View style={{ flex: 1, paddingRight: 10 }}>
          <Text style={styles.headerTitulo}>🐾 AnimalGuard</Text>
          <Text style={styles.headerSub} numberOfLines={1}>
            {perfil.nombreCompleto} ({perfil.rol.toUpperCase()})
          </Text>
        </View>
        <TouchableOpacity
          onPress={cerrarSesion}
          accessibilityRole="button"
          accessibilityLabel="Cerrar sesión"
          hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
          style={styles.btnLogout}
        >
          <MaterialCommunityIcons name="logout" size={18} color="#1B4332" />
          <Text style={styles.txtLogout}>Cerrar sesión</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.navBar}>
        <TouchableOpacity
          style={[styles.navItem, moduloActivo === 'denuncias' && styles.navItemActivo]}
          onPress={() => setModuloActivo('denuncias')}
        >
          <Text style={styles.navTexto}>📍 Denuncias y GPS</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.navItem, moduloActivo === 'adopcion' && styles.navItemActivo]}
          onPress={() => setModuloActivo('adopcion')}
        >
          <Text style={styles.navTexto}>🐶 Adopción y Leyes</Text>
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={{ padding: 14 }}>
        {moduloActivo === 'denuncias' ? (
          <DenunciasComponent
            usuarioId={perfil.id}
            nombreUsuario={perfil.nombreCompleto}
            correoUsuario={perfil.correo}
            rolUsuario={perfil.rol}
          />
        ) : (
          <AdopcionEducacionComponent
            usuarioId={perfil.id}
            nombreUsuario={perfil.nombreCompleto}
            correoUsuario={perfil.correo}
            rolUsuario={perfil.rol}
            municipioUsuario={perfil.municipio}
            albergueId={perfil.albergueId}
          />
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  contenedor: {
    flex: 1,
    backgroundColor: '#F4F6F8',
    paddingTop: Platform.OS === 'android' ? StatusBar.currentHeight : 0,
  },
  centrado: { justifyContent: 'center', alignItems: 'center', padding: 20 },
  textoCarga: { marginTop: 12, color: '#1B4332', fontWeight: '600' },
  loginBox: { padding: 20 },
  logoTitulo: {
    fontSize: 28,
    fontWeight: 'bold',
    color: '#1B4332',
    textAlign: 'center',
    marginTop: 8,
  },
  subtitulo: {
    fontSize: 12,
    color: '#52796F',
    textAlign: 'center',
    marginBottom: 15,
  },
  alertaConfig: {
    backgroundColor: '#FEF3C7',
    borderColor: '#F59E0B',
    borderWidth: 1,
    borderRadius: 8,
    padding: 10,
    marginBottom: 12,
  },
  alertaConfigTexto: { fontSize: 12, color: '#92400E' },
  card: {
    backgroundColor: '#FFF',
    borderRadius: 10,
    padding: 15,
    elevation: 2,
  },
  cardTitulo: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#1B4332',
    marginBottom: 10,
  },
  fila: { flexDirection: 'row', gap: 8, marginVertical: 6 },
  btnTab: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 8,
    backgroundColor: '#E2E8F0',
    alignItems: 'center',
  },
  btnTabActivo: { backgroundColor: '#1B4332' },
  txtTab: { fontWeight: 'bold', color: '#334155', fontSize: 12 },
  txtTabActivo: { color: '#FFFFFF' },
  label: { fontSize: 12, fontWeight: 'bold', marginTop: 8, marginBottom: 4, color: '#1E293B' },
  input: {
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 8,
    padding: 10,
    backgroundColor: '#FAFAFA',
  },
  btnRol: {
    flex: 1,
    padding: 10,
    borderWidth: 1,
    borderColor: '#2D6A4F',
    borderRadius: 8,
    alignItems: 'center',
  },
  btnRolActivo: { backgroundColor: '#D8F3DC' },
  txtRol: { fontWeight: 'bold', color: '#1B4332', fontSize: 12 },
  avisoBox: {
    backgroundColor: '#EDF2F7',
    padding: 10,
    borderRadius: 8,
    marginVertical: 10,
  },
  avisoTexto: { fontSize: 11, color: '#4A5568', lineHeight: 16 },
  linkLey: {
    color: '#1B4332',
    fontSize: 12,
    fontWeight: 'bold',
    textDecorationLine: 'underline',
  },
  checkFila: { flexDirection: 'row', alignItems: 'center', marginVertical: 8 },
  btnPrimario: {
    backgroundColor: '#1B4332',
    padding: 13,
    borderRadius: 8,
    alignItems: 'center',
    marginTop: 8,
  },
  txtBtnPrimario: { color: '#FFF', fontWeight: 'bold' },
  header: {
    backgroundColor: '#1B4332',
    padding: 14,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  headerTitulo: { color: '#FFF', fontSize: 18, fontWeight: 'bold' },
  headerSub: { color: '#D8F3DC', fontSize: 11 },
  btnLogout: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 40,
    paddingHorizontal: 14,
    borderRadius: 999,
    backgroundColor: '#FFFFFF',
  },
  txtLogout: { color: '#1B4332', fontSize: 13, fontWeight: 'bold' },
  navBar: { flexDirection: 'row', backgroundColor: '#2D6A4F' },
  navItem: { flex: 1, paddingVertical: 12, alignItems: 'center' },
  navItemActivo: {
    borderBottomWidth: 3,
    borderBottomColor: '#95D5B2',
    backgroundColor: '#1B4332',
  },
  navTexto: { color: '#FFF', fontSize: 12, fontWeight: 'bold' },
});