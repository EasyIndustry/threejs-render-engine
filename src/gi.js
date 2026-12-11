// Lo puro de la iluminación global horneada (motor.gi): las opciones, la caja que cubre la grilla
// de sondas y cuántas sondas van por eje. Lo que hornea está en probes.js; cómo se engancha con el
// resto del motor, en index.js.
//
// Puro: no importa three ni DOM.

/**
 * La iluminación global horneada en una grilla de sondas (motor.gi):
 * `enabled`: prendida o no (apagarla saca la grilla; `gi(null)` además suelta lo horneado).
 * `bounds`: qué cubre la grilla: 'auto' (lo de la app con un margen, desde el piso), 'content'
 *   (justo la caja de lo de la app) o una caja `{ min: [x, y, z], max: [x, y, z] }`. Fuera de la caja
 *   no hay luz indirecta: queda solo la ambiente rebajada (`ambient`).
 * `resolution`: cuántas sondas por eje, `[nx, ny, nz]`, o la distancia entre sondas en unidades de la
 *   escena (un número), o null: las que salen de `probes`.
 * `probes`: cuántas sondas, más o menos, tiene la grilla fina cuando `resolution` es null.
 * `bounces`: cuántos rebotes de más (0: la luz directa que rebota una vez; 1: también la que rebota
 *   dos veces, …). Cada uno es una pasada más por toda la grilla.
 * `intensity`: cuánto se ve la luz horneada (1 = como sale). No hace falta volver a hornear.
 * `ambient`: cuánto queda de la luz ambiente del preset (hemisférica, y la sonda de motor.ambient)
 *   con la grilla prendida, para no contar dos veces la luz del cielo (la grilla ya la tiene).
 * `environment`: lo mismo para `environmentIntensity` (el entorno que ilumina y se refleja: baja el
 *   difuso y también los reflejos).
 * `preview`: antes de la grilla fina, una gruesa (`PREVIEW_PROBES` sondas) que está en menos de un
 *   segundo.
 * `budget`: cuántas sondas se hornean por cuadro: 'auto' (las que entran sin trabar el visor) o un
 *   entero.
 * `size`: el lado de cada cara del cubo que captura cada sonda, en píxeles (8 a 64).
 * `helper`: dibuja las sondas (esferas con la luz que tiene cada una), para depurar.
 * @typedef {{ enabled: boolean, bounds: 'auto' | 'content' | { min: [number, number, number], max: [number, number, number] },
 *   resolution: [number, number, number] | number | null, probes: number, bounces: number, intensity: number,
 *   ambient: number, environment: number, preview: boolean, budget: 'auto' | number, size: number, helper: boolean }} GiOptions
 */

/** La iluminación global, si no se pide otra cosa. */
export const GI_DEFAULTS = /** @type {Readonly<GiOptions>} */ (Object.freeze({
  enabled: true, bounds: 'auto', resolution: null, probes: 1500, bounces: 1, intensity: 1,
  ambient: 0.1, environment: 0.1, preview: true, budget: 'auto', size: 16, helper: false,
}));

/** Cuántas sondas, más o menos, tiene la grilla de vista previa. */
export const PREVIEW_PROBES = 200;

/** Las opciones que, si cambian, piden volver a hornear. */
export const GI_REBAKE_KEYS = Object.freeze(['enabled', 'bounds', 'resolution', 'probes', 'bounces', 'size']);

/** Las claves que van en gi() pero no son opciones guardadas. */
const LLAMADA = ['rebake', 'onProgress'];

/** @param {unknown} v */
const num = (v) => typeof v === 'number' && Number.isFinite(v);
/** @param {unknown} v @returns {v is [number, number, number]} */
const punto = (v) => Array.isArray(v) && v.length === 3 && v.every(num);

/**
 * Las opciones de la iluminación global: `over` pisa a `base`. Una clave que no existe o un valor
 * fuera de rango es un error claro. `rebake` y `onProgress` van en la llamada pero no se guardan.
 * @param {GiOptions} base @param {Record<string, any>} [over] @returns {GiOptions}
 */
export function mergeGi(base, over = {}) {
  if (!over || typeof over !== 'object' || Array.isArray(over)) throw new TypeError('las opciones de gi van como un objeto: { enabled, bounds, resolution, bounces, intensity, ambient, … }');
  const out = { ...base };
  for (const [k, v] of Object.entries(over)) {
    if (LLAMADA.includes(k)) continue;
    if (!(k in GI_DEFAULTS)) throw new Error(`opción de gi desconocida: ${k} (van ${[...Object.keys(GI_DEFAULTS), ...LLAMADA].join(', ')})`);
    if (v === undefined) continue;
    const mal = (/** @type {string} */ va) => new RangeError(`gi.${k}: va ${va} (vino ${JSON.stringify(v)})`);
    switch (k) {
      case 'enabled': case 'preview': case 'helper': /** @type {Record<string, any>} */ (out)[k] = !!v; break;
      case 'bounds':
        if (v === 'auto' || v === 'content') { out.bounds = v; break; }
        if (!(v && typeof v === 'object' && punto(v.min) && punto(v.max) && v.min.every((/** @type {number} */ x, /** @type {number} */ i) => x < v.max[i]))) throw mal("'auto', 'content' o una caja { min: [x, y, z], max: [x, y, z] } con min < max");
        out.bounds = { min: [v.min[0], v.min[1], v.min[2]], max: [v.max[0], v.max[1], v.max[2]] };
        break;
      case 'resolution':
        if (v === null) { out.resolution = null; break; }
        if (num(v) && v > 0) { out.resolution = v; break; }
        if (!(Array.isArray(v) && v.length === 3 && v.every((x) => Number.isInteger(x) && x >= 1 && x <= 128))) throw mal('null, un espaciado mayor que 0 o [nx, ny, nz] (enteros de 1 a 128)');
        out.resolution = [v[0], v[1], v[2]];
        break;
      case 'probes': if (!(Number.isInteger(v) && v >= 8 && v <= 100000)) throw mal('un entero de 8 a 100000'); out.probes = v; break;
      case 'bounces': if (!(Number.isInteger(v) && v >= 0 && v <= 4)) throw mal('un entero de 0 a 4'); out.bounces = v; break;
      case 'budget': if (!(v === 'auto' || (Number.isInteger(v) && v >= 1 && v <= 4096))) throw mal("'auto' o un entero de 1 en adelante"); out.budget = v; break;
      case 'size': if (!(Number.isInteger(v) && v >= 8 && v <= 64)) throw mal('un entero de 8 a 64'); out.size = v; break;
      case 'ambient': case 'environment': if (!num(v) || v < 0 || v > 1) throw mal('de 0 a 1'); /** @type {Record<string, any>} */ (out)[k] = v; break;
      default: if (!num(v) || v < 0) throw mal('un número de 0 en adelante'); /** @type {Record<string, any>} */ (out)[k] = v;
    }
  }
  return out;
}

/** ¿Cambió algo que pide volver a hornear? @param {GiOptions} a @param {GiOptions} b */
export function giNeedsRebake(a, b) {
  return GI_REBAKE_KEYS.some((k) => JSON.stringify(/** @type {any} */ (a)[k]) !== JSON.stringify(/** @type {any} */ (b)[k]));
}

/**
 * @typedef {{ min: [number, number, number], max: [number, number, number] }} Box
 */

/**
 * La caja que cubre la grilla. `content` es la caja de lo de la app (null si no hay nada); `area`, el
 * radio de la zona de trabajo (si no hay contenido, la grilla cubre la zona: ±area, de 0 a area/2);
 * `floor`: la altura del piso del estudio (null sin piso): con 'auto' la caja baja hasta él.
 * 'auto' suma un margen del 10 % de cada lado (así las sondas del borde quedan afuera de las paredes
 * y lo que está junto a la caja también recibe luz); 'content' es la caja justa.
 * @param {GiOptions['bounds']} bounds @param {{ content: Box | null, area: number, floor?: number | null }} o
 * @returns {Box}
 */
export function giBounds(bounds, { content, area, floor = null }) {
  if (typeof bounds === 'object') return { min: [...bounds.min], max: [...bounds.max] };
  const c = content ?? { min: [-area, 0, -area], max: [area, area / 2, area] };
  /** @type {Box} */
  const b = { min: [...c.min], max: [...c.max] };
  // una caja chata (un plano) igual tiene que tener alto: una fracción de la zona
  for (let i = 0; i < 3; i++) if (!(b.max[i] - b.min[i] > area * 1e-3)) { const m = (b.min[i] + b.max[i]) / 2; b.min[i] = m - area * 0.05; b.max[i] = m + area * 0.05; }
  if (bounds === 'content') return b;
  if (floor !== null && b.min[1] > floor) b.min[1] = floor;
  for (let i = 0; i < 3; i++) {
    const m = (b.max[i] - b.min[i]) * 0.1;
    b.min[i] -= m; b.max[i] += m;
  }
  // abajo, el margen no pasa del piso: las sondas debajo del piso solo ven oscuridad
  if (floor !== null && b.min[1] < floor && c.min[1] >= floor) b.min[1] = floor;
  return b;
}

/**
 * Cuántas sondas por eje para una caja: `resolution` explícita ([nx, ny, nz]), un espaciado (un
 * número) o null (las que salen de repartir `probes` con el mismo espaciado en los tres ejes). Por
 * lo menos 2 por eje (para interpolar), salvo que se pida 1 explícito; y nunca más de `max` en total
 * (el horneado guarda una fila por sonda en una textura: `max` es su alto máximo).
 * @param {Box} box @param {GiOptions['resolution']} resolution @param {{ probes: number, max?: number }} o
 * @returns {[number, number, number]}
 */
export function giResolution(box, resolution, { probes, max = 16384 }) {
  if (Array.isArray(resolution)) {
    if (resolution[0] * resolution[1] * resolution[2] > max) throw new RangeError(`gi.resolution: ${resolution.join('×')} son más de ${max} sondas (lo que entra en esta placa)`);
    return [resolution[0], resolution[1], resolution[2]];
  }
  const tam = [0, 1, 2].map((i) => box.max[i] - box.min[i]);
  const espaciado = typeof resolution === 'number' ? resolution : Math.cbrt((tam[0] * tam[1] * tam[2]) / Math.max(8, probes));
  /** @param {number} s @returns {[number, number, number]} */
  const por = (s) => /** @type {[number, number, number]} */ (tam.map((t) => Math.min(128, Math.max(2, Math.round(t / s)))));
  let r = por(espaciado);
  // si se pasa del total, se agranda el espaciado hasta que entre
  for (let s = espaciado; r[0] * r[1] * r[2] > max; s *= 1.05) r = por(s * 1.05);
  return r;
}

/**
 * Cuántas sondas hornear en el cuadro que viene, con budget 'auto': sube si el cuadro anterior fue
 * rápido y baja si fue lento, para que el visor no baje de ~30 cuadros por segundo mientras hornea.
 * @param {number} anterior las sondas del cuadro anterior @param {number} ms lo que tardó ese cuadro
 * @param {{ target?: number, min?: number, max?: number }} [o]
 */
export function giBudget(anterior, ms, { target = 30, min = 1, max = 256 } = {}) {
  const n = ms > target * 1.2 ? anterior * 0.7 : ms < target * 0.7 ? anterior * 1.25 + 1 : anterior;
  return Math.max(min, Math.min(max, Math.round(n)));
}

/**
 * El estado de la iluminación global (lo que devuelve `motor.gi()` sin argumentos): las opciones
 * tal cual se pidieron (`probes` sigue siendo la cantidad pedida) y lo horneado aparte: `baked`
 * (cuántas sondas tiene la grilla que está puesta), `grid`, `box`, los tiempos y el avance.
 * `st` es el estado del horneador (probes.js), o null si nunca horneó.
 * @param {GiOptions | null} opts
 * @param {{ probes?: number, baking?: boolean, stage?: string | null, resolution?: [number, number, number] | null, previewMs?: number | null, ms?: number | null } | null | undefined} st
 * @param {{ progress?: number, box?: Box | null, look?: string | null, reason?: string | null }} [o]
 */
export function giState(opts, st, { progress = 0, box = null, look = null, reason = null } = {}) {
  return {
    ...(opts ?? { ...GI_DEFAULTS, enabled: false }),
    active: !!opts?.enabled && !!st?.probes,
    baking: !!st?.baking,
    stage: st?.stage ?? null,
    progress: st?.baking ? progress : st?.probes ? 1 : 0,
    baked: st?.probes ?? 0,
    grid: st?.resolution ?? null,
    box: box ? structuredClone(box) : null,
    previewMs: st?.previewMs != null ? Math.round(st.previewMs) : null,
    ms: st?.ms != null ? Math.round(st.ms) : null,
    look,
    reason,
  };
}

/**
 * El trozo de shader de luces que pone el CSM de three/addons (`CSMShader.lights_fragment_begin`)
 * con la grilla de sondas que espera three: el de r187 trae un bloque viejo (`#ifdef
 * USE_LIGHT_PROBES_GRID`, una función de dos argumentos que ya no existe) y, como el CSM reemplaza
 * el trozo de todos los materiales, la grilla no ilumina nada. Acá se cambia ese bloque por el de
 * three (`#if NUM_LIGHT_PROBE_GRIDS > 0 … #endif`, sacado de `core`, el trozo original). Si alguno
 * de los dos no tiene lo que se busca (otra versión de three), devuelve `csm` tal cual.
 * @param {string} csm @param {string} core @returns {string}
 */
export function csmChunkWithProbeGrid(csm, core) {
  const deCore = /#if NUM_LIGHT_PROBE_GRIDS > 0[\s\S]*?#pragma unroll_loop_end[\s\S]*?#pragma unroll_loop_end\s*#endif/.exec(core)?.[0];
  if (!deCore || csm.includes('NUM_LIGHT_PROBE_GRIDS')) return csm;
  const viejo = /#ifdef USE_LIGHT_PROBES_GRID[\s\S]*?#endif/;
  if (!viejo.test(csm)) return csm;
  return csm.replace(viejo, () => deCore);
}
