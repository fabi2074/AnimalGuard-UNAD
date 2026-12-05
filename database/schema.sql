-- ============================================================================
-- ANIMALGUARD - ESQUEMA RELACIONAL Y SEGURIDAD RLS (SUPABASE / POSTGRESQL)
-- Corredor Bogotá D.C. - Soacha | Cumplimiento Ley 1581/2012 y Ley 2455/2025
-- ============================================================================

-- 1. Tabla de Roles
CREATE TABLE IF NOT EXISTS roles (
    id SERIAL PRIMARY KEY,
    nombre VARCHAR(30) UNIQUE NOT NULL -- 'ciudadano', 'albergue', 'admin'
);

INSERT INTO roles (nombre)
VALUES ('ciudadano'), ('albergue'), ('admin')
ON CONFLICT (nombre) DO NOTHING;

-- 2. Tabla de Usuarios (vinculada a auth.users de Supabase)
CREATE TABLE IF NOT EXISTS usuarios (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    nombre_completo VARCHAR(120) NOT NULL,
    correo_electronico VARCHAR(120),
    telefono VARCHAR(20),
    municipio VARCHAR(30) CHECK (municipio IN ('Bogotá D.C.', 'Soacha')),
    rol_id INTEGER REFERENCES roles(id) DEFAULT 1,
    acepta_habeas_data BOOLEAN NOT NULL DEFAULT TRUE CHECK (acepta_habeas_data = TRUE),
    fecha_consentimiento TIMESTAMPTZ DEFAULT NOW(),
    creado_en TIMESTAMPTZ DEFAULT NOW()
);

-- 3. Tabla de Reportes de Maltrato Animal
CREATE TABLE IF NOT EXISTS reportes_maltrato (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    radicado_interno VARCHAR(25) UNIQUE NOT NULL,
    usuario_id UUID REFERENCES usuarios(id) ON DELETE SET NULL,
    reserva_identidad BOOLEAN DEFAULT TRUE,
    declaracion_veracidad BOOLEAN NOT NULL DEFAULT TRUE CHECK (declaracion_veracidad = TRUE),
    tipo_maltrato VARCHAR(60) NOT NULL CHECK (tipo_maltrato IN (
        'Abandono en vía pública',
        'Negligencia (sin agua/alimento/salud)',
        'Agresión física activa / Sevicia',
        'Encierro o condiciones insalubres',
        'Falta de alimentación',
        'Falta de atención veterinaria',
        'Otros'
    )),
    nivel_urgencia VARCHAR(20) NOT NULL CHECK (nivel_urgencia IN ('Alta', 'Media', 'Baja')),
    descripcion TEXT NOT NULL,
    latitud NUMERIC(10, 7) NOT NULL,
    longitud NUMERIC(10, 7) NOT NULL,
    precision_gps_metros NUMERIC(6, 2),
    municipio_detectado VARCHAR(30) NOT NULL CHECK (municipio_detectado IN ('Bogotá D.C.', 'Soacha')),
    entidad_competente VARCHAR(180) NOT NULL,
    estado VARCHAR(30) DEFAULT 'Recibido - En orientación' CHECK (estado IN (
        'Recibido - En orientación',
        'Remitido a canal oficial',
        'En verificación comunitaria',
        'Cerrado / Descartado'
    )),
    fecha_hechos_utc TIMESTAMPTZ DEFAULT (NOW() AT TIME ZONE 'utc'),
    fecha_expiracion_datos TIMESTAMPTZ DEFAULT (NOW() + INTERVAL '180 days')
);

-- Sincronización segura si reportes_maltrato ya existía de una fase previa
ALTER TABLE reportes_maltrato ALTER COLUMN tipo_maltrato TYPE VARCHAR(60);
ALTER TABLE reportes_maltrato DROP CONSTRAINT IF EXISTS reportes_maltrato_tipo_maltrato_check;
ALTER TABLE reportes_maltrato ADD CONSTRAINT reportes_maltrato_tipo_maltrato_check
CHECK (tipo_maltrato IN (
    'Abandono en vía pública',
    'Negligencia (sin agua/alimento/salud)',
    'Agresión física activa / Sevicia',
    'Encierro o condiciones insalubres',
    'Falta de alimentación',
    'Falta de atención veterinaria',
    'Otros'
));

-- 4. Tabla de Evidencias Multimedia (Sin EXIF)
CREATE TABLE IF NOT EXISTS evidencias_multimedia (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    reporte_id UUID REFERENCES reportes_maltrato(id) ON DELETE CASCADE,
    storage_path TEXT NOT NULL,
    tipo_archivo VARCHAR(20) DEFAULT 'image/jpeg',
    exif_eliminado BOOLEAN DEFAULT TRUE CHECK (exif_eliminado = TRUE),
    fecha_carga_utc TIMESTAMPTZ DEFAULT (NOW() AT TIME ZONE 'utc')
);

-- 5. Tabla de Albergues Comunitarios
CREATE TABLE IF NOT EXISTS albergues (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    responsable_id UUID REFERENCES usuarios(id) ON DELETE CASCADE,
    nombre_albergue VARCHAR(120) NOT NULL,
    municipio VARCHAR(30) NOT NULL CHECK (municipio IN ('Bogotá D.C.', 'Soacha')),
    localidad_barrio VARCHAR(80),
    telefono_contacto VARCHAR(20),
    verificado BOOLEAN DEFAULT TRUE
);

-- 6. Tabla de Animales en Adopción
CREATE TABLE IF NOT EXISTS animales_adopcion (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    albergue_id UUID REFERENCES albergues(id) ON DELETE CASCADE,
    nombre VARCHAR(60) NOT NULL,
    especie VARCHAR(20) CHECK (especie IN ('Perro', 'Gato')),
    edad_aproximada VARCHAR(30),
    talla VARCHAR(20),
    estado_salud TEXT,
    esterilizado BOOLEAN DEFAULT TRUE,
    vacunado BOOLEAN DEFAULT TRUE,
    historia_resumen TEXT,
    foto_url TEXT,
    estado_adopcion VARCHAR(30) DEFAULT 'Disponible' CHECK (estado_adopcion IN ('Disponible', 'En proceso', 'Adoptado'))
);

-- 7. Tabla de Solicitudes de Adopción (Con filtro Ley Ángel 2455/2025)
CREATE TABLE IF NOT EXISTS solicitudes_adopcion (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    animal_id UUID REFERENCES animales_adopcion(id) ON DELETE CASCADE,
    postulante_id UUID REFERENCES usuarios(id) ON DELETE CASCADE,
    correo_postulante VARCHAR(120) NOT NULL,
    tipo_vivienda VARCHAR(40) NOT NULL,
    vivienda_propia_o_autorizada BOOLEAN NOT NULL,
    experiencia_previa_mascotas TEXT NOT NULL,
    compromiso_cinco_libertades BOOLEAN NOT NULL DEFAULT TRUE CHECK (compromiso_cinco_libertades = TRUE),
    declaracion_sin_inhabilidad_ley2455 BOOLEAN NOT NULL DEFAULT TRUE CHECK (declaracion_sin_inhabilidad_ley2455 = TRUE),
    motivo_adopcion TEXT NOT NULL,
    estado_solicitud VARCHAR(30) DEFAULT 'Pendiente revisión albergue' CHECK (estado_solicitud IN (
        'Pendiente revisión albergue',
        'Aprobada',
        'Rechazada'
    )),
    observaciones_albergue TEXT,
    fecha_solicitud TIMESTAMPTZ DEFAULT NOW()
);

-- Prevenir postulaciones duplicadas activas del mismo usuario para el mismo animal
CREATE UNIQUE INDEX IF NOT EXISTS uq_solicitud_activa_por_animal
ON solicitudes_adopcion (animal_id, postulante_id)
WHERE estado_solicitud IN ('Pendiente revisión albergue', 'Aprobada');

-- 8. Tabla de Seguimiento Posadopción (15, 30 y 90 días)
CREATE TABLE IF NOT EXISTS seguimiento_posadopcion (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    solicitud_id UUID REFERENCES solicitudes_adopcion(id) ON DELETE CASCADE,
    hito_control VARCHAR(30) NOT NULL CHECK (hito_control IN ('Día 15', 'Día 30', 'Día 90')),
    estado_animal TEXT NOT NULL,
    foto_seguimiento_path TEXT,
    estado_cumplimiento VARCHAR(40) DEFAULT 'Al día' CHECK (estado_cumplimiento IN (
        'Al día',
        'Pendiente',
        'Seguimiento vencido',
        'Incumplimiento de seguimiento'
    )),
    observacion_albergue TEXT,
    fecha_registro TIMESTAMPTZ DEFAULT NOW()
);

-- Un único registro por hito (15, 30, 90 días) para cada adopción
CREATE UNIQUE INDEX IF NOT EXISTS uq_seguimiento_solicitud_hito
ON seguimiento_posadopcion (solicitud_id, hito_control);

-- 9. Tabla de Contenidos Educativos
CREATE TABLE IF NOT EXISTS contenidos_educativos (
    id SERIAL PRIMARY KEY,
    titulo VARCHAR(150) NOT NULL,
    norma_referencia VARCHAR(80) NOT NULL,
    categoria VARCHAR(50) NOT NULL,
    resumen_practico TEXT NOT NULL,
    puntos_clave TEXT NOT NULL
);

-- Datos semilla idempotentes (funciona en bases nuevas y en bases ya creadas)
INSERT INTO contenidos_educativos (titulo, norma_referencia, categoria, resumen_practico, puntos_clave)
SELECT v.titulo, v.norma_referencia, v.categoria, v.resumen_practico, v.puntos_clave
FROM (VALUES
    ('Ley Ángel: Penas más severas y atención en 24 horas', 'Ley 2455 de 2025', 'Marco Penal y Policivo',
     'Fortalece la lucha contra el maltrato animal, agrava penas cuando ocurre con sevicia o en vía pública y obliga a Policía e Inspectores a atender quejas en máximo 24 horas.',
     '• Inhabilidad para tener animales a condenados.\n• Atención policiva obligatoria en 24h.\n• Agravante por abandono o maltrato en espacio público.'),
    ('Animales como Seres Sintientes', 'Ley 1774 de 2016', 'Derechos y Protección',
     'Reconoce que los animales no son cosas sino seres sintientes que sienten dolor y estrés, tipificando delitos contra su vida e integridad en el Código Penal (Art. 339A).',
     '• Multas de 5 a 60 SMLMV.\n• Prisión de 12 a 36 meses por menoscabo grave.\n• Solidaridad social para impedir actos de crueldad.'),
    ('Protección de tus Datos al Denunciar', 'Ley Estatutaria 1581 de 2012', 'Habeas Data y Privacidad',
     'AnimalGuard protege tu identidad frente a terceros eliminando metadatos EXIF de tus fotos y restringiendo el acceso público a tus datos personales.',
     '• Limpieza automática de metadatos EXIF.\n• Reserva de identidad frente al público.\n• Uso exclusivo para orientación territorial.')
) AS v(titulo, norma_referencia, categoria, resumen_practico, puntos_clave)
WHERE NOT EXISTS (
    SELECT 1 FROM contenidos_educativos c WHERE c.titulo = v.titulo
);

-- ============================================================================
-- SEGURIDAD A NIVEL DE FILA (ROW LEVEL SECURITY - RLS)
-- Cumplimiento Ley Estatutaria 1581 de 2012 (Habeas Data) y RNF01 / RNF05
-- ============================================================================

-- Función auxiliar para consultar el rol del usuario autenticado sin recursión RLS
CREATE OR REPLACE FUNCTION public.obtener_rol_usuario()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT r.nombre
    FROM public.usuarios u
    JOIN public.roles r ON r.id = u.rol_id
    WHERE u.id = auth.uid()
    LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.obtener_rol_usuario() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.obtener_rol_usuario() TO authenticated;

-- Activación de RLS en las 9 tablas
ALTER TABLE roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE usuarios ENABLE ROW LEVEL SECURITY;
ALTER TABLE reportes_maltrato ENABLE ROW LEVEL SECURITY;
ALTER TABLE evidencias_multimedia ENABLE ROW LEVEL SECURITY;
ALTER TABLE albergues ENABLE ROW LEVEL SECURITY;
ALTER TABLE animales_adopcion ENABLE ROW LEVEL SECURITY;
ALTER TABLE solicitudes_adopcion ENABLE ROW LEVEL SECURITY;
ALTER TABLE seguimiento_posadopcion ENABLE ROW LEVEL SECURITY;
ALTER TABLE contenidos_educativos ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------------------
-- Políticas: roles (catálogo de solo lectura para usuarios autenticados)
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "roles_select_autenticados" ON roles;
CREATE POLICY "roles_select_autenticados"
ON roles FOR SELECT
TO authenticated
USING (TRUE);

-- ----------------------------------------------------------------------------
-- Políticas: usuarios (control de perfil propio y Habeas Data)
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "usuarios_select_propio_albergue_admin" ON usuarios;
CREATE POLICY "usuarios_select_propio_albergue_admin"
ON usuarios FOR SELECT
TO authenticated
USING (
    auth.uid() = id
    OR public.obtener_rol_usuario() = 'admin'
    OR EXISTS (
        SELECT 1
        FROM solicitudes_adopcion s
        JOIN animales_adopcion a ON a.id = s.animal_id
        JOIN albergues al ON al.id = a.albergue_id
        WHERE s.postulante_id = usuarios.id
          AND al.responsable_id = auth.uid()
    )
);

DROP POLICY IF EXISTS "usuarios_insert_propio" ON usuarios;
CREATE POLICY "usuarios_insert_propio"
ON usuarios FOR INSERT
TO authenticated
WITH CHECK (
    auth.uid() = id
    AND acepta_habeas_data = TRUE
    AND rol_id IN (SELECT id FROM roles WHERE nombre IN ('ciudadano', 'albergue'))
);

DROP POLICY IF EXISTS "usuarios_update_propio" ON usuarios;
CREATE POLICY "usuarios_update_propio"
ON usuarios FOR UPDATE
TO authenticated
USING (auth.uid() = id)
WITH CHECK (
    auth.uid() = id
    AND acepta_habeas_data = TRUE
    AND rol_id IN (SELECT id FROM roles WHERE nombre IN ('ciudadano', 'albergue'))
);

DROP POLICY IF EXISTS "usuarios_delete_propio_habeas_data" ON usuarios;
CREATE POLICY "usuarios_delete_propio_habeas_data"
ON usuarios FOR DELETE
TO authenticated
USING (auth.uid() = id OR public.obtener_rol_usuario() = 'admin');

-- ----------------------------------------------------------------------------
-- Políticas: reportes_maltrato (cada ciudadano accede únicamente a sus reportes)
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "reportes_select_propios_o_admin" ON reportes_maltrato;
CREATE POLICY "reportes_select_propios_o_admin"
ON reportes_maltrato FOR SELECT
TO authenticated
USING (
    auth.uid() = usuario_id
    OR public.obtener_rol_usuario() = 'admin'
);

DROP POLICY IF EXISTS "reportes_insert_propios" ON reportes_maltrato;
CREATE POLICY "reportes_insert_propios"
ON reportes_maltrato FOR INSERT
TO authenticated
WITH CHECK (
    auth.uid() = usuario_id
    AND declaracion_veracidad = TRUE
);

DROP POLICY IF EXISTS "reportes_update_admin" ON reportes_maltrato;
CREATE POLICY "reportes_update_admin"
ON reportes_maltrato FOR UPDATE
TO authenticated
USING (public.obtener_rol_usuario() = 'admin')
WITH CHECK (public.obtener_rol_usuario() = 'admin');

DROP POLICY IF EXISTS "reportes_delete_propios_o_admin" ON reportes_maltrato;
CREATE POLICY "reportes_delete_propios_o_admin"
ON reportes_maltrato FOR DELETE
TO authenticated
USING (
    auth.uid() = usuario_id
    OR public.obtener_rol_usuario() = 'admin'
);

-- ----------------------------------------------------------------------------
-- Políticas: evidencias_multimedia (restringidas al dueño del reporte o admin)
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "evidencias_select_dueno_o_admin" ON evidencias_multimedia;
CREATE POLICY "evidencias_select_dueno_o_admin"
ON evidencias_multimedia FOR SELECT
TO authenticated
USING (
    public.obtener_rol_usuario() = 'admin'
    OR EXISTS (
        SELECT 1
        FROM reportes_maltrato r
        WHERE r.id = evidencias_multimedia.reporte_id
          AND r.usuario_id = auth.uid()
    )
);

DROP POLICY IF EXISTS "evidencias_insert_dueno" ON evidencias_multimedia;
CREATE POLICY "evidencias_insert_dueno"
ON evidencias_multimedia FOR INSERT
TO authenticated
WITH CHECK (
    exif_eliminado = TRUE
    AND EXISTS (
        SELECT 1
        FROM reportes_maltrato r
        WHERE r.id = evidencias_multimedia.reporte_id
          AND r.usuario_id = auth.uid()
    )
);

DROP POLICY IF EXISTS "evidencias_delete_dueno_o_admin" ON evidencias_multimedia;
CREATE POLICY "evidencias_delete_dueno_o_admin"
ON evidencias_multimedia FOR DELETE
TO authenticated
USING (
    public.obtener_rol_usuario() = 'admin'
    OR EXISTS (
        SELECT 1
        FROM reportes_maltrato r
        WHERE r.id = evidencias_multimedia.reporte_id
          AND r.usuario_id = auth.uid()
    )
);

-- ----------------------------------------------------------------------------
-- Políticas: albergues (visibles para catálogo; gestionados por su responsable)
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "albergues_select_autenticados" ON albergues;
CREATE POLICY "albergues_select_autenticados"
ON albergues FOR SELECT
TO authenticated
USING (TRUE);

DROP POLICY IF EXISTS "albergues_insert_responsable" ON albergues;
CREATE POLICY "albergues_insert_responsable"
ON albergues FOR INSERT
TO authenticated
WITH CHECK (
    auth.uid() = responsable_id
    AND public.obtener_rol_usuario() IN ('albergue', 'admin')
);

DROP POLICY IF EXISTS "albergues_update_responsable" ON albergues;
CREATE POLICY "albergues_update_responsable"
ON albergues FOR UPDATE
TO authenticated
USING (auth.uid() = responsable_id OR public.obtener_rol_usuario() = 'admin')
WITH CHECK (auth.uid() = responsable_id OR public.obtener_rol_usuario() = 'admin');

DROP POLICY IF EXISTS "albergues_delete_responsable" ON albergues;
CREATE POLICY "albergues_delete_responsable"
ON albergues FOR DELETE
TO authenticated
USING (auth.uid() = responsable_id OR public.obtener_rol_usuario() = 'admin');

-- ----------------------------------------------------------------------------
-- Políticas: animales_adopcion (catálogo visible; edición exclusiva del albergue)
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "animales_select_autenticados" ON animales_adopcion;
CREATE POLICY "animales_select_autenticados"
ON animales_adopcion FOR SELECT
TO authenticated
USING (TRUE);

DROP POLICY IF EXISTS "animales_insert_albergue" ON animales_adopcion;
CREATE POLICY "animales_insert_albergue"
ON animales_adopcion FOR INSERT
TO authenticated
WITH CHECK (
    public.obtener_rol_usuario() = 'admin'
    OR EXISTS (
        SELECT 1
        FROM albergues al
        WHERE al.id = animales_adopcion.albergue_id
          AND al.responsable_id = auth.uid()
    )
);

DROP POLICY IF EXISTS "animales_update_albergue" ON animales_adopcion;
CREATE POLICY "animales_update_albergue"
ON animales_adopcion FOR UPDATE
TO authenticated
USING (
    public.obtener_rol_usuario() = 'admin'
    OR EXISTS (
        SELECT 1
        FROM albergues al
        WHERE al.id = animales_adopcion.albergue_id
          AND al.responsable_id = auth.uid()
    )
)
WITH CHECK (
    public.obtener_rol_usuario() = 'admin'
    OR EXISTS (
        SELECT 1
        FROM albergues al
        WHERE al.id = animales_adopcion.albergue_id
          AND al.responsable_id = auth.uid()
    )
);

DROP POLICY IF EXISTS "animales_delete_albergue" ON animales_adopcion;
CREATE POLICY "animales_delete_albergue"
ON animales_adopcion FOR DELETE
TO authenticated
USING (
    public.obtener_rol_usuario() = 'admin'
    OR EXISTS (
        SELECT 1
        FROM albergues al
        WHERE al.id = animales_adopcion.albergue_id
          AND al.responsable_id = auth.uid()
    )
);

-- ----------------------------------------------------------------------------
-- Políticas: solicitudes_adopcion (postulación ciudadana; decisión solo albergue)
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "solicitudes_select_postulante_o_albergue" ON solicitudes_adopcion;
CREATE POLICY "solicitudes_select_postulante_o_albergue"
ON solicitudes_adopcion FOR SELECT
TO authenticated
USING (
    auth.uid() = postulante_id
    OR public.obtener_rol_usuario() = 'admin'
    OR EXISTS (
        SELECT 1
        FROM animales_adopcion a
        JOIN albergues al ON al.id = a.albergue_id
        WHERE a.id = solicitudes_adopcion.animal_id
          AND al.responsable_id = auth.uid()
    )
);

DROP POLICY IF EXISTS "solicitudes_insert_postulante" ON solicitudes_adopcion;
CREATE POLICY "solicitudes_insert_postulante"
ON solicitudes_adopcion FOR INSERT
TO authenticated
WITH CHECK (
    auth.uid() = postulante_id
    AND compromiso_cinco_libertades = TRUE
    AND declaracion_sin_inhabilidad_ley2455 = TRUE
    AND estado_solicitud = 'Pendiente revisión albergue'
);

DROP POLICY IF EXISTS "solicitudes_update_solo_albergue" ON solicitudes_adopcion;
CREATE POLICY "solicitudes_update_solo_albergue"
ON solicitudes_adopcion FOR UPDATE
TO authenticated
USING (
    public.obtener_rol_usuario() = 'admin'
    OR EXISTS (
        SELECT 1
        FROM animales_adopcion a
        JOIN albergues al ON al.id = a.albergue_id
        WHERE a.id = solicitudes_adopcion.animal_id
          AND al.responsable_id = auth.uid()
    )
)
WITH CHECK (
    public.obtener_rol_usuario() = 'admin'
    OR EXISTS (
        SELECT 1
        FROM animales_adopcion a
        JOIN albergues al ON al.id = a.albergue_id
        WHERE a.id = solicitudes_adopcion.animal_id
          AND al.responsable_id = auth.uid()
    )
);

DROP POLICY IF EXISTS "solicitudes_delete_pendiente_postulante" ON solicitudes_adopcion;
CREATE POLICY "solicitudes_delete_pendiente_postulante"
ON solicitudes_adopcion FOR DELETE
TO authenticated
USING (
    (auth.uid() = postulante_id AND estado_solicitud = 'Pendiente revisión albergue')
    OR public.obtener_rol_usuario() = 'admin'
);

-- ----------------------------------------------------------------------------
-- Políticas: seguimiento_posadopcion (hitos 15, 30 y 90 días: adoptante y albergue)
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "seguimiento_select_adoptante_o_albergue" ON seguimiento_posadopcion;
CREATE POLICY "seguimiento_select_adoptante_o_albergue"
ON seguimiento_posadopcion FOR SELECT
TO authenticated
USING (
    public.obtener_rol_usuario() = 'admin'
    OR EXISTS (
        SELECT 1
        FROM solicitudes_adopcion s
        WHERE s.id = seguimiento_posadopcion.solicitud_id
          AND s.postulante_id = auth.uid()
    )
    OR EXISTS (
        SELECT 1
        FROM solicitudes_adopcion s
        JOIN animales_adopcion a ON a.id = s.animal_id
        JOIN albergues al ON al.id = a.albergue_id
        WHERE s.id = seguimiento_posadopcion.solicitud_id
          AND al.responsable_id = auth.uid()
    )
);

DROP POLICY IF EXISTS "seguimiento_insert_adoptante_o_albergue" ON seguimiento_posadopcion;
CREATE POLICY "seguimiento_insert_adoptante_o_albergue"
ON seguimiento_posadopcion FOR INSERT
TO authenticated
WITH CHECK (
    public.obtener_rol_usuario() = 'admin'
    OR EXISTS (
        SELECT 1
        FROM solicitudes_adopcion s
        WHERE s.id = seguimiento_posadopcion.solicitud_id
          AND s.postulante_id = auth.uid()
          AND s.estado_solicitud = 'Aprobada'
    )
    OR EXISTS (
        SELECT 1
        FROM solicitudes_adopcion s
        JOIN animales_adopcion a ON a.id = s.animal_id
        JOIN albergues al ON al.id = a.albergue_id
        WHERE s.id = seguimiento_posadopcion.solicitud_id
          AND s.estado_solicitud = 'Aprobada'
          AND al.responsable_id = auth.uid()
    )
);

DROP POLICY IF EXISTS "seguimiento_update_adoptante_o_albergue" ON seguimiento_posadopcion;
CREATE POLICY "seguimiento_update_adoptante_o_albergue"
ON seguimiento_posadopcion FOR UPDATE
TO authenticated
USING (
    public.obtener_rol_usuario() = 'admin'
    OR EXISTS (
        SELECT 1
        FROM solicitudes_adopcion s
        WHERE s.id = seguimiento_posadopcion.solicitud_id
          AND s.postulante_id = auth.uid()
    )
    OR EXISTS (
        SELECT 1
        FROM solicitudes_adopcion s
        JOIN animales_adopcion a ON a.id = s.animal_id
        JOIN albergues al ON al.id = a.albergue_id
        WHERE s.id = seguimiento_posadopcion.solicitud_id
          AND al.responsable_id = auth.uid()
    )
)
WITH CHECK (
    public.obtener_rol_usuario() = 'admin'
    OR EXISTS (
        SELECT 1
        FROM solicitudes_adopcion s
        WHERE s.id = seguimiento_posadopcion.solicitud_id
          AND s.postulante_id = auth.uid()
    )
    OR EXISTS (
        SELECT 1
        FROM solicitudes_adopcion s
        JOIN animales_adopcion a ON a.id = s.animal_id
        JOIN albergues al ON al.id = a.albergue_id
        WHERE s.id = seguimiento_posadopcion.solicitud_id
          AND al.responsable_id = auth.uid()
    )
);

-- ----------------------------------------------------------------------------
-- Políticas: contenidos_educativos (lectura general; edición solo admin)
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "contenidos_select_autenticados" ON contenidos_educativos;
CREATE POLICY "contenidos_select_autenticados"
ON contenidos_educativos FOR SELECT
TO authenticated
USING (TRUE);

DROP POLICY IF EXISTS "contenidos_manage_admin" ON contenidos_educativos;
CREATE POLICY "contenidos_manage_admin"
ON contenidos_educativos FOR ALL
TO authenticated
USING (public.obtener_rol_usuario() = 'admin')
WITH CHECK (public.obtener_rol_usuario() = 'admin');
-- ============================================================================
-- EXTENSIÓN TRL 5: PERSISTENCIA COMPLETA DE ADOPCIÓN, SEGUIMIENTO Y TRIGGERS
-- ============================================================================

-- 1. Campos complementarios requeridos por el flujo de adopción y seguimiento
ALTER TABLE animales_adopcion
    ADD COLUMN IF NOT EXISTS temperamento TEXT[] DEFAULT '{}';

ALTER TABLE solicitudes_adopcion
    ADD COLUMN IF NOT EXISTS nombre_postulante VARCHAR(120),
    ADD COLUMN IF NOT EXISTS telefono_postulante VARCHAR(30),
    ADD COLUMN IF NOT EXISTS municipio_postulante VARCHAR(30),
    ADD COLUMN IF NOT EXISTS fecha_aprobacion TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS rechazo_automatico BOOLEAN DEFAULT FALSE;

ALTER TABLE seguimiento_posadopcion
    ALTER COLUMN hito_control DROP NOT NULL,
    ALTER COLUMN estado_cumplimiento DROP NOT NULL;

ALTER TABLE seguimiento_posadopcion
    DROP CONSTRAINT IF EXISTS seguimiento_posadopcion_hito_control_check;

ALTER TABLE seguimiento_posadopcion
    ADD CONSTRAINT seguimiento_posadopcion_hito_control_check
    CHECK (hito_control IS NULL OR hito_control IN ('Día 15', 'Día 30', 'Día 90'));

ALTER TABLE seguimiento_posadopcion
    ADD COLUMN IF NOT EXISTS tipo_reporte VARCHAR(30),
    ADD COLUMN IF NOT EXISTS fecha_seguimiento TIMESTAMPTZ DEFAULT NOW(),
    ADD COLUMN IF NOT EXISTS autor VARCHAR(20) DEFAULT 'adoptante',
    ADD COLUMN IF NOT EXISTS leido_albergue BOOLEAN DEFAULT FALSE;

-- Permite múltiples reportes libres (hito_control NULL) y un solo registro por hito 15/30/90
DROP INDEX IF EXISTS uq_seguimiento_solicitud_hito;
CREATE UNIQUE INDEX uq_seguimiento_solicitud_hito
ON seguimiento_posadopcion (solicitud_id, hito_control)
WHERE hito_control IS NOT NULL;

-- 2. Trigger de integridad de adopciones (mantiene estados sincronizados sin relajar RLS)
CREATE OR REPLACE FUNCTION public.sincronizar_estado_adopcion()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NEW.estado_solicitud = 'Pendiente revisión albergue' THEN
            UPDATE public.animales_adopcion
            SET estado_adopcion = 'En proceso'
            WHERE id = NEW.animal_id
              AND estado_adopcion = 'Disponible';
        END IF;
        RETURN NEW;
    END IF;

    IF TG_OP = 'UPDATE' AND NEW.estado_solicitud IS DISTINCT FROM OLD.estado_solicitud THEN
        IF NEW.estado_solicitud = 'Aprobada' THEN
            UPDATE public.animales_adopcion
            SET estado_adopcion = 'Adoptado'
            WHERE id = NEW.animal_id;

            UPDATE public.solicitudes_adopcion
            SET estado_solicitud = 'Rechazada',
                observaciones_albergue = 'El animal fue adoptado por otro postulante',
                rechazo_automatico = TRUE
            WHERE animal_id = NEW.animal_id
              AND id <> NEW.id
              AND estado_solicitud = 'Pendiente revisión albergue';

        ELSIF NEW.estado_solicitud = 'Rechazada' AND OLD.estado_solicitud = 'Pendiente revisión albergue' THEN
            IF NOT EXISTS (
                SELECT 1
                FROM public.solicitudes_adopcion s
                WHERE s.animal_id = NEW.animal_id
                  AND s.estado_solicitud IN ('Pendiente revisión albergue', 'Aprobada')
            ) THEN
                UPDATE public.animales_adopcion
                SET estado_adopcion = 'Disponible'
                WHERE id = NEW.animal_id
                  AND estado_adopcion <> 'Adoptado';
            END IF;
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sincronizar_estado_adopcion ON solicitudes_adopcion;
CREATE TRIGGER trg_sincronizar_estado_adopcion
AFTER INSERT OR UPDATE OF estado_solicitud ON solicitudes_adopcion
FOR EACH ROW
EXECUTE FUNCTION public.sincronizar_estado_adopcion();

-- 3. Ajuste RLS para permitir que usuarios con rol 'albergue' gestionen sus refugios
--    y los refugios comunitarios semilla (responsable_id IS NULL), manteniendo aislamiento ciudadano
DROP POLICY IF EXISTS "animales_insert_albergue" ON animales_adopcion;
CREATE POLICY "animales_insert_albergue"
ON animales_adopcion FOR INSERT
TO authenticated
WITH CHECK (
    public.obtener_rol_usuario() = 'admin'
    OR EXISTS (
        SELECT 1
        FROM albergues al
        WHERE al.id = animales_adopcion.albergue_id
          AND (
              al.responsable_id = auth.uid()
              OR (al.responsable_id IS NULL AND public.obtener_rol_usuario() = 'albergue')
          )
    )
);

DROP POLICY IF EXISTS "animales_update_albergue" ON animales_adopcion;
CREATE POLICY "animales_update_albergue"
ON animales_adopcion FOR UPDATE
TO authenticated
USING (
    public.obtener_rol_usuario() = 'admin'
    OR EXISTS (
        SELECT 1
        FROM albergues al
        WHERE al.id = animales_adopcion.albergue_id
          AND (
              al.responsable_id = auth.uid()
              OR (al.responsable_id IS NULL AND public.obtener_rol_usuario() = 'albergue')
          )
    )
)
WITH CHECK (
    public.obtener_rol_usuario() = 'admin'
    OR EXISTS (
        SELECT 1
        FROM albergues al
        WHERE al.id = animales_adopcion.albergue_id
          AND (
              al.responsable_id = auth.uid()
              OR (al.responsable_id IS NULL AND public.obtener_rol_usuario() = 'albergue')
          )
    )
);

DROP POLICY IF EXISTS "solicitudes_select_postulante_o_albergue" ON solicitudes_adopcion;
CREATE POLICY "solicitudes_select_postulante_o_albergue"
ON solicitudes_adopcion FOR SELECT
TO authenticated
USING (
    auth.uid() = postulante_id
    OR public.obtener_rol_usuario() = 'admin'
    OR EXISTS (
        SELECT 1
        FROM animales_adopcion a
        JOIN albergues al ON al.id = a.albergue_id
        WHERE a.id = solicitudes_adopcion.animal_id
          AND (
              al.responsable_id = auth.uid()
              OR (al.responsable_id IS NULL AND public.obtener_rol_usuario() = 'albergue')
          )
    )
);

DROP POLICY IF EXISTS "solicitudes_update_solo_albergue" ON solicitudes_adopcion;
CREATE POLICY "solicitudes_update_solo_albergue"
ON solicitudes_adopcion FOR UPDATE
TO authenticated
USING (
    public.obtener_rol_usuario() = 'admin'
    OR EXISTS (
        SELECT 1
        FROM animales_adopcion a
        JOIN albergues al ON al.id = a.albergue_id
        WHERE a.id = solicitudes_adopcion.animal_id
          AND (
              al.responsable_id = auth.uid()
              OR (al.responsable_id IS NULL AND public.obtener_rol_usuario() = 'albergue')
          )
    )
)
WITH CHECK (
    public.obtener_rol_usuario() = 'admin'
    OR EXISTS (
        SELECT 1
        FROM animales_adopcion a
        JOIN albergues al ON al.id = a.albergue_id
        WHERE a.id = solicitudes_adopcion.animal_id
          AND (
              al.responsable_id = auth.uid()
              OR (al.responsable_id IS NULL AND public.obtener_rol_usuario() = 'albergue')
          )
    )
);

DROP POLICY IF EXISTS "seguimiento_select_adoptante_o_albergue" ON seguimiento_posadopcion;
CREATE POLICY "seguimiento_select_adoptante_o_albergue"
ON seguimiento_posadopcion FOR SELECT
TO authenticated
USING (
    public.obtener_rol_usuario() = 'admin'
    OR EXISTS (
        SELECT 1
        FROM solicitudes_adopcion s
        WHERE s.id = seguimiento_posadopcion.solicitud_id
          AND s.postulante_id = auth.uid()
    )
    OR EXISTS (
        SELECT 1
        FROM solicitudes_adopcion s
        JOIN animales_adopcion a ON a.id = s.animal_id
        JOIN albergues al ON al.id = a.albergue_id
        WHERE s.id = seguimiento_posadopcion.solicitud_id
          AND (
              al.responsable_id = auth.uid()
              OR (al.responsable_id IS NULL AND public.obtener_rol_usuario() = 'albergue')
          )
    )
);

DROP POLICY IF EXISTS "seguimiento_insert_adoptante_o_albergue" ON seguimiento_posadopcion;
CREATE POLICY "seguimiento_insert_adoptante_o_albergue"
ON seguimiento_posadopcion FOR INSERT
TO authenticated
WITH CHECK (
    public.obtener_rol_usuario() = 'admin'
    OR EXISTS (
        SELECT 1
        FROM solicitudes_adopcion s
        WHERE s.id = seguimiento_posadopcion.solicitud_id
          AND s.postulante_id = auth.uid()
          AND s.estado_solicitud = 'Aprobada'
    )
    OR EXISTS (
        SELECT 1
        FROM solicitudes_adopcion s
        JOIN animales_adopcion a ON a.id = s.animal_id
        JOIN albergues al ON al.id = a.albergue_id
        WHERE s.id = seguimiento_posadopcion.solicitud_id
          AND s.estado_solicitud = 'Aprobada'
          AND (
              al.responsable_id = auth.uid()
              OR (al.responsable_id IS NULL AND public.obtener_rol_usuario() = 'albergue')
          )
    )
);

DROP POLICY IF EXISTS "seguimiento_update_adoptante_o_albergue" ON seguimiento_posadopcion;
CREATE POLICY "seguimiento_update_adoptante_o_albergue"
ON seguimiento_posadopcion FOR UPDATE
TO authenticated
USING (
    public.obtener_rol_usuario() = 'admin'
    OR EXISTS (
        SELECT 1
        FROM solicitudes_adopcion s
        WHERE s.id = seguimiento_posadopcion.solicitud_id
          AND s.postulante_id = auth.uid()
    )
    OR EXISTS (
        SELECT 1
        FROM solicitudes_adopcion s
        JOIN animales_adopcion a ON a.id = s.animal_id
        JOIN albergues al ON al.id = a.albergue_id
        WHERE s.id = seguimiento_posadopcion.solicitud_id
          AND (
              al.responsable_id = auth.uid()
              OR (al.responsable_id IS NULL AND public.obtener_rol_usuario() = 'albergue')
          )
    )
)
WITH CHECK (
    public.obtener_rol_usuario() = 'admin'
    OR EXISTS (
        SELECT 1
        FROM solicitudes_adopcion s
        WHERE s.id = seguimiento_posadopcion.solicitud_id
          AND s.postulante_id = auth.uid()
    )
    OR EXISTS (
        SELECT 1
        FROM solicitudes_adopcion s
        JOIN animales_adopcion a ON a.id = s.animal_id
        JOIN albergues al ON al.id = a.albergue_id
        WHERE s.id = seguimiento_posadopcion.solicitud_id
          AND (
              al.responsable_id = auth.uid()
              OR (al.responsable_id IS NULL AND public.obtener_rol_usuario() = 'albergue')
          )
    )
);

-- 4. Datos semilla iniciales del corredor Bogotá D.C.–Soacha (catálogo real en Supabase)
INSERT INTO albergues (id, responsable_id, nombre_albergue, municipio, localidad_barrio, telefono_contacto, verificado) VALUES
('11111111-1111-4111-8111-111111111101', NULL, 'Albergue Comunitario Huellas del Sur', 'Bogotá D.C.', 'Localidad de Kennedy', '300 000 0001 (demo)', TRUE),
('11111111-1111-4111-8111-111111111102', NULL, 'Refugio Comunitario Patas Libres', 'Soacha', 'Comuna 1 – Compartir', '300 000 0002 (demo)', TRUE)
ON CONFLICT (id) DO NOTHING;

INSERT INTO animales_adopcion (
    id, albergue_id, nombre, especie, edad_aproximada, talla, estado_salud,
    esterilizado, vacunado, temperamento, historia_resumen, foto_url, estado_adopcion
) VALUES
('22222222-2222-4222-8222-222222222201', '11111111-1111-4111-8111-111111111101', 'Luna', 'Perro', '2 años', 'Mediana',
 'Sana y desparasitada', TRUE, TRUE, ARRAY['Juguetona', 'Sociable con niños'],
 'Rescatada de una calle en Kennedy. Es juguetona, aprende rápido y se lleva bien con niños.',
 'https://images.unsplash.com/photo-1561037404-61cd46aa615b', 'Disponible'),
('22222222-2222-4222-8222-222222222202', '11111111-1111-4111-8111-111111111102', 'Canela', 'Gato', '1 año', 'Pequeña',
 'Sana', TRUE, TRUE, ARRAY['Tranquila', 'Hogareña'],
 'Llegó con sus hermanos en una caja. Es tranquila y le encanta dormir al sol.',
 'https://images.unsplash.com/photo-1596854407944-bf87f6fdd49e', 'Disponible'),
('22222222-2222-4222-8222-222222222203', '11111111-1111-4111-8111-111111111102', 'Rocky', 'Perro', '5 años', 'Grande',
 'Recuperado de una fractura en la pata trasera', TRUE, TRUE, ARRAY['Noble', 'Necesita patio'],
 'Fue atropellado y abandonado. Hoy camina bien y busca un hogar con patio.',
 'https://images.unsplash.com/photo-1558788353-f76d92427f16', 'Disponible'),
('22222222-2222-4222-8222-222222222204', '11111111-1111-4111-8111-111111111101', 'Nube', 'Gato', '4 meses', 'Pequeña',
 'Sana; pendiente segunda dosis de vacunas', FALSE, FALSE, ARRAY['Curiosa', 'Activa'],
 'Gatita curiosa encontrada en un parqueadero. El albergue programará su esterilización.',
 'https://images.unsplash.com/photo-1592194996308-7b43878e84a6', 'Disponible'),
('22222222-2222-4222-8222-222222222205', '11111111-1111-4111-8111-111111111102', 'Max', 'Perro', '1 año', 'Mediana',
 'Sano, con esquema de vacunas completo', TRUE, TRUE, ARRAY['Enérgico', 'Le gusta caminar'],
 'Lo encontraron solo cerca de la autopista Sur. Es enérgico y disfruta las caminatas largas.',
 'https://images.unsplash.com/photo-1477884213360-7e9d7dcc1e48', 'Disponible'),
('22222222-2222-4222-8222-222222222206', '11111111-1111-4111-8111-111111111101', 'Toby', 'Perro', '3 años', 'Pequeña',
 'Sano', TRUE, TRUE, ARRAY['Cariñoso', 'Tranquilo'],
 'Lo entregó una familia que no podía cuidarlo, en lugar de abandonarlo. Es muy cariñoso.',
 'https://images.unsplash.com/photo-1583337130417-3346a1be7dee', 'Disponible')
ON CONFLICT (id) DO NOTHING;