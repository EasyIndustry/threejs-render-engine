// Luz volumétrica (god rays) para el EffectComposer de three (addons): un raymarch por píxel
// contra el shadow map de la luz, a baja resolución, un blur bilateral y un compuesto que sube
// los rayos a la resolución del visor respetando los bordes de profundidad (joint bilateral
// upsampling). Las opciones y cuándo se dibuja están en godrays.js (puro).
//
// Versión alterada de three-good-godrays 0.12.2 (https://github.com/Ameobea/three-good-godrays),
// © 2022 Casey Primozic, adaptado del original de n8python (https://github.com/N8python/goodGodRays),
// bajo la licencia zlib:
//
//   This software is provided 'as-is', without any express or implied warranty. In no event will
//   the authors be held liable for any damages arising from the use of this software.
//
//   Permission is granted to anyone to use this software for any purpose, including commercial
//   applications, and to alter it and redistribute it freely, subject to the following
//   restrictions:
//
//   1. The origin of this software must not be misrepresented; you must not claim that you wrote
//      the original software. If you use this software in a product, an acknowledgment in the
//      product documentation would be appreciated but is not required.
//   2. Altered source versions must be plainly marked as such, and must not be misrepresented as
//      being the original software.
//   3. This notice may not be removed or altered from any source distribution.
//
// ESTA ES UNA VERSIÓN ALTERADA. Cambios respecto del original:
//   - Sin `postprocessing` (pmndrs): un Pass del EffectComposer de three/addons. La profundidad de
//     la escena sale de una DepthTexture en los búferes del composer (se agrega la primera vez
//     que los rayos se prenden; con MSAA, three la resuelve sola).
//   - El rayo se arma con la inversa completa de la proyección, desde el plano cercano: anda en
//     perspectiva y en ortográfica. La profundidad lineal que viaja en el alfa va normalizada por
//     `far` (no se pasa del rango de un half float a ninguna escala).
//   - El compuesto mezcla en lineal (antes del tone mapping del OutputPass): sin gammaCorrection
//     ni dithering. El color por defecto es el de la luz por su intensidad / π.
//   - `edgeRadius` (1: 2×2 muestras, 2: 4×4) y `edgeStrength` (sigma de profundidad 0.04 /
//     edgeStrength) controlan el upsampling; sin pasos adaptativos, sin modo de depuración y sin
//     las ramas de profundidad logarítmica o invertida.
//   - El shadow map se lee de la DepthTexture de la luz (three ≥ r186), con comparación por
//     hardware si es PCF (sampler2DShadow / samplerCubeShadow), en vez del RGBA empaquetado.
//   - `density` va por unidad de `area` (la zona de trabajo del motor).
import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { blurParams } from './godrays.js';

const VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

// el raymarch: cuánto de cada rayo de la cámara pasa por zonas iluminadas (fuera de la sombra)
const ILLUM_FRAG = /* glsl */ `
varying vec2 vUv;

uniform sampler2D sceneDepth;
uniform mat4 cameraProjectionMatrixInv;
uniform mat4 cameraMatrixWorld;
uniform float cameraFar;
uniform vec3 lightPos;
#if defined(IS_POINT_LIGHT)
uniform samplerCubeShadow shadowMap;
#elif defined(SHADOW_COMPARE)
uniform sampler2DShadow shadowMap;
#else
uniform sampler2D shadowMap;
#endif
uniform float texelSizeY;
uniform float lightCameraNear;
uniform float lightCameraFar;
uniform float density;
uniform float maxDensity;
uniform float distanceAttenuation;
uniform vec3 fNormals[6];
uniform float fConstants[6];
uniform float raymarchSteps;
uniform mat4 premultipliedLightCameraMatrix;

#include <packing>

// del NDC a espacio de vista, con cualquier proyección (perspectiva u ortográfica)
vec3 viewPosAt(vec2 ndc, float ndcZ) {
  vec4 v = cameraProjectionMatrixInv * vec4(ndc, ndcZ, 1.0);
  return v.xyz / v.w;
}

// x: 1 si está en sombra; y: distancia a la luz. El shadow map es la DepthTexture de la luz (three
// ≥ r186): con PCF se compara por hardware (sampler…Shadow) y la respuesta es cuánto se ve la luz.
vec2 inShadow(vec3 worldPos) {
  #if defined(IS_POINT_LIGHT)
  vec3 lightToPos = worldPos - lightPos;
  float lightDist = length(lightToPos);
  vec3 absV = abs(lightToPos);
  float viewZ = max(max(absV.x, absV.y), absV.z);
  if (viewZ > lightCameraFar || viewZ < lightCameraNear) return vec2(1.0, lightDist);
  #if defined(SHADOW_COMPARE)
  // cada cara del cubo guarda la profundidad (perspectiva) a lo largo de su eje: a + b / z
  float range = lightCameraFar - lightCameraNear;
  float dp = lightCameraFar / range - lightCameraNear * lightCameraFar / (range * viewZ);
  float lit = texture(shadowMap, vec4(lightToPos / lightDist, dp));
  return vec2(1.0 - lit, lightDist);
  #else
  return vec2(0.0, lightDist);
  #endif
  #else
  vec4 lightSpacePos = premultipliedLightCameraMatrix * vec4(worldPos, 1.0);
  vec3 shadowMapUV = (lightSpacePos.xyz / lightSpacePos.w) * 0.5 + 0.5;
  if (shadowMapUV.x < 0.0 || shadowMapUV.x > 1.0 || shadowMapUV.y < 0.0 || shadowMapUV.y > 1.0 || shadowMapUV.z < 0.0 || shadowMapUV.z > 1.0) {
    return vec2(1.0, 0.0);
  }
  float lightDist = lightCameraNear + (lightCameraFar - lightCameraNear) * shadowMapUV.z;
  #if defined(SHADOW_COMPARE)
  float lit = texture(shadowMap, shadowMapUV);
  #else
  float lit = step(shadowMapUV.z, texture2D(shadowMap, shadowMapUV.xy).r);
  #endif
  return vec2(1.0 - lit, lightDist);
  #endif
}

float sdPlane(vec3 p, vec3 n, float h) {
  return dot(p, n) + h;
}

void main() {
  float depth = texture2D(sceneDepth, vUv).x;
  vec2 ndc = vUv * 2.0 - 1.0;
  vec3 viewEnd = viewPosAt(ndc, depth * 2.0 - 1.0);
  float linearDepth = -viewEnd.z / cameraFar;
  vec3 origin = (cameraMatrixWorld * vec4(viewPosAt(ndc, -1.0), 1.0)).xyz;
  vec3 worldEnd = (cameraMatrixWorld * vec4(viewEnd, 1.0)).xyz;
  vec3 direction = normalize(worldEnd - origin);
  float distToTarget = distance(worldEnd, origin);

  // el tramo del rayo dentro del volumen de la luz (método de las placas contra sus 6 planos)
  float tEntry = 0.0;
  float tExit = distToTarget;
  bool missed = false;
  for (int i = 0; i < 6; i++) {
    float denom = dot(fNormals[i], direction);
    float dist = sdPlane(origin, fNormals[i], fConstants[i]);
    if (abs(denom) < 1e-6) {
      if (dist > 0.0) { missed = true; break; }
    } else {
      float t = -dist / denom;
      if (denom < 0.0) tEntry = max(tEntry, t);
      else tExit = min(tExit, t);
    }
  }
  if (missed || tEntry >= tExit) {
    gl_FragColor = vec4(0.0, 0.0, 0.0, linearDepth);
    return;
  }

  float startOffset = tEntry > 0.0 ? 0.001 : 0.0;
  vec3 startPos = origin + (tEntry + startOffset) * direction;
  vec3 endPos = origin + tExit * direction;
  float illum = 0.0;
  float rayLength = distance(startPos, endPos);
  float densityFactor = rayLength * density;

  // un poco de ruido en la cantidad de pasos: cambia bandas por grano, que el blur se come
  float noise = fract(52.9829189 * fract(0.06711056 * gl_FragCoord.x + 0.00583715 * gl_FragCoord.y));
  float samplesFloat = round(raymarchSteps + ((raymarchSteps / 8.0) + 2.0) * noise);
  int samples = int(samplesFloat);
  float earlyOutThreshold = -log(1.0 - maxDensity) * samplesFloat;
  for (int i = 0; i < samples; i++) {
    vec3 samplePos = mix(startPos, endPos, float(i) / samplesFloat);
    vec2 shadowInfo = inShadow(samplePos);
    float shadowAmount = 1.0 - shadowInfo.x;
    illum += shadowAmount * densityFactor * pow(max(1.0 - shadowInfo.y / lightCameraFar, 0.0), distanceAttenuation);
    if (illum > earlyOutThreshold) break;
  }
  illum /= samplesFloat;
  gl_FragColor = vec4(vec3(clamp(1.0 - exp(-illum), 0.0, maxDensity)), linearDepth);
}`;

// blur bilateral de los rayos (adaptado de https://www.shadertoy.com/view/4dfGDH)
const BLUR_FRAG = /* glsl */ `
uniform sampler2D tInput;
uniform vec2 resolution;
uniform float bSigma;
varying vec2 vUv;

#if (KSIZE_ENUM == 0)
  #define KSIZE 2
  #define MSIZE 5
  const float kernel[MSIZE] = float[MSIZE](0., 0.24196934138575799, 0.39894, 0.24196934138575799, 0.);
#elif (KSIZE_ENUM == 1)
  #define KSIZE 3
  #define MSIZE 7
  const float kernel[MSIZE] = float[MSIZE](0., 0.39104045872899694, 0.3969502784491287, 0.39894, 0.3969502784491287, 0.39104045872899694, 0.);
#elif (KSIZE_ENUM == 2)
  #define KSIZE 4
  #define MSIZE 9
  const float kernel[MSIZE] = float[MSIZE](0., 0.3813856354024969, 0.39104045872899694, 0.3969502784491287, 0.39894, 0.3969502784491287, 0.39104045872899694, 0.3813856354024969, 0.);
#elif (KSIZE_ENUM == 3)
  #define KSIZE 5
  #define MSIZE 11
  const float kernel[MSIZE] = float[MSIZE](0., 0.03682680352274845, 0.03813856354024969, 0.039104045872899694, 0.03969502784491287, 0.039894, 0.03969502784491287, 0.039104045872899694, 0.03813856354024969, 0.03682680352274845, 0.);
#elif (KSIZE_ENUM == 4)
  #define KSIZE 6
  #define MSIZE 13
  const float kernel[MSIZE] = float[MSIZE](0., 0.035206331431709856, 0.03682680352274845, 0.03813856354024969, 0.039104045872899694, 0.03969502784491287, 0.039894, 0.03969502784491287, 0.039104045872899694, 0.03813856354024969, 0.03682680352274845, 0.035206331431709856, 0.);
#else
  #define KSIZE 7
  #define MSIZE 15
  const float kernel[MSIZE] = float[MSIZE](0.031225216, 0.033322271, 0.035206333, 0.036826804, 0.038138565, 0.039104044, 0.039695028, 0.039894000, 0.039695028, 0.039104044, 0.038138565, 0.036826804, 0.035206333, 0.033322271, 0.031225216);
#endif

float normpdf(in float x, in float sigma) {
  return 0.39894 * exp(-0.5 * x * x / (sigma * sigma)) / sigma;
}

void main() {
  ivec2 fragCoord = ivec2(vUv * resolution);
  ivec2 maxCoord = ivec2(resolution) - 1;
  vec4 centerSample = texelFetch(tInput, fragCoord, 0);
  float c = centerSample.r;
  float finalValue = 0.;
  float bZ = 1.0 / normpdf(0.0, bSigma);
  float totalFactor = 0.;
  for (int i = -KSIZE; i <= KSIZE; ++i) {
    for (int j = -KSIZE; j <= KSIZE; ++j) {
      float cc = texelFetch(tInput, clamp(fragCoord + ivec2(i, j), ivec2(0), maxCoord), 0).r;
      float factor = normpdf(cc - c, bSigma) * bZ * kernel[KSIZE + j] * kernel[KSIZE + i];
      totalFactor += factor;
      finalValue += factor * cc;
    }
  }
  gl_FragColor = vec4(vec3(finalValue / totalFactor), centerSample.a);
}`;

// el compuesto: sube los rayos a la resolución del visor pesando cada muestra por cercanía y por
// parecido de profundidad (joint bilateral upsampling), y mezcla hacia el color de la luz
const COMPOSITE_FRAG = /* glsl */ `
uniform sampler2D godrays;
uniform sampler2D sceneDiffuse;
uniform sampler2D sceneDepth;
uniform vec2 godraysResolution;
uniform mat4 cameraProjectionMatrixInv;
uniform float cameraFar;
uniform float depthSigma;
uniform vec3 color;
varying vec2 vUv;

float linearDepthAt(vec2 uv) {
  float d = texture2D(sceneDepth, uv).x;
  vec4 v = cameraProjectionMatrixInv * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
  return -(v.z / v.w) / cameraFar;
}

void main() {
  float correctDepth = linearDepthAt(vUv);
  vec2 texelSize = 1.0 / godraysResolution;
  vec2 texelPos = vUv * godraysResolution - 0.5;
  vec2 base = floor(texelPos);
  vec2 f = texelPos - base;
  float totalWeight = 0.0;
  float totalIllum = 0.0;
  for (int y = -JBU_EXTENT; y <= 1 + JBU_EXTENT; y++) {
    for (int x = -JBU_EXTENT; x <= 1 + JBU_EXTENT; x++) {
      vec2 sampleUv = (base + vec2(float(x), float(y)) + 0.5) * texelSize;
      vec4 data = texture2D(godrays, sampleUv);
      vec2 d = vec2(float(x), float(y)) - f;
      float spatialW = exp(-dot(d, d) / (2.0 * JBU_SPATIAL_SIGMA * JBU_SPATIAL_SIGMA));
      float depthDiff = (data.a - correctDepth) / max(correctDepth, 0.001);
      float depthW = exp(-0.5 * depthDiff * depthDiff / (depthSigma * depthSigma));
      float w = spatialW * depthW;
      totalWeight += w;
      totalIllum += data.r * w;
    }
  }
  float illum = totalWeight > 0.0 ? totalIllum / totalWeight : 0.0;
  vec4 diffuse = texture2D(sceneDiffuse, vUv);
  gl_FragColor = vec4(mix(diffuse.rgb, color, illum), diffuse.a);
}`;

const rt = () => new THREE.WebGLRenderTarget(1, 1, {
  minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: false,
});

const _m = new THREE.Matrix4();
const _f = new THREE.Frustum();
const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const DIRECCIONES = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]].map((d) => new THREE.Vector3(...d));
const _plano = new THREE.Plane();

/**
 * Hasta dónde llega la luz antes de que la atenuación la deje en casi nada: el raymarch no
 * camina más allá. @param {number} far @param {number} atenuacion
 */
function alcance(far, atenuacion) {
  if (atenuacion <= 0) return far;
  return Math.min(far, far * (1 - Math.pow(0.005, 1 / atenuacion)));
}

/**
 * @typedef {THREE.DirectionalLight | THREE.PointLight} GodraysLight
 * @typedef {{
 *   area: number,
 *   camera: () => THREE.PerspectiveCamera | THREE.OrthographicCamera,
 *   light: () => GodraysLight,
 *   look: () => import('./godrays.js').GodraysLook | null,
 *   steps: () => number,
 *   scale: () => number,
 *   active: () => boolean,
 * }} GodraysPassOptions
 */

/**
 * El pase de luz volumétrica. Va justo después del RenderPass: lee el color y la profundidad que
 * dejó la escena. Lo que hace cada cuadro sale de las funciones de `o` (así sigue al preset, a la
 * calidad, a la cámara y a la luz sin que nadie le avise); apagado no cuesta nada: no dibuja ni
 * intercambia búferes.
 */
export class GodraysPass extends Pass {
  /** @param {GodraysPassOptions} o */
  constructor(o) {
    super();
    this.o = o;
    this.objetivo = rt();
    this.borroso = rt();
    this.ancho = 1; this.alto = 1; this.escala = 0;
    this.illum = new THREE.ShaderMaterial({
      name: 'GodraysIllum',
      uniforms: {
        sceneDepth: { value: null },
        cameraProjectionMatrixInv: { value: new THREE.Matrix4() },
        cameraMatrixWorld: { value: new THREE.Matrix4() },
        cameraFar: { value: 1 },
        lightPos: { value: new THREE.Vector3() },
        shadowMap: { value: null },
        texelSizeY: { value: 1 },
        lightCameraNear: { value: 0.1 },
        lightCameraFar: { value: 1000 },
        density: { value: 1 / 128 },
        maxDensity: { value: 0.5 },
        distanceAttenuation: { value: 2 },
        fNormals: { value: DIRECCIONES.map(() => new THREE.Vector3()) },
        fConstants: { value: DIRECCIONES.map(() => 0) },
        raymarchSteps: { value: 60 },
        premultipliedLightCameraMatrix: { value: new THREE.Matrix4() },
      },
      defines: { IS_DIRECTIONAL_LIGHT: '' },
      vertexShader: VERT, fragmentShader: ILLUM_FRAG, depthWrite: false, depthTest: false,
    });
    this.blur = new THREE.ShaderMaterial({
      name: 'GodraysBlur',
      uniforms: { tInput: { value: null }, resolution: { value: new THREE.Vector2(1, 1) }, bSigma: { value: 0.1 } },
      defines: { KSIZE_ENUM: 1 },
      vertexShader: VERT, fragmentShader: BLUR_FRAG, depthWrite: false, depthTest: false,
    });
    this.compuesto = new THREE.ShaderMaterial({
      name: 'GodraysComposite',
      uniforms: {
        godrays: { value: null }, sceneDiffuse: { value: null }, sceneDepth: { value: null },
        godraysResolution: { value: new THREE.Vector2(1, 1) },
        cameraProjectionMatrixInv: { value: new THREE.Matrix4() },
        cameraFar: { value: 1 },
        depthSigma: { value: 0.02 },
        color: { value: new THREE.Color() },
      },
      defines: { JBU_EXTENT: 1, JBU_SPATIAL_SIGMA: '1.0' },
      vertexShader: VERT, fragmentShader: COMPOSITE_FRAG, depthWrite: false, depthTest: false,
    });
    this.quad = new FullScreenQuad(this.illum);
  }

  /** @param {number} width @param {number} height */
  setSize(width, height) {
    this.ancho = width; this.alto = height;
    this.redimensionar();
  }

  redimensionar() {
    this.escala = this.o.scale();
    const w = Math.max(1, Math.ceil(this.ancho * this.escala)), h = Math.max(1, Math.ceil(this.alto * this.escala));
    this.objetivo.setSize(w, h);
    this.borroso.setSize(w, h);
    this.blur.uniforms.resolution.value.set(w, h);
    this.compuesto.uniforms.godraysResolution.value.set(w, h);
  }

  /**
   * Un define que se prende o se apaga (recompila solo si cambió).
   * @param {THREE.ShaderMaterial} m @param {string} k @param {string | number | null} v
   */
  static define(m, k, v) {
    const antes = m.defines[k];
    if (v === null) { if (antes === undefined) return; delete m.defines[k]; }
    else { if (antes === v) return; m.defines[k] = v; }
    m.needsUpdate = true;
  }

  /**
   * @param {THREE.WebGLRenderer} renderer @param {THREE.WebGLRenderTarget} writeBuffer
   * @param {THREE.WebGLRenderTarget} readBuffer
   */
  render(renderer, writeBuffer, readBuffer) {
    const look = this.o.look();
    const luz = this.o.light();
    // el shadow map es la DepthTexture del render target de la sombra (three ≥ r186)
    const mapa = luz?.shadow?.map?.depthTexture ? luz.shadow.map : null;
    // apagado: ni dibuja ni intercambia, el cuadro sigue como lo dejó la escena
    this.needsSwap = false;
    if (!look || !this.o.active() || !mapa) return;
    // la profundidad de la escena: una DepthTexture en los dos búferes del composer. La primera
    // vez se agrega (el búfer se rearma) y los rayos salen desde el cuadro siguiente.
    if (!readBuffer.depthTexture || !writeBuffer.depthTexture) {
      for (const b of [readBuffer, writeBuffer]) {
        if (b.depthTexture) continue;
        b.depthTexture = new THREE.DepthTexture(b.width, b.height);
        b.dispose();
      }
      return;
    }
    if (this.escala !== this.o.scale()) this.redimensionar();

    const cam = this.o.camera();
    const u = this.illum.uniforms;
    const puntual = /** @type {THREE.PointLight} */ (luz).isPointLight === true;
    GodraysPass.define(this.illum, 'IS_POINT_LIGHT', puntual ? '' : null);
    GodraysPass.define(this.illum, 'IS_DIRECTIONAL_LIGHT', puntual ? null : '');
    const profundidad = /** @type {THREE.DepthTexture} */ (mapa.depthTexture);
    GodraysPass.define(this.illum, 'SHADOW_COMPARE', profundidad.compareFunction !== null ? '' : null);

    // cámara
    u.sceneDepth.value = readBuffer.depthTexture;
    u.cameraProjectionMatrixInv.value.copy(cam.projectionMatrixInverse);
    u.cameraMatrixWorld.value.copy(cam.matrixWorld);
    u.cameraFar.value = cam.far;

    // luz y su shadow map (las matrices de la cámara de sombra las dejó al día el render de la escena)
    const sc = luz.shadow.camera;
    luz.getWorldPosition(u.lightPos.value);
    u.shadowMap.value = profundidad;
    u.texelSizeY.value = 1 / mapa.height;
    u.lightCameraNear.value = sc.near;
    u.lightCameraFar.value = sc.far;
    u.premultipliedLightCameraMatrix.value.multiplyMatrices(sc.projectionMatrix, sc.matrixWorldInverse);

    // look
    u.density.value = look.density / this.o.area;
    u.maxDensity.value = look.maxDensity;
    u.distanceAttenuation.value = look.distanceAttenuation;
    u.raymarchSteps.value = this.o.steps();

    // el volumen de la luz, como 6 planos con la normal hacia afuera
    const lejos = alcance(sc.far, look.distanceAttenuation);
    if (puntual) {
      for (let i = 0; i < 6; i++) {
        _plano.setFromNormalAndCoplanarPoint(DIRECCIONES[i], _v.copy(u.lightPos.value).addScaledVector(DIRECCIONES[i], lejos));
        u.fNormals.value[i].copy(_plano.normal);
        u.fConstants.value[i] = _plano.constant;
      }
    } else {
      _f.setFromProjectionMatrix(_m.multiplyMatrices(sc.projectionMatrix, sc.matrixWorldInverse));
      if (lejos < sc.far) {
        sc.getWorldDirection(_v2);
        sc.getWorldPosition(_v3);
        _v.copy(_v3).addScaledVector(_v2, lejos);
        _f.planes[4].setFromNormalAndCoplanarPoint(_v2.negate(), _v);
      }
      for (let i = 0; i < 6; i++) {
        u.fNormals.value[i].copy(_f.planes[i].normal).multiplyScalar(-1);
        u.fConstants.value[i] = -_f.planes[i].constant;
      }
    }

    // 1) el raymarch, a la escala pedida
    this.quad.material = this.illum;
    renderer.setRenderTarget(this.objetivo);
    this.quad.render(renderer);

    // 2) el blur bilateral
    let rayos = this.objetivo.texture;
    const b = blurParams(look.blur);
    if (b) {
      this.blur.uniforms.tInput.value = rayos;
      this.blur.uniforms.bSigma.value = b.variance;
      GodraysPass.define(this.blur, 'KSIZE_ENUM', b.kernelSize);
      this.quad.material = this.blur;
      renderer.setRenderTarget(this.borroso);
      this.quad.render(renderer);
      rayos = this.borroso.texture;
    }

    // 3) el compuesto, a la resolución del visor
    const c = this.compuesto.uniforms;
    c.godrays.value = rayos;
    c.sceneDiffuse.value = readBuffer.texture;
    c.sceneDepth.value = readBuffer.depthTexture;
    c.cameraProjectionMatrixInv.value.copy(cam.projectionMatrixInverse);
    c.cameraFar.value = cam.far;
    c.depthSigma.value = 0.04 / look.edgeStrength;
    GodraysPass.define(this.compuesto, 'JBU_EXTENT', look.edgeRadius === 1 ? 0 : 1);
    GodraysPass.define(this.compuesto, 'JBU_SPATIAL_SIGMA', look.edgeRadius === 1 ? '0.5' : '1.0');
    // el color: el de la luz (o el pedido) por su intensidad / π, lo que devuelve una superficie
    // blanca de frente a ella: así los rayos siguen al sol cuando la app lo cambia
    if (look.color === null) c.color.value.copy(luz.color);
    else c.color.value.set(look.color);
    c.color.value.multiplyScalar(luz.intensity / Math.PI);
    this.quad.material = this.compuesto;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.quad.render(renderer);
    this.needsSwap = true;
  }

  dispose() {
    this.objetivo.dispose();
    this.borroso.dispose();
    this.illum.dispose();
    this.blur.dispose();
    this.compuesto.dispose();
    this.quad.dispose();
  }
}
