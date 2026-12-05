// src/services/jurisdiccionService.js
// Autor: Fabián Andrés Peña González - Motor de Enrutamiento Territorial y Reglas de Negocio

export const LIMITES_TERRITORIALES = {
  soacha: {
    latMin: 4.4800,
    latMax: 4.6015,
    lonMin: -74.2650,
    lonMax: -74.1750,
  },
  bogotaNorteCentroBosa: {
    latMin: 4.6015,
    latMax: 4.8360,
    lonMin: -74.2250,
    lonMax: -73.9900,
  },
  bogotaSurOriente: {
    latMin: 4.4600,
    latMax: 4.6015,
    lonMin: -74.1750,
    lonMax: -74.0200,
  },
};

export const validarCoordenadas = (lat, lon) => {
  if (
    lat === null ||
    lat === undefined ||
    lon === null ||
    lon === undefined ||
    typeof lat === 'boolean' ||
    typeof lon === 'boolean' ||
    (typeof lat === 'string' && lat.trim() === '') ||
    (typeof lon === 'string' && lon.trim() === '')
  ) {
    return { valida: false, latNum: null, lonNum: null };
  }

  const latNum = Number(lat);
  const lonNum = Number(lon);

  if (!Number.isFinite(latNum) || !Number.isFinite(lonNum)) {
    return { valida: false, latNum: null, lonNum: null };
  }

  if (latNum < -90 || latNum > 90 || lonNum < -180 || lonNum > 180) {
    return { valida: false, latNum: null, lonNum: null };
  }

  return { valida: true, latNum, lonNum };
};

export const determinarJurisdiccion = (lat, lon) => {
  const { valida, latNum, lonNum } = validarCoordenadas(lat, lon);

  if (!valida) {
    return {
      valida: false,
      enCobertura: false,
      codigo: 'COORDENADA_INVALIDA',
      municipio: null,
      municipioDb: null,
      entidad: null,
      canales: null,
      mensaje:
        'Coordenadas inválidas. Verifica que la latitud esté entre -90 y 90 y la longitud entre -180 y 180.',
    };
  }

  const { soacha, bogotaNorteCentroBosa, bogotaSurOriente } = LIMITES_TERRITORIALES;

  const esSoacha =
    latNum >= soacha.latMin &&
    latNum <= soacha.latMax &&
    lonNum >= soacha.lonMin &&
    lonNum <= soacha.lonMax;

  if (esSoacha) {
    return {
      valida: true,
      enCobertura: true,
      codigo: 'SOACHA',
      municipio: 'Soacha (Cundinamarca)',
      municipioDb: 'Soacha',
      entidad: 'Inspección de Policía de Soacha / Policía Ambiental y Ecológica',
      canales:
        'Línea 123 | Inspecciones de Policía (Comunas 1 a 6) | Atención máx. 24h (Art. 10, Ley 2455 de 2025).',
      mensaje: 'Ubicación validada dentro de la cobertura territorial de Soacha.',
    };
  }

  const esBogotaNorteCentroBosa =
    latNum > bogotaNorteCentroBosa.latMin &&
    latNum <= bogotaNorteCentroBosa.latMax &&
    lonNum >= bogotaNorteCentroBosa.lonMin &&
    lonNum <= bogotaNorteCentroBosa.lonMax;

  const esBogotaSurOriente =
    latNum >= bogotaSurOriente.latMin &&
    latNum <= bogotaSurOriente.latMax &&
    lonNum > bogotaSurOriente.lonMin &&
    lonNum <= bogotaSurOriente.lonMax;

  if (esBogotaNorteCentroBosa || esBogotaSurOriente) {
    return {
      valida: true,
      enCobertura: true,
      codigo: 'BOGOTA',
      municipio: 'Bogotá D.C.',
      municipioDb: 'Bogotá D.C.',
      entidad: 'Instituto Distrital de Protección y Bienestar Animal (IDPYBA) / Escuadrón Anticrueldad',
      canales: 'Línea 123 (Urgencias) | Línea (601) 439 9801 | Bogotá Te Escucha.',
      mensaje: 'Ubicación validada dentro de la cobertura territorial de Bogotá D.C.',
    };
  }

  return {
    valida: true,
    enCobertura: false,
    codigo: 'FUERA_DE_COBERTURA',
    municipio: null,
    municipioDb: null,
    entidad: null,
    canales: 'Línea nacional 123 | Fiscalía General de la Nación (Grupo GELMA - Línea 122).',
    mensaje:
      'La ubicación está fuera del corredor de cobertura Bogotá D.C.–Soacha. No se asignó una jurisdicción automática.',
  };
};

export const calcularUrgenciaLeyAngel = (tipoMaltrato) => {
  if (tipoMaltrato === 'Agresión física activa / Sevicia') return 'Alta (Atención Inmediata 24h)';
  if (tipoMaltrato === 'Abandono en vía pública') return 'Media';
  return 'Baja';
};

export const normalizarUrgenciaDb = (tipoMaltrato) => {
  const nivel = calcularUrgenciaLeyAngel(tipoMaltrato);
  if (nivel.startsWith('Alta')) return 'Alta';
  if (nivel.startsWith('Media')) return 'Media';
  return 'Baja';
};