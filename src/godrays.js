// Luz volumétrica (god rays): las opciones, sus valores por defecto y cuándo se dibuja. El pase
// que la dibuja (three) está en godrays-pass.js.
//
// Se reparte como el resto del motor:
//   - el LOOK va en el preset (`preset.godrays`; null = sin rayos, como en los presets de fábrica):
//     density, maxDensity, distanceAttenuation, color, edgeStrength, edgeRadius, blur;
//   - lo que cuesta GPU va en la CALIDAD: godrays (si se permiten), godraysSteps (pasos del
//     raymarch) y godraysResolution (escala del búfer de los rayos), ver quality.js.
//
// `density` va por `area`: un rayo que cruza toda la zona de trabajo junta `density` de niebla,
// así el mismo preset sirve en cm, en mm o en m.
//
// Puro: no importa three ni DOM.

/**
 * @typedef {{ variance?: number, kernelSize?: number }} GodraysBlur
 * @typedef {{
 *   density: number, maxDensity: number, distanceAttenuation: number,
 *   color: string | number | null,
 *   edgeStrength: number, edgeRadius: number,
 *   blur: boolean | GodraysBlur,
 * }} GodraysLook
 */

/** El look por defecto: el que toma `preset.godrays` cuando se lo prende sin decir más. */
export const GODRAYS_DEFAULTS = Object.freeze(/** @type {GodraysLook} */ ({
  density: 2,
  maxDensity: 0.5,
  distanceAttenuation: 2,
  color: null,
  edgeStrength: 2,
  edgeRadius: 2,
  blur: true,
}));

/** El blur bilateral por defecto (el de three-good-godrays: variance 0.1, kernel SMALL). */
export const GODRAYS_BLUR_DEFAULTS = Object.freeze({ variance: 0.1, kernelSize: 1 });

/** Las opciones de godrays() que son de la calidad, con su clave en quality(). */
export const GODRAYS_QUALITY_KEYS = Object.freeze({ enabled: 'godrays', raymarchSteps: 'godraysSteps', resolution: 'godraysResolution' });

const LOOK = Object.keys(GODRAYS_DEFAULTS);

const numero = (/** @type {unknown} */ v) => typeof v === 'number' && Number.isFinite(v);

/** @param {string} k @param {unknown} v */
function validarLook(k, v) {
  /** @type {Record<string, [() => boolean, string]>} */
  const reglas = {
    density: [() => numero(v) && /** @type {number} */ (v) >= 0, 'un número de 0 en adelante'],
    maxDensity: [() => numero(v) && /** @type {number} */ (v) >= 0 && /** @type {number} */ (v) <= 1, 'un número de 0 a 1'],
    distanceAttenuation: [() => numero(v) && /** @type {number} */ (v) >= 0, 'un número de 0 en adelante'],
    color: [() => v === null || (typeof v === 'string' && v.length > 0) || (Number.isInteger(v) && /** @type {number} */ (v) >= 0), "null (el color de la luz), un color CSS ('#ffb070') o un número (0xffb070)"],
    edgeStrength: [() => numero(v) && /** @type {number} */ (v) > 0, 'un número mayor que 0'],
    edgeRadius: [() => v === 1 || v === 2, '1 (4 muestras) o 2 (16 muestras)'],
    blur: [() => typeof v === 'boolean' || validoBlur(v), 'true, false o { variance, kernelSize }'],
  };
  const r = reglas[k];
  if (!r) throw new Error(`opción de godrays desconocida: ${k} (van ${[...LOOK, ...Object.keys(GODRAYS_QUALITY_KEYS), 'light'].join(', ')})`);
  if (!r[0]()) throw new TypeError(`godrays.${k}: va ${r[1]} (vino ${JSON.stringify(v)})`);
}

/** @param {unknown} v */
function validoBlur(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
  const b = /** @type {Record<string, unknown>} */ (v);
  for (const k of Object.keys(b)) {
    if (k === 'variance') { if (!numero(b.variance) || /** @type {number} */ (b.variance) <= 0) return false; }
    else if (k === 'kernelSize') { if (!Number.isInteger(b.kernelSize) || /** @type {number} */ (b.kernelSize) < 0 || /** @type {number} */ (b.kernelSize) > 5) return false; }
    else return false;
  }
  return true;
}

/**
 * El look pisado por algunas opciones (validadas: una clave que no existe es un error).
 * `undefined` deja lo que había. No toca `base`.
 * @param {GodraysLook} base @param {Record<string, unknown>} [over] @returns {GodraysLook}
 */
export function mergeGodrays(base, over = {}) {
  if (!over || typeof over !== 'object' || Array.isArray(over)) throw new TypeError('godrays va como un objeto: { density, maxDensity, color, … }');
  /** @type {Record<string, unknown>} */
  const out = { ...base };
  if (base.blur && typeof base.blur === 'object') out.blur = { ...base.blur };
  for (const [k, v] of Object.entries(over)) {
    if (v === undefined) continue;
    validarLook(k, v);
    out[k] = v && typeof v === 'object' ? { .../** @type {object} */ (v) } : v;
  }
  return /** @type {GodraysLook} */ (out);
}

/**
 * El blur que va al pase: null sin blur, o { variance, kernelSize } completo.
 * @param {GodraysLook['blur']} b @returns {Required<GodraysBlur> | null}
 */
export function blurParams(b) {
  if (!b) return null;
  return { ...GODRAYS_BLUR_DEFAULTS, ...(b === true ? {} : b) };
}

/**
 * Separa lo que se le pasa a godrays(): lo del look (al preset), lo de la calidad y la luz.
 * @param {Record<string, unknown>} opts
 * @returns {{ enabled: boolean | undefined, look: Record<string, unknown>, quality: Record<string, unknown>, light: unknown, hasLight: boolean }}
 */
export function splitGodrays(opts) {
  if (!opts || typeof opts !== 'object' || Array.isArray(opts)) throw new TypeError('godrays va como un objeto: { enabled, density, color, raymarchSteps, … }');
  const { enabled, raymarchSteps, resolution, light, ...look } = opts;
  if (enabled !== undefined && typeof enabled !== 'boolean') throw new TypeError(`godrays.enabled: va true o false (vino ${JSON.stringify(enabled)})`);
  for (const [k, v] of Object.entries(look)) if (v !== undefined) validarLook(k, v);
  /** @type {Record<string, unknown>} */
  const quality = {};
  if (raymarchSteps !== undefined) quality.godraysSteps = raymarchSteps;
  if (resolution !== undefined) quality.godraysResolution = resolution;
  return { enabled, look, quality, light, hasLight: 'light' in opts };
}

/**
 * ¿Se dibujan los rayos? Y si no, por qué. Hacen falta las cuatro cosas: el look prendido en el
 * preset, la calidad que lo permita, el modo 'render' (en clay, normals, … no) y una luz que
 * proyecte sombra (los rayos salen de su shadow map).
 * @param {{ look: GodraysLook | null, quality: boolean, mode: string, shadows: boolean }} s
 * @returns {{ enabled: boolean, active: boolean, reason: null | 'preset' | 'quality' | 'mode' | 'shadows' }}
 */
export function godraysStatus({ look, quality, mode, shadows }) {
  const enabled = !!look && quality;
  /** @type {null | 'preset' | 'quality' | 'mode' | 'shadows'} */
  const reason = !look ? 'preset' : !quality ? 'quality' : mode !== 'render' ? 'mode' : !shadows ? 'shadows' : null;
  return { enabled, active: reason === null, reason };
}
