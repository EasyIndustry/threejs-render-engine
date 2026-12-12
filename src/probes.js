// La iluminación global horneada (motor.gi): una grilla de sondas de luz (LightProbeGridWebGL de
// three/addons, r187) que guarda, en cada punto, la luz que llega de todos lados (armónicos
// esféricos L2). Cada material estándar la interpola por posición y normal: el piso rojo tiñe la
// pared de al lado, un rincón queda más oscuro que el medio de la sala.
//
// Hornear una sonda es dibujar la escena seis veces (un cubo) desde su lugar: miles de sondas no
// entran en un cuadro. Este módulo hornea de a pedazos (N sondas por cuadro) y con dos grillas a la
// vez: la que se ve y la que se está horneando. Mientras hornea queda la luz anterior; cuando
// termina, la nueva pasa adelante (con `priority`: la grilla de prioridad más alta que contiene un
// punto es la que lo ilumina). Primero una gruesa (la vista previa) y después la fina.
//
// Las grillas quedan en la escena aunque no se vean (con prioridad baja): sumar o sacar una grilla
// recompila los materiales que reciben luz, y eso traba más que dejarla.
//
// `LightProbeGridWebGL` se carga recién la primera vez que se pide (import dinámico de three/addons).
import * as THREE from 'three';

/** @typedef {import('./gi.js').Box} Box */
/** @typedef {[number, number, number]} Res */

/** @type {Promise<any> | null} */
let modulo = null;
const cargar = () => (modulo ??= Promise.all([
  import('three/addons/lighting/LightProbeGridWebGL.js'),
  import('three/addons/helpers/LightProbeGridHelperWebGL.js'),
]).then(([a, b]) => ({ ...a, ...b })).catch((e) => {
  modulo = null;
  throw new Error(`no se pudo cargar LightProbeGridWebGL (¿"three/addons/" está en el importmap, con three ≥ 0.187?): ${String(e?.message ?? e)}`);
}));

// ---------- la intensidad: una copia escalada de lo horneado ----------
// El shader de three no tiene una intensidad para la grilla: para mostrarla más fuerte o más débil
// sin volver a hornear, la grilla publica una copia de su textura multiplicada por `k`.
/** @type {THREE.Mesh | null} */ let quad = null;
/** @type {THREE.Scene | null} */ let quadEscena = null;
const quadCamara = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
/** @returns {THREE.ShaderMaterial} */
function materialEscala() {
  if (!quad) {
    quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      uniforms: { src: { value: null }, layer: { value: 0 }, k: { value: 1 } },
      vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: /* glsl */ `
        precision highp sampler3D;
        uniform sampler3D src; uniform int layer; uniform float k;
        void main() { gl_FragColor = texelFetch(src, ivec3(ivec2(gl_FragCoord.xy), layer), 0) * k; }`,
      depthTest: false, depthWrite: false,
    }));
    quad.frustumCulled = false;
    quadEscena = new THREE.Scene();
    quadEscena.add(quad);
  }
  return /** @type {THREE.ShaderMaterial} */ (quad.material);
}

/**
 * @param {{ renderer: THREE.WebGLRenderer, scene: THREE.Scene, parent: THREE.Object3D }} o
 */
export function createProbes({ renderer, scene, parent }) {
  /** @type {any} */ let M = null;
  /**
   * Las grillas: la de vista previa y hasta dos finas (una se ve mientras la otra se hornea).
   * @type {{ preview: any | null, fine: any[] }}
   */
  const grillas = { preview: null, fine: [] };
  /** La grilla que se ve. @type {any | null} */ let vista = null;
  /** La copia escalada de cada grilla (intensidad ≠ 1). @type {Map<any, THREE.WebGL3DRenderTarget>} */
  const escaladas = new Map();
  let intensidad = 1, visible = true;
  /** @type {any | null} */ let ayuda = null;
  let conAyuda = false;

  /**
   * El horneado en curso: las grillas que faltan (en orden), en qué pasada y en qué sonda va.
   * @type {{ cola: { grid: any, kind: 'preview' | 'fine' }[], pass: number, i: number, bounces: number,
   *   size: number, near: number, far: number, t0: number, previewMs: number | null } | null}
   */
  let trabajo = null;
  let ultimo = { previewMs: /** @type {number | null} */ (null), ms: /** @type {number | null} */ (null) };

  const total = (/** @type {any} */ g) => g.resolution.x * g.resolution.y * g.resolution.z;
  const todas = () => [grillas.preview, ...grillas.fine].filter(Boolean);

  /** La prioridad de cada grilla: la que se ve, adelante; las demás, atrás. */
  function ordenar() {
    for (const g of todas()) g.priority = g === vista ? 1 : -1;
  }

  /** ¿Esta grilla cubre esa caja con esa resolución? @param {any} g @param {Box} b @param {Res} r */
  function igual(g, b, r) {
    if (!g || g.resolution.x !== r[0] || g.resolution.y !== r[1] || g.resolution.z !== r[2]) return false;
    const bb = g.boundingBox;
    const e = 1e-6 * Math.max(1, g.width, g.height, g.depth);
    return [0, 1, 2].every((i) => Math.abs(bb.min.getComponent(i) - b.min[i]) < e && Math.abs(bb.max.getComponent(i) - b.max[i]) < e);
  }

  /** @param {Box} b @param {Res} r */
  function nueva(b, r) {
    const g = new M.LightProbeGridWebGL(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2], r[0], r[1], r[2]);
    g.position.set((b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2);
    g.updateBoundingBox();
    g.name = 'gi';
    g.priority = -1;
    g.visible = visible;
    parent.add(g);
    return g;
  }

  /** @param {any} g */
  function soltar(g) {
    if (!g) return;
    g.removeFromParent();
    escaladas.get(g)?.dispose();
    escaladas.delete(g);
    g.dispose();
    if (vista === g) vista = null;
  }

  /** Publica la textura de la grilla con la intensidad pedida. @param {any} g */
  function publicar(g) {
    const rt = g._renderTarget;
    if (!rt) return;
    if (intensidad === 1) { g.texture = rt.texture; return; }
    let dst = escaladas.get(g);
    if (!dst || dst.width !== rt.width || dst.height !== rt.height || dst.depth !== rt.depth) {
      dst?.dispose();
      dst = new THREE.WebGL3DRenderTarget(rt.width, rt.height, rt.depth, {
        format: THREE.RGBAFormat, type: THREE.FloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false, depthBuffer: false,
      });
      escaladas.set(g, dst);
    }
    const mat = materialEscala();
    mat.uniforms.src.value = rt.texture;
    mat.uniforms.k.value = intensidad;
    const antes = renderer.getRenderTarget(), cara = renderer.getActiveCubeFace(), mip = renderer.getActiveMipmapLevel();
    const autoClear = renderer.autoClear;
    renderer.autoClear = false;
    try {
      for (let z = 0; z < rt.depth; z++) {
        mat.uniforms.layer.value = z;
        renderer.setRenderTarget(dst, z);
        renderer.render(/** @type {THREE.Scene} */ (quadEscena), quadCamara);
      }
    } finally {
      renderer.setRenderTarget(antes, cara, mip);
      renderer.autoClear = autoClear;
    }
    g.texture = dst.texture;
  }

  function actualizarAyuda() {
    if (!conAyuda || !vista) { if (ayuda) ayuda.visible = false; return; }
    const tam = Math.min(vista.width / vista.resolution.x, vista.height / vista.resolution.y, vista.depth / vista.resolution.z);
    if (!ayuda || Math.abs(ayuda.userData.tam - tam) > tam * 0.01) {
      if (ayuda) { ayuda.removeFromParent(); ayuda.dispose(); }
      ayuda = new M.LightProbeGridHelperWebGL(vista, tam * 0.15);
      ayuda.userData = { tam, noEdge: true, noAO: true, noRender: true, noGI: true };
      ayuda.name = 'gi-helper';
      parent.add(ayuda);
    } else { ayuda.probes = vista; ayuda.update(); }
    ayuda.visible = visible;
  }

  /** La grilla `g` terminó: pasa adelante. @param {any} g */
  function mostrar(g) {
    vista = g;
    ordenar();
    publicar(g);
    actualizarAyuda();
  }

  return {
    /** Carga LightProbeGridWebGL (una vez). Lanza un error claro si la placa no puede. */
    async load() {
      if (!renderer.capabilities.isWebGL2 || !renderer.extensions.has('EXT_color_buffer_float')) throw new Error('gi: hace falta WebGL2 con EXT_color_buffer_float (texturas float de destino)');
      M = await cargar();
    },
    /** Las sondas por textura que entran en esta placa (el horneado guarda una fila por sonda). */
    get maxProbes() { return Math.min(renderer.capabilities.maxTextureSize, 16384); },

    /**
     * Empieza a hornear (corta el horneado anterior, si había). La luz que se ve sigue hasta que
     * termina la grilla nueva.
     * @param {{ bounds: Box, preview: Res | null, fine: Res, bounces: number, size: number, near: number, far: number }} o
     */
    start(o) {
      /** @type {{ grid: any, kind: 'preview' | 'fine' }[]} */
      const cola = [];
      if (o.preview) {
        if (!igual(grillas.preview, o.bounds, o.preview)) { soltar(grillas.preview); grillas.preview = nueva(o.bounds, o.preview); }
        cola.push({ grid: grillas.preview, kind: 'preview' });
      }
      // la fina va en una grilla que no se esté viendo: la que se ve queda hasta el final
      let f = grillas.fine.find((g) => g !== vista && igual(g, o.bounds, o.fine));
      if (!f) {
        const libre = grillas.fine.findIndex((g) => g !== vista);
        if (libre >= 0) { soltar(grillas.fine[libre]); grillas.fine.splice(libre, 1); }
        // la que se ve, si no sirve más (otra caja u otra resolución) y no hay vista previa, igual
        // queda: es la luz anterior. Se suelta cuando la nueva termina.
        f = nueva(o.bounds, o.fine);
        grillas.fine.push(f);
      }
      cola.push({ grid: f, kind: 'fine' });
      trabajo = { cola, pass: 0, i: 0, bounces: o.bounces, size: o.size, near: o.near, far: o.far, t0: performance.now(), previewMs: null };
      ordenar();
    },

    /** Corta el horneado en curso (lo que se ve queda). */
    cancel() { trabajo = null; },

    /**
     * Hornea hasta `n` sondas de lo que falta. `alrededor(fn)` prepara la escena para la captura
     * (esconde lo que no va, pone las luces como hacen falta) y corre `fn`.
     * @param {number} n @param {(fn: () => void) => void} alrededor
     * @returns {null | { stage: 'preview' | 'fine', progress: number, finished: 'preview' | 'fine' | null, baked: number }}
     */
    step(n, alrededor) {
      if (!trabajo) return null;
      const t = trabajo;
      const { grid, kind } = t.cola[0];
      const N = total(grid);
      const count = Math.max(1, Math.min(n, N - t.i));
      grid.priority = 10;
      try {
        alrededor(() => grid.bake(renderer, scene, { cubemapSize: t.size, near: t.near, far: t.far, start: t.i, count, pass: t.pass }));
      } finally { grid.priority = grid === vista ? 1 : -1; }
      t.i += count;
      /** @type {'preview' | 'fine' | null} */ let terminada = null;
      if (t.i >= N) {
        t.i = 0;
        t.pass++;
        if (t.pass > t.bounces) {
          terminada = kind;
          t.cola.shift();
          t.pass = 0;
          const anterior = vista;
          mostrar(grid);
          if (kind === 'preview') t.previewMs = performance.now() - t.t0;
          // una fina vieja que ya no se ve y no sirve para la próxima (otra caja): afuera
          if (kind === 'fine' && anterior && anterior !== grillas.preview && anterior !== grid) {
            const k = grillas.fine.indexOf(anterior);
            if (k >= 0 && !igual(anterior, { min: grid.boundingBox.min.toArray(), max: grid.boundingBox.max.toArray() }, [grid.resolution.x, grid.resolution.y, grid.resolution.z])) { soltar(anterior); grillas.fine.splice(k, 1); }
          }
        }
      }
      // el avance: por sondas horneadas, contando las pasadas de rebote
      const hechas = t.cola.length ? t.pass * total(t.cola[0].grid) + t.i : 0;
      const porGrilla = t.cola.length ? total(t.cola[0].grid) * (t.bounces + 1) : 1;
      const stage = t.cola[0]?.kind ?? 'fine';
      const progress = t.cola.length ? Math.min(0.999, hechas / porGrilla) : 1;
      if (!t.cola.length) {
        ultimo = { previewMs: t.previewMs, ms: performance.now() - t.t0 };
        trabajo = null;
      }
      return { stage, progress, finished: terminada, baked: count };
    },

    /** El estado del horneado. */
    get state() {
      const t = trabajo;
      return {
        baking: !!t,
        stage: t ? t.cola[0].kind : null,
        probes: vista ? total(vista) : 0,
        resolution: vista ? /** @type {Res} */ ([vista.resolution.x, vista.resolution.y, vista.resolution.z]) : null,
        previewMs: t ? t.previewMs : ultimo.previewMs,
        ms: ultimo.ms,
      };
    },

    /** Las grillas y la ayuda (para esconderlas donde no van). */
    get objects() { return [...todas(), ...(ayuda ? [ayuda] : [])]; },
    /** La ayuda de depuración (para esconderla mientras se hornea). */
    get helper() { return ayuda; },

    /** Cuánto se ve la luz horneada. @param {number} k */
    setIntensity(k) {
      if (k === intensidad) return;
      intensidad = k;
      if (vista) publicar(vista);
    },
    /** @param {boolean} v */
    setVisible(v) {
      visible = v;
      for (const g of todas()) g.visible = v;
      if (ayuda) ayuda.visible = v && conAyuda;
    },
    /** @param {boolean} v */
    setHelper(v) { conAyuda = v; actualizarAyuda(); },

    /** Suelta todo lo horneado. */
    dispose() {
      trabajo = null;
      for (const g of todas()) soltar(g);
      grillas.preview = null; grillas.fine = [];
      if (ayuda) { ayuda.removeFromParent(); ayuda.dispose(); ayuda = null; }
      vista = null;
    },
  };
}
