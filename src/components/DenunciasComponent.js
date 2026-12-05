// src/components/DenunciasComponent.js
// Módulo de denuncias georreferenciadas, sanitización EXIF, conexión Supabase y cola RF06
import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import * as Location from 'expo-location';
import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import {
  calcularUrgenciaLeyAngel,
  determinarJurisdiccion,
} from '../services/jurisdiccionService';
import {
  eliminarDenunciaPendiente,
  guardarDenuncia,
  obtenerDenunciasPendientes,
  obtenerReportesSincronizados,
  registrarDenunciaConRespaldo,
  sincronizarDenunciasPendientes,
} from '../services/denunciasStorage';

export default function DenunciasComponent({ usuarioId, nombreUsuario }) {
  const [tipoMaltrato, setTipoMaltrato] = useState('');
  const [descripcion, setDescripcion] = useState('');
  const [ubicacion, setUbicacion] = useState(null);
  const [cargandoGPS, setCargandoGPS] = useState(false);
  const [errorGPS, setErrorGPS] = useState('');
  const [jurisdiccion, setJurisdiccion] = useState(null);
  const [fotografias, setFotografias] = useState([]);

  const [guardando, setGuardando] = useState(false);
  const [sincronizando, setSincronizando] = useState(false);
  const [cargandoHistorial, setCargandoHistorial] = useState(false);

  const [borradoresLocales, setBorradoresLocales] = useState([]);
  const [reportesNube, setReportesNube] = useState([]);

  const tiposMaltrato = [
    'Agresión física activa / Sevicia',
    'Abandono en vía pública',
    'Falta de alimentación',
    'Falta de atención veterinaria',
    'Otros',
  ];

  const cargarDatos = useCallback(async () => {
    setCargandoHistorial(true);
    try {
      const pendientes = await obtenerDenunciasPendientes();
      setBorradoresLocales(pendientes);

      if (usuarioId) {
        const sincronizados = await obtenerReportesSincronizados();
        setReportesNube(sincronizados);
      }
    } catch (error) {
      console.warn('No se pudo actualizar el historial remoto:', error?.message);
    } finally {
      setCargandoHistorial(false);
    }
  }, [usuarioId]);

  useEffect(() => {
    cargarDatos();
  }, [cargarDatos]);

  const limpiarFormulario = () => {
    setTipoMaltrato('');
    setDescripcion('');
    setUbicacion(null);
    setJurisdiccion(null);
    setFotografias([]);
    setErrorGPS('');
  };

  const validarFormulario = () => {
    if (!tipoMaltrato) {
      Alert.alert('Campo obligatorio', 'Selecciona el tipo de maltrato.');
      return false;
    }

    if (!descripcion.trim()) {
      Alert.alert('Campo obligatorio', 'Escribe la descripción de los hechos.');
      return false;
    }

    if (!ubicacion || !jurisdiccion) {
      Alert.alert('Ubicación requerida', 'Primero debes obtener la ubicación GPS.');
      return false;
    }

    if (!jurisdiccion.valida || !jurisdiccion.enCobertura) {
      Alert.alert(
        'Fuera de cobertura territorial',
        jurisdiccion.mensaje ||
          'La ubicación no corresponde al corredor Bogotá D.C.–Soacha.'
      );
      return false;
    }

    return true;
  };

  const construirObjetoDenuncia = () => ({
    nombreUsuario,
    tipoMaltrato,
    descripcion: descripcion.trim(),
    latitud: ubicacion.lat,
    longitud: ubicacion.lon,
    precisionGps: ubicacion.precision ?? null,
    municipio: jurisdiccion.municipio,
    municipioDb: jurisdiccion.municipioDb,
    entidadCompetente: jurisdiccion.entidad,
    reservaIdentidad: true,
    fotoUri: fotografias[0]?.uri || null,
  });

  const enviarDenuncia = async () => {
    if (!validarFormulario()) return;

    try {
      setGuardando(true);
      const denuncia = construirObjetoDenuncia();
      const resultado = await registrarDenunciaConRespaldo(denuncia, usuarioId);

      if (resultado.modo === 'online') {
        Alert.alert(
          'Denuncia registrada en Supabase',
          `Radicado: ${resultado.registro.radicado_interno}\nJurisdicción: ${resultado.registro.municipio_detectado}\nUrgencia: ${resultado.registro.nivel_urgencia}`
        );
      } else {
        Alert.alert(
          'Guardada en cola offline (RF06)',
          'No hubo conexión con Supabase. El borrador quedó cifrado en tu dispositivo y se eliminará automáticamente cuando lo sincronices.'
        );
      }

      limpiarFormulario();
      await cargarDatos();
    } catch (error) {
      Alert.alert('Error', 'No fue posible registrar la denuncia. Intenta nuevamente.');
      console.error(error);
    } finally {
      setGuardando(false);
    }
  };

  const guardarSoloOffline = async () => {
    if (!validarFormulario()) return;

    try {
      setGuardando(true);
      const denuncia = construirObjetoDenuncia();
      const borrador = await guardarDenuncia(denuncia);
      Alert.alert(
        'Borrador guardado en el dispositivo',
        `Radicado temporal: ${borrador.radicadoInterno}\nQuedó cifrado en la cola offline (vence en 72h).`
      );
      limpiarFormulario();
      await cargarDatos();
    } catch (error) {
      Alert.alert('Error', 'No fue posible guardar el borrador local.');
      console.error(error);
    } finally {
      setGuardando(false);
    }
  };

  const sincronizarAhora = async () => {
    if (!usuarioId) {
      Alert.alert('Sesión requerida', 'Inicia sesión para sincronizar tus borradores.');
      return;
    }

    try {
      setSincronizando(true);
      const res = await sincronizarDenunciasPendientes(usuarioId);

      if (res.sincronizadas > 0 && res.fallidas === 0) {
        Alert.alert(
          'Sincronización completada',
          `Se enviaron ${res.sincronizadas} denuncia(s) a Supabase y se eliminaron los borradores locales.`
        );
      } else if (res.sincronizadas > 0 && res.fallidas > 0) {
        Alert.alert(
          'Sincronización parcial',
          `Enviadas: ${res.sincronizadas}. Pendientes: ${res.fallidas}.`
        );
      } else if (res.fallidas > 0) {
        Alert.alert(
          'Sin conexión con Supabase',
          `No se pudieron enviar ${res.fallidas} borrador(es). Permanecen cifrados en tu dispositivo.`
        );
      }

      await cargarDatos();
    } catch (error) {
      Alert.alert('Error de sincronización', error?.message || 'Intenta nuevamente.');
    } finally {
      setSincronizando(false);
    }
  };

  const descartarBorrador = async (idLocal) => {
    await eliminarDenunciaPendiente(idLocal);
    await cargarDatos();
  };

  const seleccionarFotografias = async () => {
    try {
      const permiso = await ImagePicker.requestMediaLibraryPermissionsAsync();

      if (!permiso.granted) {
        Alert.alert(
          'Permiso requerido',
          'Necesitamos permiso para acceder a tus fotografías.'
        );
        return;
      }

      const resultado = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsMultipleSelection: true,
        quality: 1,
      });

      if (!resultado.canceled) {
        const fotosLimpias = await Promise.all(
          resultado.assets.map(async (foto) => {
            const imagenLimpia = await ImageManipulator.manipulateAsync(
              foto.uri,
              [],
              {
                compress: 0.85,
                format: ImageManipulator.SaveFormat.JPEG,
              }
            );

            return {
              ...foto,
              uri: imagenLimpia.uri,
              exif: undefined,
            };
          })
        );

        setFotografias(fotosLimpias);
      }
    } catch (_error) {
      Alert.alert('Error', 'No fue posible seleccionar las fotografías.');
    }
  };

  const obtenerUbicacion = async () => {
    try {
      setCargandoGPS(true);
      setErrorGPS('');

      const permiso = await Location.requestForegroundPermissionsAsync();

      if (permiso.status !== 'granted') {
        setErrorGPS('Debes permitir el acceso a la ubicación.');
        setCargandoGPS(false);
        return;
      }

      const posicion = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.High,
      });

      const lat = posicion.coords.latitude;
      const lon = posicion.coords.longitude;
      const precision = posicion.coords.accuracy;

      setUbicacion({ lat, lon, precision });

      const resultado = determinarJurisdiccion(lat, lon);
      setJurisdiccion(resultado);
    } catch (_error) {
      setErrorGPS('No fue posible obtener la ubicación. Intenta nuevamente.');
    } finally {
      setCargandoGPS(false);
    }
  };

  return (
    <View>
      <View style={styles.caja}>
        <Text style={styles.titulo}>🐾 Registro de denuncia por maltrato animal</Text>
        <Text style={styles.texto}>Usuario autenticado: {nombreUsuario}</Text>

        <Text style={styles.subtitulo}>1. Tipo de maltrato</Text>
        <Text style={styles.texto}>Selecciona la situación que deseas denunciar:</Text>

        {tiposMaltrato.map((tipo, index) => (
          <TouchableOpacity
            key={index}
            style={[styles.opcion, tipoMaltrato === tipo && styles.opcionSeleccionada]}
            onPress={() => setTipoMaltrato(tipo)}
          >
            <Text style={styles.textoOpcion}>
              {tipoMaltrato === tipo ? '🔘 ' : '⚪ '}
              {tipo}
            </Text>
          </TouchableOpacity>
        ))}

        {tipoMaltrato !== '' && (
          <Text style={styles.urgenciaTag}>
            Nivel de urgencia (Ley Ángel): {calcularUrgenciaLeyAngel(tipoMaltrato)}
          </Text>
        )}

        <Text style={styles.subtitulo}>2. Descripción de los hechos</Text>
        <Text style={styles.texto}>
          Cuéntanos qué sucedió, dónde ocurrió y cualquier detalle que ayude a comprender la
          situación.
        </Text>

        <TextInput
          style={styles.areaTexto}
          placeholder="Describe aquí lo sucedido..."
          value={descripcion}
          onChangeText={setDescripcion}
          multiline
          numberOfLines={5}
          textAlignVertical="top"
        />

        <Text style={styles.subtitulo}>3. Ubicación y fotografías (sin metadatos EXIF)</Text>

        <TouchableOpacity style={styles.btnSecundario} onPress={seleccionarFotografias}>
          <Text style={styles.txtBtn}>📷 Seleccionar fotografías</Text>
        </TouchableOpacity>

        {fotografias.length > 0 && (
          <View style={{ marginTop: 12 }}>
            {fotografias.map((foto, index) => (
              <View key={index} style={{ marginBottom: 10 }}>
                <Image
                  source={{ uri: foto.uri }}
                  style={{ width: '100%', height: 180, borderRadius: 8 }}
                  resizeMode="cover"
                />
              </View>
            ))}
          </View>
        )}

        <TouchableOpacity
          style={styles.btnPrimario}
          onPress={obtenerUbicacion}
          disabled={cargandoGPS}
        >
          <Text style={styles.txtBtn}>
            {cargandoGPS ? 'Obteniendo ubicación...' : '📍 Obtener mi ubicación'}
          </Text>
        </TouchableOpacity>

        {errorGPS !== '' && <Text style={styles.textoError}>{errorGPS}</Text>}

        {ubicacion && jurisdiccion && (
          <View
            style={[
              styles.boxUbicacion,
              !jurisdiccion.enCobertura && styles.boxFueraCobertura,
            ]}
          >
            <Text
              style={[
                styles.tituloUbicacion,
                !jurisdiccion.enCobertura && styles.tituloFueraCobertura,
              ]}
            >
              {jurisdiccion.enCobertura
                ? 'Ubicación validada en el corredor Bogotá–Soacha'
                : 'Ubicación fuera de cobertura o inválida'}
            </Text>
            <Text style={styles.detalleUbicacion}>Latitud: {ubicacion.lat}</Text>
            <Text style={styles.detalleUbicacion}>Longitud: {ubicacion.lon}</Text>

            {jurisdiccion.enCobertura ? (
              <>
                <Text style={styles.detalleUbicacion}>
                  Municipio: {jurisdiccion.municipio}
                </Text>
                <Text style={styles.detalleUbicacion}>
                  Entidad responsable: {jurisdiccion.entidad}
                </Text>
                <Text style={styles.detalleUbicacion}>Canales: {jurisdiccion.canales}</Text>
              </>
            ) : (
              <>
                <Text style={styles.detalleUbicacion}>{jurisdiccion.mensaje}</Text>
                {jurisdiccion.canales && (
                  <Text style={styles.detalleUbicacion}>
                    Orientación nacional: {jurisdiccion.canales}
                  </Text>
                )}
              </>
            )}
          </View>
        )}

        <TouchableOpacity
          style={[styles.btnEnviar, guardando && { backgroundColor: '#94A3B8' }]}
          onPress={enviarDenuncia}
          disabled={guardando}
        >
          <Text style={styles.txtBtn}>
            {guardando ? 'Procesando...' : '📤 Enviar denuncia a Supabase'}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.btnOffline}
          onPress={guardarSoloOffline}
          disabled={guardando}
        >
          <Text style={styles.txtBtnOffline}>
            💾 Guardar como borrador offline (RF06)
          </Text>
        </TouchableOpacity>
      </View>

      {/* COLA LOCAL OFFLINE-FIRST (RF06) */}
      <View style={[styles.caja, { marginTop: 14 }]}>
        <View style={styles.filaTitulo}>
          <Text style={styles.subtituloSinMargen}>
            Borradores offline pendientes ({borradoresLocales.length})
          </Text>
          {borradoresLocales.length > 0 && (
            <TouchableOpacity
              style={styles.btnSync}
              onPress={sincronizarAhora}
              disabled={sincronizando}
            >
              <Text style={styles.txtBtnSync}>
                {sincronizando ? 'Sincronizando...' : 'Sincronizar ahora'}
              </Text>
            </TouchableOpacity>
          )}
        </View>

        {borradoresLocales.length === 0 ? (
          <Text style={styles.textoVacio}>
            No hay borradores pendientes en el dispositivo.
          </Text>
        ) : (
          borradoresLocales.map((item) => (
            <View key={item.id} style={styles.itemLista}>
              <Text style={styles.itemTitulo}>
                {item.radicadoInterno} · {item.tipoMaltrato}
              </Text>
              <Text style={styles.itemSub}>
                {item.municipio} · Estado: {item.estado}
              </Text>
              <Text style={styles.itemDesc} numberOfLines={2}>
                {item.descripcion}
              </Text>
              <TouchableOpacity
                onPress={() => descartarBorrador(item.id)}
                style={{ alignSelf: 'flex-end', marginTop: 6 }}
              >
                <Text style={styles.txtDescartar}>Eliminar borrador</Text>
              </TouchableOpacity>
            </View>
          ))
        )}
      </View>

      {/* REPORTES PERSISTIDOS EN SUPABASE (RLS) */}
      <View style={[styles.caja, { marginTop: 14, marginBottom: 20 }]}>
        <View style={styles.filaTitulo}>
          <Text style={styles.subtituloSinMargen}>
            Mis denuncias en Supabase ({reportesNube.length})
          </Text>
          <TouchableOpacity onPress={cargarDatos} disabled={cargandoHistorial}>
            <Text style={styles.txtRefrescar}>
              {cargandoHistorial ? 'Cargando...' : 'Actualizar'}
            </Text>
          </TouchableOpacity>
        </View>

        {cargandoHistorial ? (
          <ActivityIndicator color="#1B4332" style={{ marginVertical: 10 }} />
        ) : reportesNube.length === 0 ? (
          <Text style={styles.textoVacio}>
            Aún no tienes denuncias sincronizadas en Supabase.
          </Text>
        ) : (
          reportesNube.map((rep) => (
            <View key={rep.id} style={styles.itemListaNube}>
              <Text style={styles.itemTitulo}>
                {rep.radicado_interno} · {rep.tipo_maltrato}
              </Text>
              <Text style={styles.itemSub}>
                {rep.municipio_detectado} · Urgencia: {rep.nivel_urgencia} · {rep.estado}
              </Text>
              <Text style={styles.itemDesc} numberOfLines={2}>
                {rep.descripcion}
              </Text>
            </View>
          ))
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  caja: {
    backgroundColor: '#FFFFFF',
    padding: 18,
    borderRadius: 10,
    elevation: 2,
  },
  titulo: {
    fontWeight: 'bold',
    fontSize: 17,
    color: '#1B4332',
    marginBottom: 8,
  },
  subtitulo: {
    fontWeight: 'bold',
    fontSize: 14,
    color: '#1B4332',
    marginTop: 16,
    marginBottom: 6,
  },
  subtituloSinMargen: {
    fontWeight: 'bold',
    fontSize: 14,
    color: '#1B4332',
    flex: 1,
  },
  texto: {
    fontSize: 13,
    color: '#334155',
    marginBottom: 8,
    lineHeight: 19,
  },
  urgenciaTag: {
    fontSize: 12,
    fontWeight: 'bold',
    color: '#9A3412',
    backgroundColor: '#FFEDD5',
    padding: 8,
    borderRadius: 6,
    marginTop: 4,
  },
  opcion: {
    padding: 12,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 8,
    marginBottom: 8,
  },
  opcionSeleccionada: {
    backgroundColor: '#D8F3DC',
    borderColor: '#2D6A4F',
  },
  textoOpcion: {
    fontSize: 13,
    color: '#334155',
  },
  areaTexto: {
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 8,
    padding: 12,
    minHeight: 110,
    fontSize: 13,
    backgroundColor: '#FAFAFA',
  },
  btnPrimario: {
    backgroundColor: '#1B4332',
    padding: 14,
    borderRadius: 8,
    alignItems: 'center',
    marginTop: 10,
  },
  btnSecundario: {
    backgroundColor: '#2D6A4F',
    padding: 14,
    borderRadius: 8,
    alignItems: 'center',
    marginTop: 8,
  },
  btnEnviar: {
    backgroundColor: '#1B4332',
    padding: 15,
    borderRadius: 8,
    alignItems: 'center',
    marginTop: 18,
  },
  btnOffline: {
    borderWidth: 1,
    borderColor: '#1B4332',
    padding: 12,
    borderRadius: 8,
    alignItems: 'center',
    marginTop: 10,
  },
  txtBtn: { color: '#FFFFFF', fontWeight: 'bold' },
  txtBtnOffline: { color: '#1B4332', fontWeight: 'bold', fontSize: 13 },
  textoError: { color: '#B91C1C', marginTop: 8, fontSize: 12 },
  boxUbicacion: {
    marginTop: 12,
    padding: 12,
    backgroundColor: '#D8F3DC',
    borderRadius: 8,
  },
  boxFueraCobertura: {
    backgroundColor: '#FEE2E2',
    borderWidth: 1,
    borderColor: '#EF4444',
  },
  tituloUbicacion: { color: '#1B4332', fontWeight: 'bold', marginBottom: 4 },
  tituloFueraCobertura: { color: '#991B1B' },
  detalleUbicacion: { fontSize: 12, color: '#1E293B', marginTop: 2 },
  filaTitulo: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
    gap: 8,
  },
  btnSync: {
    backgroundColor: '#1B4332',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 6,
  },
  txtBtnSync: { color: '#FFFFFF', fontSize: 12, fontWeight: 'bold' },
  txtRefrescar: { color: '#2D6A4F', fontSize: 12, fontWeight: 'bold' },
  textoVacio: { fontSize: 12, color: '#64748B' },
  itemLista: {
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 8,
    padding: 10,
    marginBottom: 8,
  },
  itemListaNube: {
    backgroundColor: '#F0FDF4',
    borderWidth: 1,
    borderColor: '#BBF7D0',
    borderRadius: 8,
    padding: 10,
    marginBottom: 8,
  },
  itemTitulo: { fontSize: 13, fontWeight: 'bold', color: '#1E293B' },
  itemSub: { fontSize: 11, color: '#475569', marginTop: 2 },
  itemDesc: { fontSize: 12, color: '#334155', marginTop: 4 },
  txtDescartar: { fontSize: 11, color: '#B91C1C', fontWeight: 'bold' },
});
