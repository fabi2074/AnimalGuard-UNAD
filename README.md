# AnimalGuard — Prototipo Móvil de Protección y Bienestar Animal

**AnimalGuard** es un prototipo de aplicación móvil diseñado para fortalecer el reporte ciudadano de maltrato animal, la adopción responsable con trazabilidad y la educación normativa en el corredor **Bogotá D.C. – Soacha (Cundinamarca)**.

Proyecto desarrollado para el programa de **Ingeniería de Sistemas** de la **Universidad Nacional Abierta y a Distancia (UNAD)** — **Grupo 115** (Periodo académico 2026–2), alineado con los Objetivos de Desarrollo Sostenible **ODS 11** (*Ciudades y comunidades sostenibles*) y **ODS 15** (*Vida de ecosistemas terrestres*).

## Alcance Técnico (Nivel TRL 5)

El proyecto alcanza un nivel de madurez tecnológica **TRL 5** (validación de componentes integrados en entorno relevante):

- **Prototipo móvil integrado en tiempo real:** Todos los módulos funcionales (autenticación con consentimiento, denuncias georreferenciadas, adopción responsable, seguimiento posadopción y educación normativa) operan en dispositivo real mediante **Expo Go**, conectados a **Supabase** a través de `@supabase/supabase-js`.
- **Autenticación real y persistencia de sesión:** El ingreso se gestiona mediante **Supabase Auth (JWT)** con almacenamiento cifrado de sesión en `expo-secure-store`, permitiendo conservar el estado del usuario, sus denuncias y sus postulaciones al reiniciar la aplicación.
- **Base de datos relacional y seguridad RLS:** El esquema de 9 tablas (`database/schema.sql`) incluye restricciones normativas (`CHECK`), disparadores (`triggers`) para transiciones de estado en adopción y políticas de seguridad a nivel de fila (**Row Level Security, RLS**) desplegadas y verificadas en **Supabase (PostgreSQL)**.
- **Sincronización Offline-First acotada (RF06):** Las denuncias pueden guardarse temporalmente como borradores locales cifrados (`expo-secure-store`) cuando no hay conectividad, sincronizarse hacia Supabase al recuperar red y eliminarse automáticamente del almacenamiento local tras confirmar el registro en la nube.

## Módulos Implementados

### 1. Autenticación, Roles y Privacidad (`App.js`, `supabaseClient.js`)

- Registro e inicio de sesión con correo y contraseña mediante **Supabase Auth (JWT)** y creación automática del perfil en `public.usuarios` (y registro de refugio en `public.albergues` para cuentas con rol de albergue).
- Consentimiento previo, expreso e informado de **Habeas Data (Ley 1581 de 2012)** con enlace directo al texto oficial de la norma.
- Control de acceso basado en roles (**Ciudadano** y **Albergue**) respaldado en la capa de datos por políticas **RLS**.

### 2. Denuncias de Maltrato, Jurisdicción y Modo Offline (`DenunciasComponent.js`, `jurisdiccionService.js`, `denunciasStorage.js`)

- Registro estructurado del tipo de maltrato, descripción de hechos y clasificación automática de urgencia conforme a la **Ley Ángel (Ley 2455 de 2025)**.
- **Limpieza automática de metadatos EXIF** en fotografías mediante `expo-image-manipulator` para resguardar la privacidad del denunciante.
- **Validación y detección automática de jurisdicción por GPS** (`expo-location`):
  - **Bogotá D.C.:** Enruta al Instituto Distrital de Protección y Bienestar Animal (**IDPYBA**) / Escuadrón Anticrueldad (Línea 123, línea `(601) 439 9801` y Bogotá Te Escucha).
  - **Soacha (Cundinamarca):** Enruta a las Inspecciones de Policía (Comunas 1 a 6) y Policía Ambiental y Ecológica, recordando el plazo de atención de máximo 24 horas (Art. 10, Ley 2455 de 2025).
  - **Coordenadas inválidas o fuera de cobertura:** Rechaza coordenadas nulas, no numéricas o fuera de rango (`COORDENADA_INVALIDA`) y detecta ubicaciones externas al corredor Bogotá–Soacha (`FUERA_DE_COBERTURA`) sin asignar jurisdicción automática.
- **Cola offline-first (RF06):** Permite guardar borradores locales cifrados en el dispositivo, sincronizarlos hacia `public.reportes_maltrato` en Supabase y depurarlos localmente una vez confirmada su recepción.

### 3. Adopción Responsable y Seguimiento Posadopción (`AdopcionEducacionComponent.js`, `adopcionService.js`)

- Catálogo conectado a `public.animales_adopcion` en Supabase con filtros por especie y municipio.
- Postulación en **3 pasos** persistida en `public.solicitudes_adopcion` con recolección de datos mínimos (Ley 1581 de 2012) y declaración juramentada obligatoria de no inhabilidad (**Ley 2455 de 2025**).
- **Panel de Albergue:** Publicación de nuevos animales con limpieza de metadatos EXIF y gestión de postulaciones con *triggers* automáticos en PostgreSQL (cambio a `En proceso` al postular, cambio a `Adoptado` al aprobar y rechazo automático de solicitudes competidoras).
- **Seguimiento posadopción:** Registro persistido en `public.seguimiento_posadopcion` con hitos obligatorios a **15, 30 y 90 días** y visibilidad controlada por RLS entre adoptante y albergue.

### 4. Educación Normativa (`AdopcionEducacionComponent.js`)

- Ruta de aprendizaje interactiva de **7 unidades** sobre la legislación colombiana de protección animal (**Leyes 84/1989, 1774/2016, 2054/2020 y 2455/2025**).
- Incluye evaluaciones por unidad, sistema de insignias y glosario jurídico y práctico.

## Estructura del Repositorio

```text
AnimalGuard-UNAD/
├── assets/                                  # Íconos y recursos gráficos de la aplicación
├── database/
│   └── schema.sql                           # Modelo relacional (9 tablas, triggers, RLS y datos semilla)
├── src/
│   ├── components/
│   │   ├── DenunciasComponent.js            # Módulo de denuncias, GPS, limpieza EXIF y cola RF06
│   │   └── AdopcionEducacionComponent.js    # Módulo de adopción, seguimiento posadopción y educación
│   └── services/
│       ├── supabaseClient.js                # Cliente Supabase con persistencia segura (SecureStore)
│       ├── jurisdiccionService.js           # Validación geográfica Bogotá–Soacha y urgencia Ley 2455
│       ├── denunciasStorage.js              # Gestión de borradores offline y sincronización Supabase
│       └── adopcionService.js               # Operaciones CRUD en la nube para adopción y seguimiento
├── tests/
│   ├── pruebas_unitarias_jurisdiccion.js    # Suite unitaria de validación territorial y urgencia (9 casos)
│   └── pruebas_trl5_supabase.js             # Suite de integración real, triggers y seguridad RLS (7 casos)
├── App.js                                   # Autenticación Supabase, roles y consentimiento Ley 1581
├── app.json                                 # Configuración del proyecto Expo
├── package.json                             # Dependencias y scripts
└── README.md
```

## Requisitos e Instalación Local

### Requisitos previos

- **Node.js `v22.13` o superior**.
- **Git** instalado en el equipo.
- Proyecto activo en **Supabase** con el esquema `database/schema.sql` ejecutado.
- Aplicación **Expo Go** instalada en un dispositivo móvil (Android o iOS) con acceso a internet.

### Pasos para ejecutar el prototipo

1. **Clonar el repositorio e instalar dependencias:**

   ```bash
   git clone [https://github.com/fabi2074/AnimalGuard-UNAD.git](https://github.com/fabi2074/AnimalGuard-UNAD.git)
   cd AnimalGuard-UNAD
   npm install
   ```

2. **Desplegar la base de datos en Supabase:**
   - Abre el **SQL Editor** en tu proyecto de Supabase y ejecuta `database/schema.sql` (crea las 9 tablas, *triggers*, políticas RLS y catálogo semilla).
   - Para pruebas inmediatas en desarrollo, desactiva la verificación obligatoria de correo en **Authentication -> Providers -> Email** (*Confirm email*).

3. **Configurar variables de entorno:**
   Crea un archivo `.env` en la raíz del proyecto (excluido del repositorio mediante `.gitignore`) con las credenciales públicas de tu instancia de Supabase:

   ```env
   EXPO_PUBLIC_SUPABASE_URL=[https://tu-proyecto.supabase.co](https://tu-proyecto.supabase.co)
   EXPO_PUBLIC_SUPABASE_ANON_KEY=tu_clave_anon_publica
   ```

4. **Iniciar el servidor de desarrollo de Expo:**

   ```bash
   npx expo start -c
   ```

5. **Ejecutar en el dispositivo móvil:**
   - Escanea el código QR generado en la terminal con **Expo Go** (Android) o la cámara del dispositivo (iOS).
   - Concede los permisos de **ubicación (GPS)** y **galería/cámara** cuando sean solicitados.

## Verificación y Pruebas Automatizadas (TRL 5)

El repositorio incluye dos suites ejecutables con Node.js que documentan entradas, resultados esperados y resultados obtenidos:

1. **Pruebas unitarias de enrutamiento territorial y urgencia (RF03) — 9/9 aprobadas:**
   Valida puntos dentro de Bogotá D.C. (Bosa y Ciudad Bolívar), Soacha, ubicaciones fuera de cobertura (Medellín y Chía), coordenadas inválidas (fuera de rango, nulas y no numéricas) y clasificación de urgencia bajo la Ley 2455 de 2025.

   ```bash
   node tests/pruebas_unitarias_jurisdiccion.js
   ```

2. **Pruebas de integración en Supabase y seguridad RLS (TRL 5) — 7/7 aprobadas:**
   Requiere el archivo `.env` configurado. Valida registro JWT con Habeas Data, aislamiento RLS de reportes entre ciudadanos, bloqueo de publicación de animales para el rol ciudadano, transición automática por *trigger* a `En proceso` y `Adoptado` con auto-rechazo de solicitudes competidoras, bloqueo de auto-aprobación y aislamiento RLS en seguimiento posadopción.

   ```bash
   node tests/pruebas_trl5_supabase.js
   ```

## Marco Normativo Integrado

| Norma | Aplicación en AnimalGuard |
| ----- | ----- |
| **Ley 84 de 1989** | Estatuto Nacional de Protección de los Animales (contenidos educativos). |
| **Ley Estatutaria 1581 de 2012** | Consentimiento de Habeas Data, minimización de datos, políticas RLS y limpieza de metadatos EXIF. |
| **Ley 1774 de 2016** | Reconocimiento de animales como seres sintientes y tipificación penal del maltrato. |
| **Ley 2054 de 2020** | Atenuación de consecuencias sociales por abandono y fortalecimiento de albergues. |
| **Ley 2455 de 2025 (Ley Ángel)** | Priorización de urgencias, atención en 24h y filtro de no inhabilidad para adoptantes. |

## Equipo de Desarrollo — Grupo 115 (UNAD)

- **Fabián Andrés Peña González** — Arquitectura, base de datos relacional y políticas RLS (`schema.sql`), servicio de jurisdicción territorial (`jurisdiccionService.js`), integración con Supabase (`App.js`, `supabaseClient.js`, `adopcionService.js`) y suite de pruebas TRL 5.
- **Fabián Alexis Hernández Peinado** — Módulo de denuncias, geolocalización GPS, eliminación de metadatos EXIF y almacenamiento local con cola de sincronización (`DenunciasComponent.js`, `denunciasStorage.js`).
- **Iván Antonio Parada Meneses** — Módulo de adopción responsable, panel de albergue, seguimiento posadopción y curso educativo normativo (`AdopcionEducacionComponent.js`).

## Trabajo Futuro

- Validación formal de usabilidad con usuarios finales en campo mediante la escala **SUS** (*System Usability Scale*).
- Aislamiento estricto por propietario de refugio (`responsable_id = auth.uid()`) para entornos multi-albergue en producción (TRL 6+).
- Configuración de compilaciones nativas independientes (`.apk` / `.aab`) mediante EAS Build para distribución fuera de Expo Go.

## Licencia

Este proyecto se distribuye bajo la licencia incluida en el archivo `LICENSE` del repositorio, con fines académicos y de impacto social.