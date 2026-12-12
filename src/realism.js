// Lo puro del realismo: las opciones de la luz ambiente capturada (motor.ambient), los cortes de
// las cascadas de sombra (CSM) y el formato de un LUT. Lo que dibuja está en index.js,
// cascades.js y lens.js.
//
// Puro: no importa three ni DOM.

/**
 * La luz ambiente capturada de la escena (motor.ambient):
 * `source`: 'sky' captura solo el fondo (scene.background) y lo marcado como cielo
 *   (`userData.sky`, o el `Sky` de three); 'scene' captura todo lo que se ve, sin la grilla.
 * `position`: desde dónde se captura, [x, y, z] (null: el centro de la zona de trabajo).
 * `intensity`: cuánto ilumina la luz capturada (1 = como se ve).
 * `hemisphere`: cuánto queda de la luz hemisférica del preset (0: la reemplaza del todo; 1: se suman).
 * `environment`: además, la captura es el entorno que se refleja en los materiales (scene.environment;
 *   un HDRI puesto con motor.hdri manda sobre ella).
 * `environmentIntensity`: cuánto ilumina y se refleja ese entorno.
 * `every`: cada cuántos segundos se vuelve a capturar (0: solo cuando se llama a ambient()).
 * `size`: el lado de cada cara del cubo, en píxeles (16 a 512; 32 alcanza para la luz difusa,
 *   más hace falta solo para reflejos nítidos con `environment`).
 * @typedef {{ source: 'sky' | 'scene', position: [number, number, number] | null, intensity: number,
 *   hemisphere: number, environment: boolean, environmentIntensity: number, every: number, size: number }} AmbientOptions
 */

/** La luz ambiente capturada, si no se pide otra cosa. */
export const AMBIENT_DEFAULTS = /** @type {Readonly<AmbientOptions>} */ (Object.freeze({
  source: 'sky', position: null, intensity: 1, hemisphere: 0, environment: false, environmentIntensity: 1, every: 0, size: 32,
}));

/**
 * Las opciones de la luz ambiente: `over` pisa a `base`. Una clave que no existe o un valor fuera
 * de rango es un error.
 * @param {AmbientOptions} base @param {Record<string, any>} [over] @returns {AmbientOptions}
 */
export function mergeAmbient(base, over = {}) {
  if (!over || typeof over !== 'object' || Array.isArray(over)) throw new TypeError('las opciones de ambient van como un objeto: { source, position, intensity, hemisphere, environment, every, size }');
  const out = { ...base };
  /** @param {unknown} v */
  const num = (v) => typeof v === 'number' && Number.isFinite(v);
  for (const [k, v] of Object.entries(over)) {
    if (!(k in AMBIENT_DEFAULTS)) throw new Error(`opción de ambient desconocida: ${k} (van ${Object.keys(AMBIENT_DEFAULTS).join(', ')})`);
    if (v === undefined) continue;
    const mal = (/** @type {string} */ va) => new RangeError(`ambient.${k}: va ${va} (vino ${JSON.stringify(v)})`);
    switch (k) {
      case 'source': if (v !== 'sky' && v !== 'scene') throw mal("'sky' o 'scene'"); out.source = v; break;
      case 'position':
        if (v !== null && !(Array.isArray(v) && v.length === 3 && v.every(num))) throw mal('null o un punto [x, y, z]');
        out.position = v === null ? null : [v[0], v[1], v[2]]; break;
      case 'environment': out.environment = !!v; break;
      case 'hemisphere': if (!num(v) || v < 0 || v > 1) throw mal('de 0 a 1'); out.hemisphere = v; break;
      case 'size': if (!Number.isInteger(v) || v < 16 || v > 512) throw mal('un entero de 16 a 512'); out.size = v; break;
      default: if (!num(v) || v < 0) throw mal('un número de 0 en adelante'); /** @type {Record<string, any>} */ (out)[k] = v;
    }
  }
  return out;
}

/**
 * Dónde termina cada cascada de sombra, en fracción de `far` (lo que pide el CSM de three: el
 * último es 1). Reparte de `start` a `far` mezclando cortes uniformes y logarítmicos (`lambda`:
 * 0 uniforme, 1 logarítmico; 0.5 es el "práctico" de siempre): la primera cascada, la de cerca, es
 * la más chica. `start` es desde dónde hay algo que sombrear: `near` en perspectiva; en ortográfica,
 * donde empieza la escena (la cámara está muy atrás y hasta ahí no hay nada).
 * @param {number} n @param {number} near @param {number} far @param {number} [start] @param {number} [lambda]
 * @returns {number[]}
 */
export function cascadeBreaks(n, near, far, start = near, lambda = 0.5) {
  if (!(Number.isInteger(n) && n >= 1)) throw new RangeError(`cascadas: va un entero de 1 en adelante (vino ${n})`);
  if (!(near > 0 && far > near)) throw new RangeError(`near y far: 0 < near < far (vino ${near}, ${far})`);
  const s = Math.min(Math.max(start, near), far * 0.999);
  /** @type {number[]} */
  const out = [];
  for (let i = 1; i < n; i++) {
    const uniforme = s + ((far - s) * i) / n;
    const log = s * (far / s) ** (i / n);
    out.push((uniforme + (log - uniforme) * lambda) / far);
  }
  out.push(1);
  return out;
}

/** Los formatos de LUT que sabe cargar el motor. */
export const LUT_TYPES = Object.freeze(['cube', '3dl']);

/**
 * El formato de un LUT por su extensión (sin mirar `?query` ni `#hash`): 'cube' (Adobe/Resolve) o
 * '3dl' (Autodesk). Otro es un error claro.
 * @param {string} url @returns {'cube' | '3dl'}
 */
export function lutKind(url) {
  const ext = /\.([a-z0-9]+)$/i.exec(String(url).split(/[?#]/)[0])?.[1]?.toLowerCase();
  if (ext === 'cube' || ext === '3dl') return ext;
  throw new Error(`LUT desconocido: ${url} (van .cube o .3dl)`);
}
