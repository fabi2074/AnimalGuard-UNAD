// src/services/adopcionService.js
// Persistencia real de albergues, animales, solicitudes y seguimiento posadopción en Supabase
import { supabase, isSupabaseConfigured } from './supabaseClient';

const normalizarClave = (texto) => {
  let t = (texto || '').trim().replace(/\s+/g, ' ').toLowerCase();
  try {
    t = t.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  } catch (_e) {
    // Fallback sin normalize
  }
  return t;
};

const aCumplimientoDb = (estadoUi) => {
  if (!estadoUi) return null;
  if (estadoUi === 'Alerta de Incumplimiento') return 'Incumplimiento de seguimiento';
  return estadoUi;
};

const aCumplimientoUi = (estadoDb) => {
  if (!estadoDb) return null;
  if (estadoDb === 'Incumplimiento de seguimiento') return 'Alerta de Incumplimiento';
  return estadoDb;
};

export const cargarDatosAdopcionSupabase = async (usuarioId, nombreUsuario) => {
  if (!isSupabaseConfigured || !supabase || !usuarioId) {
    return null;
  }

  const [resAlb, resAni, resSol, resSeg] = await Promise.all([
    supabase.from('albergues').select('*').order('nombre_albergue', { ascending: true }),
    supabase.from('animales_adopcion').select('*').order('nombre', { ascending: true }),
    supabase.from('solicitudes_adopcion').select('*').order('fecha_solicitud', { ascending: false }),
    supabase.from('seguimiento_posadopcion').select('*').order('fecha_registro', { ascending: false }),
  ]);

  if (resAlb.error) throw resAlb.error;
  if (resAni.error) throw resAni.error;
  if (resSol.error) throw resSol.error;
  if (resSeg.error) throw resSeg.error;

  const clavePropia = normalizarClave(nombreUsuario);

  const albergues = (resAlb.data || []).map((a) => ({
    id: a.id,
    responsable_id: a.responsable_id,
    nombre_albergue: a.nombre_albergue,
    municipio: a.municipio,
    localidad_barrio: a.localidad_barrio || '',
    telefono_contacto: a.telefono_contacto || 'Sin teléfono registrado',
    verificado: a.verificado !== false,
  }));

  const animales = (resAni.data || []).map((a) => ({
    id: a.id,
    albergue_id: a.albergue_id,
    nombre: a.nombre,
    especie: a.especie,
    edad_aproximada: a.edad_aproximada || '',
    talla: a.talla || 'Mediana',
    estado_salud: a.estado_salud || '',
    esterilizado: !!a.esterilizado,
    vacunado: !!a.vacunado,
    temperamento: Array.isArray(a.temperamento) ? a.temperamento : [],
    historia_resumen: a.historia_resumen || '',
    foto_url: a.foto_url || null,
    estado_adopcion: a.estado_adopcion || 'Disponible',
  }));

  const solicitudes = (resSol.data || []).map((s) => {
    const esPropia = s.postulante_id === usuarioId;
    return {
      id: s.id,
      animal_id: s.animal_id,
      postulante_id: s.postulante_id,
      propietario: esPropia
        ? clavePropia
        : normalizarClave(s.nombre_postulante || s.correo_postulante),
      nombre_completo: s.nombre_postulante || s.correo_postulante || 'Postulante',
      telefono: s.telefono_postulante || '',
      correo: s.correo_postulante || '',
      municipio: s.municipio_postulante || 'Bogotá D.C.',
      tipo_vivienda: s.tipo_vivienda,
      vivienda_propia_o_autorizada: !!s.vivienda_propia_o_autorizada,
      experiencia_previa: s.experiencia_previa_mascotas || '',
      mayor_de_edad: true,
      compromiso_cinco_libertades: !!s.compromiso_cinco_libertades,
      compromiso_recursos: true,
      compromiso_seguimiento: true,
      declaracion_sin_inhabilidad_ley2455: !!s.declaracion_sin_inhabilidad_ley2455,
      motivo_adopcion: s.motivo_adopcion || '',
      estado_solicitud: s.estado_solicitud,
      observaciones_albergue: s.observaciones_albergue || '',
      fecha_solicitud: s.fecha_solicitud,
      fecha_aprobacion: s.fecha_aprobacion || null,
      rechazo_automatico: !!s.rechazo_automatico,
      es_demo: false,
    };
  });

  const seguimientos = (resSeg.data || []).map((seg) => ({
    id: seg.id,
    solicitud_id: seg.solicitud_id,
    tipo_reporte: seg.tipo_reporte || (seg.hito_control ? 'rutina' : null),
    hito_control: seg.hito_control || null,
    estado_animal: seg.estado_animal || '',
    foto_seguimiento_path: seg.foto_seguimiento_path || null,
    estado_cumplimiento: aCumplimientoUi(seg.estado_cumplimiento),
    observacion_albergue: seg.observacion_albergue || '',
    fecha_registro: seg.fecha_registro,
    fecha_seguimiento: seg.fecha_seguimiento || seg.fecha_registro,
    autor: seg.autor || 'adoptante',
    leido_albergue: !!seg.leido_albergue,
  }));

  return { albergues, animales, solicitudes, seguimientos };
};

export const publicarAnimalSupabase = async (datos) => {
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, error: 'Supabase no está configurado.' };
  }

  const temperamento = (datos.temperamento || '')
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean)
    .slice(0, 3)
    .map((t) => t.charAt(0).toUpperCase() + t.slice(1));

  const { data, error } = await supabase
    .from('animales_adopcion')
    .insert({
      albergue_id: datos.albergue_id,
      nombre: datos.nombre.trim(),
      especie: datos.especie,
      edad_aproximada: datos.edad_aproximada.trim(),
      talla: datos.talla,
      estado_salud: datos.estado_salud.trim(),
      esterilizado: !!datos.esterilizado,
      vacunado: !!datos.vacunado,
      temperamento,
      historia_resumen: datos.historia_resumen.trim(),
      foto_url: datos.foto_url,
      estado_adopcion: 'Disponible',
    })
    .select('*')
    .single();

  if (error) return { ok: false, error: error.message };
  return { ok: true, animal: data };
};

export const crearSolicitudSupabase = async (animalId, datos, usuarioId) => {
  if (!isSupabaseConfigured || !supabase || !usuarioId) {
    return { ok: false, error: 'Debes iniciar sesión en Supabase para postularte.' };
  }

  const { data, error } = await supabase
    .from('solicitudes_adopcion')
    .insert({
      animal_id: animalId,
      postulante_id: usuarioId,
      nombre_postulante: datos.nombre_completo.trim(),
      telefono_postulante: datos.telefono.trim(),
      correo_postulante: datos.correo.trim().toLowerCase(),
      municipio_postulante: datos.municipio,
      tipo_vivienda: datos.tipo_vivienda,
      vivienda_propia_o_autorizada: datos.vivienda_propia_o_autorizada === true,
      experiencia_previa_mascotas: datos.experiencia_previa,
      compromiso_cinco_libertades: true,
      declaracion_sin_inhabilidad_ley2455: true,
      motivo_adopcion: datos.motivo_adopcion.trim(),
      estado_solicitud: 'Pendiente revisión albergue',
    })
    .select('*')
    .single();

  if (error) {
    if (error.code === '23505') {
      return { ok: false, error: 'Ya tienes una solicitud activa para este animal.' };
    }
    return { ok: false, error: error.message };
  }

  return { ok: true, solicitud: data };
};

export const resolverSolicitudSupabase = async (solicitudId, decision, observaciones) => {
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, error: 'Supabase no está configurado.' };
  }

  const updatePayload = {
    estado_solicitud: decision,
    observaciones_albergue: (observaciones || '').trim(),
  };

  if (decision === 'Aprobada') {
    updatePayload.fecha_aprobacion = new Date().toISOString();
  }

  const { data, error } = await supabase
    .from('solicitudes_adopcion')
    .update(updatePayload)
    .eq('id', solicitudId)
    .select('*')
    .single();

  if (error) return { ok: false, error: error.message };
  return { ok: true, solicitud: data };
};

export const registrarSeguimientoSupabase = async (registro) => {
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, error: 'Supabase no está configurado.' };
  }

  const { data, error } = await supabase
    .from('seguimiento_posadopcion')
    .insert({
      solicitud_id: registro.solicitud_id,
      tipo_reporte: registro.tipo_reporte || null,
      hito_control: registro.hito_control || null,
      estado_animal: registro.estado_animal,
      foto_seguimiento_path: registro.foto_seguimiento_path || null,
      estado_cumplimiento: aCumplimientoDb(registro.estado_cumplimiento),
      observacion_albergue: registro.observacion_albergue || '',
      fecha_registro: registro.fecha_registro || new Date().toISOString(),
      fecha_seguimiento: registro.fecha_seguimiento || new Date().toISOString(),
      autor: registro.autor || 'adoptante',
      leido_albergue: !!registro.leido_albergue,
    })
    .select('*')
    .single();

  if (error) return { ok: false, error: error.message };
  return { ok: true, registro: data };
};

export const actualizarSeguimientoSupabase = async (registroId, cambios) => {
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, error: 'Supabase no está configurado.' };
  }

  const { error } = await supabase
    .from('seguimiento_posadopcion')
    .update(cambios)
    .eq('id', registroId);

  if (error) return { ok: false, error: error.message };
  return { ok: true };
};