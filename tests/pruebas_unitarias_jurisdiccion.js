// tests/pruebas_unitarias_jurisdiccion.js
// Suite de pruebas unitarias para validacion territorial (RF03) y urgencia Ley 2455 de 2025
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const rutaServicio = path.join(__dirname, '..', 'src', 'services', 'jurisdiccionService.js');
const codigoFuente = fs.readFileSync(rutaServicio, 'utf8');
const codigoCjs =
  codigoFuente.replace(/^\s*export\s+const\s+/gm, 'const ') +
  '\nmodule.exports = { LIMITES_TERRITORIALES, validarCoordenadas, determinarJurisdiccion, calcularUrgenciaLeyAngel, normalizarUrgenciaDb };';

const modulo = { exports: {} };
vm.runInNewContext(codigoCjs, { module: modulo, exports: modulo.exports });
const { determinarJurisdiccion, normalizarUrgenciaDb } = modulo.exports;

const casos = [
  {
    id: 'U01',
    escenario: 'Bogota D.C. - Bosa',
    entrada: 'lat=4.6180, lon=-74.1900',
    esperado: 'codigo=BOGOTA | enCobertura=true | municipioDb=Bogotá D.C.',
    ejecutar: () => {
      const r = determinarJurisdiccion(4.618, -74.19);
      return {
        obtenido: `codigo=${r.codigo} | enCobertura=${r.enCobertura} | municipioDb=${r.municipioDb}`,
        ok: r.valida && r.enCobertura && r.codigo === 'BOGOTA' && r.municipioDb === 'Bogotá D.C.',
      };
    },
  },
  {
    id: 'U02',
    escenario: 'Bogota D.C. - Ciudad Bolivar',
    entrada: 'lat=4.5650, lon=-74.1550',
    esperado: 'codigo=BOGOTA | enCobertura=true | municipioDb=Bogotá D.C.',
    ejecutar: () => {
      const r = determinarJurisdiccion(4.565, -74.155);
      return {
        obtenido: `codigo=${r.codigo} | enCobertura=${r.enCobertura} | municipioDb=${r.municipioDb}`,
        ok: r.valida && r.enCobertura && r.codigo === 'BOGOTA' && r.municipioDb === 'Bogotá D.C.',
      };
    },
  },
  {
    id: 'U03',
    escenario: 'Soacha - Centro / San Luis',
    entrada: 'lat=4.5794, lon=-74.2168',
    esperado: 'codigo=SOACHA | enCobertura=true | municipioDb=Soacha',
    ejecutar: () => {
      const r = determinarJurisdiccion(4.5794, -74.2168);
      return {
        obtenido: `codigo=${r.codigo} | enCobertura=${r.enCobertura} | municipioDb=${r.municipioDb}`,
        ok: r.valida && r.enCobertura && r.codigo === 'SOACHA' && r.municipioDb === 'Soacha',
      };
    },
  },
  {
    id: 'U04',
    escenario: 'Fuera del corredor - Medellin',
    entrada: 'lat=6.2442, lon=-75.5812',
    esperado: 'codigo=FUERA_DE_COBERTURA | municipio=null | entidad=null',
    ejecutar: () => {
      const r = determinarJurisdiccion(6.2442, -75.5812);
      return {
        obtenido: `codigo=${r.codigo} | municipio=${r.municipio} | entidad=${r.entidad}`,
        ok: r.valida && !r.enCobertura && r.codigo === 'FUERA_DE_COBERTURA' && r.municipio === null && r.entidad === null,
      };
    },
  },
  {
    id: 'U05',
    escenario: 'Fuera del corredor - Chia (limite norte)',
    entrada: 'lat=4.8616, lon=-74.0587',
    esperado: 'codigo=FUERA_DE_COBERTURA | municipio=null | entidad=null',
    ejecutar: () => {
      const r = determinarJurisdiccion(4.8616, -74.0587);
      return {
        obtenido: `codigo=${r.codigo} | municipio=${r.municipio} | entidad=${r.entidad}`,
        ok: r.valida && !r.enCobertura && r.codigo === 'FUERA_DE_COBERTURA' && r.municipio === null && r.entidad === null,
      };
    },
  },
  {
    id: 'U06',
    escenario: 'Coordenadas fuera de rango geografico',
    entrada: 'lat=95, lon=-74.2',
    esperado: 'codigo=COORDENADA_INVALIDA | valida=false | municipio=null',
    ejecutar: () => {
      const r = determinarJurisdiccion(95, -74.2);
      return {
        obtenido: `codigo=${r.codigo} | valida=${r.valida} | municipio=${r.municipio}`,
        ok: !r.valida && !r.enCobertura && r.codigo === 'COORDENADA_INVALIDA' && r.municipio === null,
      };
    },
  },
  {
    id: 'U07',
    escenario: 'Coordenadas nulas',
    entrada: 'lat=null, lon=-74.2',
    esperado: 'codigo=COORDENADA_INVALIDA | valida=false | entidad=null',
    ejecutar: () => {
      const r = determinarJurisdiccion(null, -74.2);
      return {
        obtenido: `codigo=${r.codigo} | valida=${r.valida} | entidad=${r.entidad}`,
        ok: !r.valida && !r.enCobertura && r.codigo === 'COORDENADA_INVALIDA' && r.entidad === null,
      };
    },
  },
  {
    id: 'U08',
    escenario: 'Coordenadas no numericas / vacias',
    entrada: 'lat="abc", lon=""',
    esperado: 'codigo=COORDENADA_INVALIDA | valida=false | entidad=null',
    ejecutar: () => {
      const r = determinarJurisdiccion('abc', '');
      return {
        obtenido: `codigo=${r.codigo} | valida=${r.valida} | entidad=${r.entidad}`,
        ok: !r.valida && !r.enCobertura && r.codigo === 'COORDENADA_INVALIDA' && r.entidad === null,
      };
    },
  },
  {
    id: 'U09',
    escenario: 'Clasificacion de urgencia Ley 2455 de 2025',
    entrada: 'Sevicia / Abandono / Falta de alimentacion',
    esperado: 'Alta / Media / Baja',
    ejecutar: () => {
      const a = normalizarUrgenciaDb('Agresión física activa / Sevicia');
      const m = normalizarUrgenciaDb('Abandono en vía pública');
      const b = normalizarUrgenciaDb('Falta de alimentación');
      return {
        obtenido: `${a} / ${m} / ${b}`,
        ok: a === 'Alta' && m === 'Media' && b === 'Baja',
      };
    },
  },
];

console.log('======================================================================');
console.log('ANIMALGUARD - PRUEBAS UNITARIAS DE JURISDICCION Y URGENCIA (RF03)');
console.log('======================================================================\n');

let aprobadas = 0;
for (const caso of casos) {
  const res = caso.ejecutar();
  if (res.ok) aprobadas += 1;
  console.log(`[${res.ok ? 'PASS' : 'FAIL'}] ${caso.id} - ${caso.escenario}`);
  console.log(`       Entrada  : ${caso.entrada}`);
  console.log(`       Esperado : ${caso.esperado}`);
  console.log(`       Obtenido : ${res.obtenido}`);
}

console.log('\n======================================================================');
console.log(`RESUMEN: ${aprobadas}/${casos.length} pruebas unitarias aprobadas.`);
console.log('======================================================================');

if (aprobadas !== casos.length) process.exit(1);