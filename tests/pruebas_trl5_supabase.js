// tests/pruebas_trl5_supabase.js
// Suite automatizada de integración y verificación RLS (TRL 5 - AnimalGuard)
const fs = require('fs');
const path = require('path');
const { createClient } = require('@supabase/supabase-js');

// Carga manual de variables desde .env sin dependencias adicionales
const envPath = path.join(__dirname, '..', '.env');
if (!fs.existsSync(envPath)) {
  console.error('ERROR: No se encontró el archivo .env en la raíz del proyecto.');
  process.exit(1);
}

const envContent = fs.readFileSync(envPath, 'utf8');
for (const line of envContent.split(/\r?\n/)) {
  const match = line.match(/^\s*([^#=]+?)\s*=\s*(.*)\s*$/);
  if (match) {
    process.env[match[1]] = match[2].replace(/^['"]|['"]$/g, '');
  }
}

const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL;
const SUPABASE_KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

if (!SUPABASE_URL || !SUPABASE_KEY) {
  console.error('ERROR: Faltan EXPO_PUBLIC_SUPABASE_URL o EXPO_PUBLIC_SUPABASE_ANON_KEY en .env.');
  process.exit(1);
}

const crearCliente = () =>
  createClient(SUPABASE_URL, SUPABASE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

const resultados = [];
const registrar = (id, descripcion, ok, detalle = '') => {
  resultados.push({ id, descripcion, estado: ok ? 'PASS' : 'FAIL', detalle });
  console.log(`[${ok ? 'PASS' : 'FAIL'}] ${id} - ${descripcion}${detalle ? ` (${detalle})` : ''}`);
};

const sufijo = Date.now().toString(36);
const passPrueba = 'AnimalGuard2026!';

async function crearUsuarioPrueba(cliente, email, nombre, rolNombre, municipio) {
  const { data: authData, error: authErr } = await cliente.auth.signUp({
    email,
    password: passPrueba,
  });
  if (authErr || !authData.user) {
    throw new Error(`Error signUp (${rolNombre}): ${authErr?.message || 'Sin usuario'}`);
  }

  const { data: rolRow, error: rolErr } = await cliente
    .from('roles')
    .select('id')
    .eq('nombre', rolNombre)
    .single();
  if (rolErr) throw new Error(`Error consultando rol ${rolNombre}: ${rolErr.message}`);

  const { error: perfErr } = await cliente.from('usuarios').insert({
    id: authData.user.id,
    nombre_completo: nombre,
    correo_electronico: email,
    municipio,
    rol_id: rolRow.id,
    acepta_habeas_data: true,
  });
  if (perfErr) throw new Error(`Error insertando perfil (${rolNombre}): ${perfErr.message}`);

  return authData.user;
}

async function ejecutarSuite() {
  console.log('======================================================================');
  console.log('ANIMALGUARD - PRUEBAS DE INTEGRACION Y SEGURIDAD RLS (TRL 5)');
  console.log('======================================================================\n');

  const cliCiudadanoA = crearCliente();
  const cliCiudadanoB = crearCliente();
  const cliAlbergue = crearCliente();

  let albergueId = null;
  let animalId = null;
  let reporteId = null;

  try {
    // 1. Autenticación real y creación de perfiles (RF01 / Ley 1581)
    const userA = await crearUsuarioPrueba(
      cliCiudadanoA,
      `ciudadano.a.${sufijo}@test.animalguard.co`,
      'Ciudadano Prueba A',
      'ciudadano',
      'Soacha'
    );
    const userB = await crearUsuarioPrueba(
      cliCiudadanoB,
      `ciudadano.b.${sufijo}@test.animalguard.co`,
      'Ciudadano Prueba B',
      'ciudadano',
      'Bogotá D.C.'
    );
    const userAlb = await crearUsuarioPrueba(
      cliAlbergue,
      `albergue.${sufijo}@test.animalguard.co`,
      'Responsable Albergue Prueba',
      'albergue',
      'Soacha'
    );
    registrar('T01', 'Registro JWT y perfiles con Habeas Data (3 roles/cuentas)', true);

    // 2. Inserción de denuncia y aislamiento RLS entre ciudadanos (RF02 / RNF01 / RNF05)
    const { data: repCreado, error: repErr } = await cliCiudadanoA
      .from('reportes_maltrato')
      .insert({
        radicado_interno: `AG-TEST-${sufijo.toUpperCase()}`,
        usuario_id: userA.id,
        reserva_identidad: true,
        declaracion_veracidad: true,
        tipo_maltrato: 'Abandono en vía pública',
        nivel_urgencia: 'Alta',
        descripcion: 'Reporte de integración automatizado para validación RLS en Soacha.',
        latitud: 4.5794,
        longitud: -74.2168,
        municipio_detectado: 'Soacha',
        entidad_competente: 'Inspección de Policía de Soacha / Policía Ambiental y Ecológica',
        estado: 'Recibido - En orientación',
      })
      .select('id')
      .single();

    if (repErr) throw new Error(`Error insertando reporte: ${repErr.message}`);
    reporteId = repCreado.id;

    const { data: vistaPropia } = await cliCiudadanoA
      .from('reportes_maltrato')
      .select('id')
      .eq('id', reporteId);

    const { data: vistaAjena } = await cliCiudadanoB
      .from('reportes_maltrato')
      .select('id')
      .eq('id', reporteId);

    registrar(
      'T02',
      'Aislamiento RLS en reportes_maltrato (Ciudadano B no ve reporte de A)',
      vistaPropia?.length === 1 && vistaAjena?.length === 0,
      `A ve ${vistaPropia?.length || 0}, B ve ${vistaAjena?.length || 0}`
    );

    // 3. Creación de albergue y animal de prueba por rol albergue
    const { data: albRow, error: albErr } = await cliAlbergue
      .from('albergues')
      .insert({
        responsable_id: userAlb.id,
        nombre_albergue: `Refugio Test ${sufijo}`,
        municipio: 'Soacha',
        localidad_barrio: 'Comuna 1',
        telefono_contacto: '3001112233',
        verificado: true,
      })
      .select('id')
      .single();
    if (albErr) throw new Error(`Error creando albergue: ${albErr.message}`);
    albergueId = albRow.id;

    const { data: aniRow, error: aniErr } = await cliAlbergue
      .from('animales_adopcion')
      .insert({
        albergue_id: albergueId,
        nombre: `TobyTest_${sufijo}`,
        especie: 'Perro',
        edad_aproximada: '2 años',
        talla: 'Mediana',
        estado_salud: 'Sano',
        esterilizado: true,
        vacunado: true,
        historia_resumen: 'Animal de prueba automatizada para flujo de adopción y triggers.',
        estado_adopcion: 'Disponible',
      })
      .select('id')
      .single();
    if (aniErr) throw new Error(`Error creando animal: ${aniErr.message}`);
    animalId = aniRow.id;

    // Verificar que un ciudadano NO puede publicar animales (RLS)
    const { error: errInsertCiudadano } = await cliCiudadanoA.from('animales_adopcion').insert({
      albergue_id: albergueId,
      nombre: 'IntentoNoAutorizado',
      especie: 'Gato',
    });
    registrar(
      'T03',
      'Bloqueo RLS: ciudadano no puede publicar en animales_adopcion',
      Boolean(errInsertCiudadano),
      errInsertCiudadano ? 'Bloqueado por RLS' : 'Fallo de seguridad'
    );

    // 4. Postulaciones concurrentes + Trigger a "En proceso" (RF04)
    const { data: solA, error: solAErr } = await cliCiudadanoA
      .from('solicitudes_adopcion')
      .insert({
        animal_id: animalId,
        postulante_id: userA.id,
        nombre_postulante: 'Ciudadano Prueba A',
        telefono_postulante: '3001234567',
        correo_postulante: userA.email,
        municipio_postulante: 'Soacha',
        tipo_vivienda: 'Casa',
        vivienda_propia_o_autorizada: true,
        experiencia_previa_mascotas: 'Sí, he tenido mascotas antes',
        compromiso_cinco_libertades: true,
        declaracion_sin_inhabilidad_ley2455: true,
        motivo_adopcion: 'Prueba de postulación responsable en vivienda con patio.',
        estado_solicitud: 'Pendiente revisión albergue',
      })
      .select('id')
      .single();
    if (solAErr) throw new Error(`Error solicitud A: ${solAErr.message}`);

    const { data: solB, error: solBErr } = await cliCiudadanoB
      .from('solicitudes_adopcion')
      .insert({
        animal_id: animalId,
        postulante_id: userB.id,
        nombre_postulante: 'Ciudadano Prueba B',
        telefono_postulante: '3109876543',
        correo_postulante: userB.email,
        municipio_postulante: 'Bogotá D.C.',
        tipo_vivienda: 'Apartamento',
        vivienda_propia_o_autorizada: true,
        experiencia_previa_mascotas: 'No, sería mi primera mascota',
        compromiso_cinco_libertades: true,
        declaracion_sin_inhabilidad_ley2455: true,
        motivo_adopcion: 'Prueba de segunda postulación concurrente para el mismo animal.',
        estado_solicitud: 'Pendiente revisión albergue',
      })
      .select('id')
      .single();
    if (solBErr) throw new Error(`Error solicitud B: ${solBErr.message}`);

    const { data: aniEnProceso } = await cliAlbergue
      .from('animales_adopcion')
      .select('estado_adopcion')
      .eq('id', animalId)
      .single();

    registrar(
      'T04',
      'Trigger automático: animal pasa a "En proceso" al recibir postulación',
      aniEnProceso?.estado_adopcion === 'En proceso',
      `Estado: ${aniEnProceso?.estado_adopcion}`
    );

    // 5. Bloqueo RLS: Ciudadano A no puede auto-aprobarse ni ver la solicitud de B
    const { data: solBAjena } = await cliCiudadanoA
      .from('solicitudes_adopcion')
      .select('id')
      .eq('id', solB.id);

    const { data: intentoAutoAprobacion } = await cliCiudadanoA
      .from('solicitudes_adopcion')
      .update({ estado_solicitud: 'Aprobada' })
      .eq('id', solA.id)
      .select('id');

    registrar(
      'T05',
      'RLS solicitudes_adopcion: aislamiento entre postulantes y bloqueo de auto-aprobación',
      solBAjena?.length === 0 && (!intentoAutoAprobacion || intentoAutoAprobacion.length === 0)
    );

    // 6. Albergue aprueba a A -> Trigger marca animal "Adoptado" y auto-rechaza a B
    const { error: errAprob } = await cliAlbergue
      .from('solicitudes_adopcion')
      .update({
        estado_solicitud: 'Aprobada',
        fecha_aprobacion: new Date().toISOString(),
        observaciones_albergue: 'Aprobado en prueba de integración TRL 5.',
      })
      .eq('id', solA.id);
    if (errAprob) throw new Error(`Error aprobando solicitud: ${errAprob.message}`);

    const { data: aniAdoptado } = await cliAlbergue
      .from('animales_adopcion')
      .select('estado_adopcion')
      .eq('id', animalId)
      .single();

    const { data: solBActualizada } = await cliAlbergue
      .from('solicitudes_adopcion')
      .select('estado_solicitud, rechazo_automatico')
      .eq('id', solB.id)
      .single();

    registrar(
      'T06',
      'Trigger de aprobación: animal pasa a "Adoptado" y solicitud competidora se auto-rechaza',
      aniAdoptado?.estado_adopcion === 'Adoptado' &&
        solBActualizada?.estado_solicitud === 'Rechazada' &&
        solBActualizada?.rechazo_automatico === true,
      `Animal: ${aniAdoptado?.estado_adopcion}, Sol B: ${solBActualizada?.estado_solicitud}`
    );

    // 7. Seguimiento posadopción (Día 15) + aislamiento RLS
    const { data: segA, error: segErr } = await cliCiudadanoA
      .from('seguimiento_posadopcion')
      .insert({
        solicitud_id: solA.id,
        hito_control: 'Día 15',
        tipo_reporte: 'rutina',
        estado_animal: 'Adaptación satisfactoria verificada en prueba automatizada.',
        estado_cumplimiento: 'Al día',
        autor: 'adoptante',
      })
      .select('id')
      .single();
    if (segErr) throw new Error(`Error registrando seguimiento: ${segErr.message}`);

    const { data: segVistoPorB } = await cliCiudadanoB
      .from('seguimiento_posadopcion')
      .select('id')
      .eq('id', segA.id);

    const { data: segVistoPorAlb } = await cliAlbergue
      .from('seguimiento_posadopcion')
      .select('id')
      .eq('id', segA.id);

    registrar(
      'T07',
      'Seguimiento posadopción (Día 15) visible para albergue y oculto para terceros (RLS)',
      segVistoPorB?.length === 0 && segVistoPorAlb?.length === 1
    );
  } catch (err) {
    registrar('ERR', 'Excepción inesperada en la suite', false, err.message);
  } finally {
    // Limpieza de datos temporales para no ensuciar el catálogo de demostración
    if (reporteId) await cliCiudadanoA.from('reportes_maltrato').delete().eq('id', reporteId);
    if (animalId) await cliAlbergue.from('animales_adopcion').delete().eq('id', animalId);
    if (albergueId) await cliAlbergue.from('albergues').delete().eq('id', albergueId);
  }

  const aprobadas = resultados.filter((r) => r.estado === 'PASS').length;
  console.log('\n======================================================================');
  console.log(`RESUMEN: ${aprobadas}/${resultados.length} pruebas aprobadas.`);
  console.log('======================================================================');

  if (aprobadas !== resultados.length) process.exit(1);
}

ejecutarSuite();