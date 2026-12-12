// Los presets: cómo se ve una escena — fondo, luces, piso, grilla, contornos y el entorno del
// render final. Lo que cuesta GPU (antialiasing, tamaño de las sombras, prender el AO o el bloom,
// muestras del render) no está acá: es la CALIDAD (quality.js). Son DATOS: un cliente nuevo es un preset nuevo (o uno que pisa algunos valores
// de otro), no código.
//
// `camera` es cómo se siente el visor: cuánto dura una animación de la cámara (ms), con qué
// easing, la inercia al soltar el mouse (damping, 0 sin inercia) y cuánto aire deja el encuadre
// alrededor de lo encuadrado (margin: 1.15, lo encuadrado ocupa 1/1.15 de la pantalla).
//
// El radio del AO (y las distancias) van en función de `area` (el radio de la zona de trabajo, en la unidad de la
// escena), así el mismo preset sirve en cm, en mm o en m: el motor escala sombras, grilla y
// niebla con ella.
//
// `godrays` es la luz volumétrica (ver godrays.js): null en los de fábrica, para no cambiar su look.
//
// Puro: no importa three ni DOM.

import { GODRAYS_DEFAULTS, mergeGodrays } from './godrays.js';

/**
 * @typedef {{
 *   background: string,
 *   sky: { top: string, bottom: string } | null,
 *   fog: { near: number, far: number } | null,
 *   exposure: number,
 *   toneMapping: ToneMapping,
 *   environment: { intensity: number },
 *   hemisphere: { sky: string, ground: string, intensity: number },
 *   sun: { color: string, intensity: number, direction: [number, number, number], shadows: boolean },
 *   floor: { color: string, roughness: number } | null,
 *   grid: { color: string, opacity: number, divisions: number } | null,
 *   selection: { color: string, strength: number, thickness: number, detailStrength: number, detailThickness: number },
 *   edges: { enabled: boolean, normalThreshold: number, depthThreshold: number, darken: number },
 *   bloom: { strength: number, radius: number, threshold: number },
 *   ao: { radius: number, intensity: number },
 *   godrays: import('./godrays.js').GodraysLook | null,
 *   render: { bounces: number, sky: string, ground: string, environmentIntensity: number },
 *   camera: { duration: number, easing: string, damping: number, margin: number },
 *   effects: Effects,
 * }} Preset
 */

/**
 * Cómo se pasa la luz de la escena (HDR, lineal) a la pantalla. 'aces' es el de siempre (ACES
 * Filmic: contraste y saturación de cine); 'agx' quema los blancos con más suavidad y no vira los
 * colores saturados (el look "de arquitectura"); 'neutral' (Khronos PBR Neutral) respeta el color
 * base de los materiales (catálogos); 'linear', 'reinhard' y 'cineon' son los clásicos; 'none'
 * no comprime nada.
 * @typedef {'aces' | 'agx' | 'neutral' | 'linear' | 'reinhard' | 'cineon' | 'none'} ToneMapping
 */
/** Los tone mappings que entiende el motor (ver ToneMapping). */
export const TONE_MAPPINGS = /** @type {readonly ToneMapping[]} */ (Object.freeze(['aces', 'agx', 'neutral', 'linear', 'reinhard', 'cineon', 'none']));

/**
 * Efectos de cámara, todos apagados de fábrica (van después del tone mapping, salvo la
 * profundidad de campo):
 * `vignette` (0 a 1: cuánto se oscurecen las esquinas), `grain` (0 a 1: grano de película),
 * `lut` (null, o la URL de un .cube / .3dl: una gradación de color), `lutIntensity` (0 a 1),
 * `dof` (profundidad de campo), `focus` ('target': el objetivo de la cámara; un número: la
 * distancia desde la cámara; o un punto [x, y, z]), `aperture` (cuánto se desenfoca lo que está
 * fuera de foco, relativo a la distancia de foco) y `maxBlur` (el desenfoque máximo, en fracción
 * de la pantalla).
 * @typedef {{ vignette: number, grain: number, lut: string | null, lutIntensity: number,
 *   dof: boolean, focus: 'target' | number | [number, number, number], aperture: number, maxBlur: number }} Effects
 */
/** @type {Readonly<Effects>} */
const EFECTOS = Object.freeze({ vignette: 0, grain: 0, lut: null, lutIntensity: 1, dof: false, focus: 'target', aperture: 0.02, maxBlur: 0.01 });

/** @type {Preset} */
const STUDIO = {
  background: '#e9e9ec',
  sky: { top: '#f6f7fb', bottom: '#c4c6ce' },
  fog: { near: 1.8, far: 4.8 },
  exposure: 1,
  toneMapping: 'aces',
  environment: { intensity: 0.35 },
  hemisphere: { sky: '#ffffff', ground: '#8a8a90', intensity: 0.9 },
  sun: { color: '#ffffff', intensity: 2.2, direction: [0.45, 0.82, 0.35], shadows: true },
  floor: { color: '#d9d9dd', roughness: 1 },
  grid: { color: '#9a9aa2', opacity: 0.25, divisions: 28 },
  selection: { color: '#2f6fd6', strength: 3, thickness: 1.2, detailStrength: 1.2, detailThickness: 0.25 },
  edges: { enabled: false, normalThreshold: 0.7, depthThreshold: 0.6, darken: 0.55 },
  bloom: { strength: 0.8, radius: 0.4, threshold: 1 },
  ao: { radius: 0.03, intensity: 1 },
  godrays: null,
  render: { bounces: 5, sky: '#ffffff', ground: '#9a9aa2', environmentIntensity: 1 },
  camera: { duration: 450, easing: 'ease-in-out', damping: 0.12, margin: 1.15 },
  effects: { ...EFECTOS },
};

/** @type {Preset} */
const WARM = {
  background: '#f2e3cd',
  sky: { top: '#fff7ec', bottom: '#dcc2a0' },
  fog: { near: 1.8, far: 4.8 },
  exposure: 1,
  toneMapping: 'aces',
  environment: { intensity: 0.3 },
  hemisphere: { sky: '#fff3df', ground: '#9c7a5c', intensity: 0.9 },
  sun: { color: '#ffe0b5', intensity: 2.4, direction: [0.44, 0.8, 0.33], shadows: true },
  floor: { color: '#e6d2b5', roughness: 1 },
  grid: { color: '#a87b58', opacity: 0.22, divisions: 28 },
  selection: { color: '#a84a1f', strength: 3, thickness: 1.2, detailStrength: 1.2, detailThickness: 0.25 },
  edges: { enabled: false, normalThreshold: 0.7, depthThreshold: 0.6, darken: 0.55 },
  bloom: { strength: 0.8, radius: 0.4, threshold: 1 },
  ao: { radius: 0.03, intensity: 1 },
  godrays: null,
  render: { bounces: 5, sky: '#fff6ea', ground: '#b8987a', environmentIntensity: 1 },
  camera: { duration: 450, easing: 'ease-in-out', damping: 0.12, margin: 1.15 },
  effects: { ...EFECTOS },
};

/** @type {Preset} */
const DARK = {
  background: '#141418',
  sky: { top: '#3a3f4a', bottom: '#0c0c0f' },
  fog: null,
  exposure: 1,
  toneMapping: 'aces',
  environment: { intensity: 0.4 },
  hemisphere: { sky: '#8fa6ff', ground: '#1a1712', intensity: 0.55 },
  sun: { color: '#fff1dc', intensity: 2.4, direction: [0.5, 0.65, 0.45], shadows: true },
  floor: { color: '#1d1d22', roughness: 0.92 },
  grid: { color: '#4a4248', opacity: 0.5, divisions: 28 },
  selection: { color: '#e2984f', strength: 3, thickness: 1.2, detailStrength: 1.2, detailThickness: 0.25 },
  edges: { enabled: false, normalThreshold: 0.7, depthThreshold: 0.6, darken: 0.55 },
  bloom: { strength: 0.8, radius: 0.4, threshold: 1 },
  ao: { radius: 0.03, intensity: 1 },
  godrays: null,
  render: { bounces: 5, sky: '#3a3f4a', ground: '#0c0c0f', environmentIntensity: 1 },
  camera: { duration: 450, easing: 'ease-in-out', damping: 0.12, margin: 1.15 },
  effects: { ...EFECTOS },
};

/** Los presets que trae el motor. Una app agrega los suyos con `definePreset`. */
export const PRESETS = /** @type {Record<string, Preset>} */ ({ studio: STUDIO, warm: WARM, dark: DARK });

/** ¿Es un objeto plano (no un array, no null)? @param {unknown} v @returns {v is Record<string, unknown>} */
const plano = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

/** Un número finito entre a y b. @param {unknown} v @param {number} a @param {number} b */
const entre = (v, a, b) => typeof v === 'number' && Number.isFinite(v) && v >= a && v <= b;

/**
 * Los valores que no son solo un color o un número suelto: el tone mapping y los efectos. Un
 * valor fuera de rango es un error claro, no un look roto en silencio.
 * @param {Record<string, any>} p
 */
function validar(p) {
  if (!TONE_MAPPINGS.includes(p.toneMapping)) throw new Error(`toneMapping: va ${TONE_MAPPINGS.map((t) => `'${t}'`).join(', ')} (vino ${JSON.stringify(p.toneMapping)})`);
  const e = p.effects;
  /** @param {boolean} ok @param {string} k @param {string} va */
  const exigir = (ok, k, va) => { if (!ok) throw new RangeError(`effects.${k}: va ${va} (vino ${JSON.stringify(e[k])})`); };
  exigir(entre(e.vignette, 0, 1), 'vignette', 'de 0 a 1');
  exigir(entre(e.grain, 0, 1), 'grain', 'de 0 a 1');
  exigir(e.lut === null || (typeof e.lut === 'string' && e.lut.length > 0), 'lut', 'null o la URL de un .cube / .3dl');
  exigir(entre(e.lutIntensity, 0, 1), 'lutIntensity', 'de 0 a 1');
  exigir(typeof e.dof === 'boolean', 'dof', 'true o false');
  const f = e.focus;
  exigir(f === 'target' || (entre(f, 0, Infinity) && f > 0) || (Array.isArray(f) && f.length === 3 && f.every(Number.isFinite)), 'focus', "'target', una distancia mayor que 0 o un punto [x, y, z]");
  exigir(entre(e.aperture, 0, 10), 'aperture', 'de 0 a 10');
  exigir(entre(e.maxBlur, 0, 0.1), 'maxBlur', 'de 0 a 0.1');
}

/**
 * Un preset pisado por otro: lo de `over` reemplaza a lo de `base`, sección por sección (un
 * `sun` parcial cambia solo lo que dice). `null` saca una sección que se puede sacar (sky,
 * fog, floor, grid). Una clave que el preset no tiene es un error: así un typo no pasa en silencio.
 * @param {Preset} base @param {Record<string, any>} [over] @returns {Preset}
 */
export function mergePreset(base, over = {}) {
  if (!plano(over)) throw new TypeError('el preset va como un objeto: { background, sun: { … }, … }');
  /** @type {Record<string, any>} */
  const out = structuredClone(base);
  for (const [k, v] of Object.entries(over)) {
    if (!(k in base)) throw new Error(`clave de preset desconocida: ${k} (van ${Object.keys(base).join(', ')})`);
    const b = /** @type {Record<string, any>} */ (base)[k];
    if (v === null) {
      if (!['sky', 'fog', 'floor', 'grid', 'godrays'].includes(k)) throw new Error(`${k} no se puede apagar con null`);
      out[k] = null;
    } else if (plano(v)) {
      const desde = plano(b) ? b : /** @type {Record<string, any>} */ (PRESETS.studio)[k] ?? (k === 'godrays' ? GODRAYS_DEFAULTS : null);
      if (k === 'godrays') { out[k] = mergeGodrays(/** @type {any} */ (desde), v); continue; }
      for (const kk of Object.keys(v)) if (!(kk in desde)) throw new Error(`clave desconocida: ${k}.${kk} (van ${Object.keys(desde).join(', ')})`);
      out[k] = { ...structuredClone(desde), ...structuredClone(v) };
    } else {
      out[k] = v;
    }
  }
  validar(out);
  return /** @type {Preset} */ (out);
}

/**
 * El preset que se pidió: un nombre de PRESETS, un objeto completo, o `{ extends: nombre, … }`
 * para pisar algunos valores de uno que existe.
 * @param {string | Record<string, any>} p @returns {Preset}
 */
export function resolvePreset(p) {
  if (typeof p === 'string') {
    const found = PRESETS[p];
    if (!found) throw new Error(`preset desconocido: ${p} (van ${Object.keys(PRESETS).join(', ')})`);
    return structuredClone(found);
  }
  if (!plano(p)) throw new TypeError('el preset va como un nombre o un objeto');
  const { extends: base = 'studio', ...resto } = p;
  return mergePreset(resolvePreset(String(base)), resto);
}

/**
 * Registra un preset con nombre, por ejemplo el de un cliente: definePreset('cliente-a',
 * { extends: 'warm', selection: { color: '#0a7' } }).
 * @param {string} name @param {Record<string, any>} preset
 */
export function definePreset(name, preset) {
  if (typeof name !== 'string' || !name) throw new TypeError('el preset necesita un nombre');
  PRESETS[name] = resolvePreset(preset);
  return PRESETS[name];
}
