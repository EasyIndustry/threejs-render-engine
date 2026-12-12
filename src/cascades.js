// La sombra del sol en cascadas (CSM de three/addons): en vez de un solo mapa de sombras que
// cubre toda la zona de trabajo (borroso cerca de la cámara en una escena grande), varios mapas
// a lo largo de lo que ve la cámara, el primero chico y nítido y los otros cada vez más grandes.
// Reemplaza a la sombra única cuando la calidad lo pide (quality({ cascades: 2 | 3 | 4 })).
//
// El CSM de three necesita dos cosas que este módulo resuelve para la app:
//   - cada material que recibe luz tiene que estar parcheado (csm.setupMaterial): si no, suma la
//     luz de todas las cascadas y queda varias veces más iluminado. Acá se recorre la escena en
//     cada cuadro y se parchea lo nuevo una sola vez; un material con su propio onBeforeCompile
//     lo sigue teniendo (se encadena) y su clave de programa no se mezcla con la de otros.
//   - las cascadas siguen a la cámara que dibuja (perspectiva u ortográfica) y al sol del preset
//     (dirección, color, intensidad), así un motor.tweak({ sun }) por cuadro se ve enseguida.
// Al apagarlas, los materiales vuelven a como estaban.
//
// Además, el CSM reemplaza el trozo de shader de las luces de TODOS los materiales
// (ShaderChunk.lights_fragment_begin), y el de three r187 viene sin la grilla de sondas de luz: con
// cascadas, la iluminación global (motor.gi) no iluminaría nada. Acá se le pone el bloque de la
// grilla que trae three (gi.js: csmChunkWithProbeGrid) y al soltar las cascadas el trozo vuelve a
// ser el de three.
import * as THREE from 'three';
import { CSM } from 'three/addons/csm/CSM.js';
import { cascadeBreaks } from './realism.js';
import { csmChunkWithProbeGrid } from './gi.js';

/** Los trozos de shader de three antes de cualquier CSM, y cuántas cascadas hay vivas (de todos los motores). */
const TROZOS = { lights_fragment_begin: THREE.ShaderChunk.lights_fragment_begin, lights_pars_begin: THREE.ShaderChunk.lights_pars_begin };
let vivas = 0;

/** ¿Un material que recibe la luz del sol (y por lo tanto la parte el CSM)? @param {any} m */
const recibeLuz = (m) => !!m && (m.isMeshStandardMaterial || m.isMeshPhongMaterial || m.isMeshLambertMaterial || m.isMeshToonMaterial || (m.isShaderMaterial && m.lights));

/**
 * @param {{ parent: THREE.Object3D, area: number, cascades: number, mapSize: number, camera: THREE.Camera, radius?: number }} o
 *   `radius`: el radio del filtro PCF de cada cascada, en texeles (el mismo que el sol de siempre).
 */
export function createCascades({ parent, area, cascades, mapSize, camera, radius = 1 }) {
  /** Desde dónde hay algo que sombrear y hasta dónde, para la cámara de ahora (ver update). */
  let desde = 1;
  const csm = new CSM({
    camera, parent, cascades, shadowMapSize: mapSize, mode: 'custom', maxFar: area * 3,
    lightMargin: area * 2, lightNear: area * 0.001, lightFar: area * 10, shadowBias: -0.0002,
    /** @param {number} n @param {number} near @param {number} far @param {number[]} out */
    customSplitsCallback: (n, near, far, out) => { out.push(...cascadeBreaks(n, near, far, desde)); },
  });
  // las cascadas se funden en el borde, sin un escalón de nitidez a la vista
  csm.fade = true;
  vivas++;
  THREE.ShaderChunk.lights_fragment_begin = csmChunkWithProbeGrid(THREE.ShaderChunk.lights_fragment_begin, TROZOS.lights_fragment_begin);

  /** Lo que había en cada material antes de parchearlo, para dejarlo como estaba. */
  /** @type {Map<THREE.Material, { obc: any, key: any, alSoltar: () => void, cadena: any, vivo: { v: boolean } }>} */
  const parchados = new Map();

  /** @param {THREE.Material} mat */
  function parchear(mat) {
    if (parchados.has(mat) || !recibeLuz(mat)) return;
    const m = /** @type {any} */ (mat);
    const obc = Object.hasOwn(m, 'onBeforeCompile') ? m.onBeforeCompile : undefined;
    const key = Object.hasOwn(m, 'customProgramCacheKey') ? m.customProgramCacheKey : undefined;
    const propio = m.onBeforeCompile;
    // la clave por defecto es el texto del onBeforeCompile: con el encadenado todos tendrían el
    // mismo texto y dos materiales con onBeforeCompile distintos compartirían el programa
    const claveFija = key ? null : String(propio);
    csm.setupMaterial(mat);
    const delCsm = m.onBeforeCompile;
    // `vivo` en falso deja el parche inerte: si otro (p. ej. una GI) encadenó el suyo arriba
    // después, al soltar las cascadas no se le pisa; este queda en la cadena sin hacer nada
    const vivo = { v: true };
    const cadena = function (/** @type {any} */ shader, /** @type {any} */ r) { propio.call(this, shader, r); if (vivo.v) delCsm.call(this, shader, r); };
    m.onBeforeCompile = cadena;
    m.customProgramCacheKey = function () { const base = claveFija ?? key.call(this); return vivo.v ? `${base}|csm` : base; };
    mat.needsUpdate = true;
    const alSoltar = () => despegar(mat);
    mat.addEventListener('dispose', alSoltar);
    parchados.set(mat, { obc, key, alSoltar, cadena, vivo });
  }

  /** @param {THREE.Material} mat */
  function despegar(mat) {
    const p = parchados.get(mat);
    if (!p) return;
    const m = /** @type {any} */ (mat);
    delete m.defines.USE_CSM; delete m.defines.CSM_CASCADES; delete m.defines.CSM_FADE;
    p.vivo.v = false;
    if (m.onBeforeCompile === p.cadena) {
      if (p.obc) m.onBeforeCompile = p.obc; else delete m.onBeforeCompile;
      if (p.key) m.customProgramCacheKey = p.key; else delete m.customProgramCacheKey;
    }
    mat.removeEventListener('dispose', p.alSoltar);
    csm.shaders.delete(mat);
    parchados.delete(mat);
    mat.needsUpdate = true;
  }

  const _dir = new THREE.Vector3();
  return {
    csm,
    /** Las luces de las cascadas (para esconderlas en el render final). */
    get lights() { return csm.lights; },
    /**
     * Parchea los materiales nuevos de la escena y de `extra` (los materiales de los modos de vista).
     * @param {THREE.Object3D} scene @param {THREE.Material[]} [extra]
     */
    patch(scene, extra = []) {
      scene.traverse((o) => {
        const mat = /** @type {THREE.Mesh} */ (o).material;
        if (!mat) return;
        if (Array.isArray(mat)) for (const x of mat) parchear(x); else parchear(mat);
      });
      for (const x of extra) parchear(x);
    },
    /**
     * Sigue a la cámara y al sol, antes de dibujar el cuadro.
     * @param {THREE.PerspectiveCamera | THREE.OrthographicCamera} cam
     * @param {{ direction: THREE.Vector3, color: THREE.Color, intensity: number, castShadow: boolean, start: number, far: number }} sol
     *   direction: hacia dónde está el sol (unitaria); start / far: el tramo de la vista a sombrear.
     */
    update(cam, sol) {
      csm.camera = cam;
      desde = sol.start;
      csm.maxFar = sol.far;
      csm.lightDirection.copy(_dir.copy(sol.direction).negate());
      csm.updateFrustums();
      for (const l of csm.lights) {
        l.color.copy(sol.color);
        l.intensity = sol.intensity;
        l.castShadow = sol.castShadow;
        l.shadow.radius = radius;
        const sc = l.shadow.camera;
        // una cascada nítida necesita un corrimiento chico: del tamaño de su texel
        const texel = (sc.right - sc.left) / l.shadow.mapSize.x;
        l.shadow.normalBias = texel * 1.5;
        sc.near = area * 0.001;
        sc.far = area * 4 + (sc.right - sc.left) * 2;
        sc.updateProjectionMatrix();
      }
      csm.update();
    },
    /**
     * Para hornear la iluminación global (motor.gi): las sondas miran la escena con cámaras propias
     * (cubos), y las cascadas están acomodadas a la cámara del visor. Mientras dura, la última
     * cascada cubre toda la caja `box` y todos los materiales usan solo esa (los cortes de las demás
     * quedan fuera de alcance). Devuelve cómo dejarlas como estaban.
     * @param {THREE.Box3} box
     */
    forBake(box) {
      const luces = csm.lights, n = luces.length, l = luces[n - 1], sc = l.shadow.camera;
      const antes = {
        pos: l.position.clone(), target: l.target.position.clone(), normalBias: l.shadow.normalBias,
        cam: { left: sc.left, right: sc.right, top: sc.top, bottom: sc.bottom, near: sc.near, far: sc.far },
        /** @type {[any, number[]][]} */ cortes: [],
      };
      const esfera = box.getBoundingSphere(new THREE.Sphere());
      const r = Math.max(esfera.radius, area * 0.01);
      l.target.position.copy(esfera.center);
      l.position.copy(esfera.center).addScaledVector(csm.lightDirection, -r * 2);
      Object.assign(sc, { left: -r, right: r, top: r, bottom: -r, near: r * 0.5, far: r * 3.5 });
      sc.updateProjectionMatrix();
      l.shadow.normalBias = ((2 * r) / l.shadow.mapSize.x) * 1.5;
      l.updateMatrixWorld(); l.target.updateMatrixWorld();
      for (const shader of csm.shaders.values()) {
        if (!shader) continue;
        const v = /** @type {THREE.Vector2[]} */ (shader.uniforms.CSM_cascades.value);
        antes.cortes.push([v, v.flatMap((c) => [c.x, c.y])]);
        // fuera de alcance (profundidad negativa) todas menos la última, que va de 0 a "infinito"
        v.forEach((c, i) => (i < n - 1 ? c.set(-2, -2) : c.set(0, 1e9)));
      }
      return () => {
        l.position.copy(antes.pos); l.target.position.copy(antes.target);
        Object.assign(sc, antes.cam); sc.updateProjectionMatrix();
        l.shadow.normalBias = antes.normalBias;
        l.updateMatrixWorld(); l.target.updateMatrixWorld();
        for (const [v, c] of antes.cortes) v.forEach((x, i) => x.set(c[i * 2], c[i * 2 + 1]));
      };
    },
    /** Cambia el tamaño de los mapas (la calidad). @param {number} n */
    setMapSize(n) {
      csm.shadowMapSize = n;
      for (const l of csm.lights) {
        if (l.shadow.mapSize.x === n) continue;
        l.shadow.mapSize.set(n, n);
        l.shadow.map?.dispose(); l.shadow.map = null;
      }
    },
    /** Saca las luces y deja los materiales como estaban. */
    dispose() {
      for (const mat of [...parchados.keys()]) despegar(mat);
      csm.remove();
      for (const l of csm.lights) l.dispose();
      // el CSM dejó su trozo de shader puesto: si no quedan otras cascadas, vuelve el de three
      if (--vivas === 0) Object.assign(THREE.ShaderChunk, TROZOS);
    },
  };
}
