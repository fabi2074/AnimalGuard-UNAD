// src/services/denunciasStorage.js
// Gestión Offline-First (RF06), expiración 72h, sincronización con Supabase y borrado local
import * as SecureStore from 'expo-secure-store';
import { supabase, isSupabaseConfigured } from './supabaseClient';
import { normalizarUrgenciaDb } from './jurisdiccionService';

const CLAVE_DENUNCIAS = 'animalguard_denuncias_pendientes';
const CHUNK_SIZE = 1800;
const EXPIRACION_MS = 72 * 60 * 60 * 1000; // 72 horas

// Helpers internos de lectura/escritura fragmentada en SecureStore
const leerSeguro = async (key) => {
  const countStr = await SecureStore.getItemAsync(`${key}_chunks`);
  if (countStr) {
    const count = Number(countStr);
    let value = '';
    for (let i = 0; i < count; i += 1) {
      const part = await SecureStore.getItemAsync(`${key}_chunk_${i}`);
      if (part === null) return null;
      value += part;
    }
    return value;
  }
  return SecureStore.getItemAsync(key);
};

const eliminarSeguro = async (key) => {
  const countStr = await SecureStore.getItemAsync(`${key}_chunks`);
  if (countStr) {
    const count = Number(countStr);
    for (let i = 0; i < count; i += 1) {
      await SecureStore.deleteItemAsync(`${key}_chunk_${i}`);
    }
    await SecureStore.deleteItemAsync(`${key}_chunks`);
  }
  await SecureStore.deleteItemAsync(key);
};

const escribirSeguro = async (key, value) => {
  await eliminarSeguro(key);

  if (value.length <= CHUNK_SIZE) {
    await SecureStore.setItemAsync(key, value);
    return;
  }

  const chunks = [];
  for (let i = 0; i < value.length; i += CHUNK_SIZE) {
    chunks.push(value.slice(i, i + CHUNK_SIZE));
  }

  await SecureStore.setItemAsync(`${key}_chunks`, String(chunks.length));
  for (let i = 0; i < chunks.length; i += 1) {
    await SecureStore.setItemAsync(`${key}_chunk_${i}`, chunks[i]);
  }
};

export const generarRadicadoInterno = () => {
  const fecha = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const sufijo = Math.random().toString(36).slice(2, 7).toUpperCase();
  return `AG-${fecha}-${sufijo}`;
};

const guardarListaLocal = async (denuncias) => {
  if (!denuncias.length) {
    await eliminarSeguro(CLAVE_DENUNCIAS);
    return;
  }
  await escribirSeguro(CLAVE_DENUNCIAS, JSON.stringify(denuncias));
};

// Consultar borradores pendientes vigentes (< 72h)
export const obtenerDenunciasPendientes = async () => {
  try {
    const datos = await leerSeguro(CLAVE_DENUNCIAS);
    if (!datos) return [];

    const lista = JSON.parse(datos);
    const ahora = Date.now();
    const vigentes = lista.filter((item) => {
      const ts = new Date(item.fechaCreacion).getTime();
      return Number.isFinite(ts) && ahora - ts <= EXPIRACION_MS;
    });

    if (vigentes.length !== lista.length) {
      await guardarListaLocal(vigentes);
    }

    return vigentes;
  } catch (error) {
    console.error('Error al consultar denuncias pendientes:', error);
    return [];
  }
};

// Guardar un borrador cifrado en la cola local (modo offline)
export const guardarDenuncia = async (denuncia) => {
  try {
    const denuncias = await obtenerDenunciasPendientes();

    const nuevaDenuncia = {
      ...denuncia,
      id: denuncia.id || `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      radicadoInterno: denuncia.radicadoInterno || generarRadicadoInterno(),
      fechaCreacion: denuncia.fechaCreacion || new Date().toISOString(),
      estado: 'Pendiente de envío',
    };

    denuncias.push(nuevaDenuncia);
    await guardarListaLocal(denuncias);
    return nuevaDenuncia;
  } catch (error) {
    console.error('Error al guardar la denuncia local:', error);
    throw error;
  }
};

// Eliminar un borrador local específico (tras sincronizar o por descarte del usuario)
export const eliminarDenunciaPendiente = async (idLocal) => {
  const denuncias = await obtenerDenunciasPendientes();
  const filtradas = denuncias.filter((item) => item.id !== idLocal);
  await guardarListaLocal(filtradas);
  return filtradas;
};

// Construir el payload compatible con public.reportes_maltrato en Supabase
const construirPayloadSupabase = (denuncia, usuarioId) => {
  const municipioDb =
    denuncia.municipioDb ||
    (String(denuncia.municipio || '').toLowerCase().includes('soacha')
      ? 'Soacha'
      : 'Bogotá D.C.');

  return {
    radicado_interno: denuncia.radicadoInterno || generarRadicadoInterno(),
    usuario_id: usuarioId,
    reserva_identidad: denuncia.reservaIdentidad !== false,
    declaracion_veracidad: true,
    tipo_maltrato: denuncia.tipoMaltrato || 'Otros',
    nivel_urgencia: normalizarUrgenciaDb(denuncia.tipoMaltrato),
    descripcion: (denuncia.descripcion || '').trim(),
    latitud: Number(denuncia.latitud),
    longitud: Number(denuncia.longitud),
    precision_gps_metros:
      denuncia.precisionGps != null ? Number(denuncia.precisionGps) : null,
    municipio_detectado: municipioDb,
    entidad_competente:
      denuncia.entidadCompetente ||
      (municipioDb === 'Soacha'
        ? 'Inspección de Policía de Soacha / Policía Ambiental y Ecológica'
        : 'Instituto Distrital de Protección y Bienestar Animal (IDPYBA) / Escuadrón Anticrueldad'),
    estado: 'Recibido - En orientación',
    fecha_hechos_utc: denuncia.fechaCreacion || new Date().toISOString(),
  };
};

// Inserta una denuncia en Supabase (y registra referencia de evidencia sin EXIF si aplica)
const insertarEnSupabase = async (denuncia, usuarioId) => {
  if (!isSupabaseConfigured || !supabase) {
    throw new Error('Supabase no está configurado.');
  }

  const payload = construirPayloadSupabase(denuncia, usuarioId);

  const { data: reporteCreado, error } = await supabase
    .from('reportes_maltrato')
    .insert(payload)
    .select('*')
    .single();

  if (error) throw error;

  if (denuncia.fotoUri) {
    await supabase.from('evidencias_multimedia').insert({
      reporte_id: reporteCreado.id,
      storage_path: denuncia.fotoUri,
      tipo_archivo: 'image/jpeg',
      exif_eliminado: true,
    });
  }

  return reporteCreado;
};

// Intenta enviar a Supabase; si no hay red o falla, guarda en cola local cifrada (RF06)
export const registrarDenunciaConRespaldo = async (denuncia, usuarioId) => {
  try {
    const reporte = await insertarEnSupabase(denuncia, usuarioId);
    return { modo: 'online', registro: reporte };
  } catch (error) {
    const borrador = await guardarDenuncia(denuncia);
    return {
      modo: 'offline',
      registro: borrador,
      motivoOffline: error?.message || 'Sin conexión con el servidor',
    };
  }
};

// Sincroniza borradores locales hacia Supabase y elimina cada borrador confirmado (RF06)
export const sincronizarDenunciasPendientes = async (usuarioId) => {
  const pendientes = await obtenerDenunciasPendientes();

  if (!pendientes.length) {
    return { sincronizadas: 0, fallidas: 0, restantes: [], errores: [] };
  }

  let sincronizadas = 0;
  let fallidas = 0;
  const restantes = [];
  const errores = [];

  for (const borrador of pendientes) {
    try {
      await insertarEnSupabase(borrador, usuarioId);
      sincronizadas += 1;
      // Al no agregarse a `restantes`, queda eliminado del almacenamiento local
    } catch (error) {
      fallidas += 1;
      restantes.push(borrador);
      errores.push(error?.message || 'Error de sincronización');
    }
  }

  await guardarListaLocal(restantes);

  return { sincronizadas, fallidas, restantes, errores };
};

// Consulta los reportes persistidos del usuario autenticado en Supabase (protegidos por RLS)
export const obtenerReportesSincronizados = async () => {
  if (!isSupabaseConfigured || !supabase) return [];

  const { data, error } = await supabase
    .from('reportes_maltrato')
    .select('*')
    .order('fecha_hechos_utc', { ascending: false });

  if (error) {
    console.error('Error al consultar reportes en Supabase:', error);
    throw error;
  }

  return data || [];
};
