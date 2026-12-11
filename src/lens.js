// La lente: viñeta y grano, en un solo pase al final (después del tone mapping y del LUT, sobre
// la imagen como se ve). Los dos en 0 apagan el pase: no cuesta nada.
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

const LensShader = {
  name: 'LensShader',
  uniforms: {
    tDiffuse: { value: null },
    vignette: { value: 0 },
    grain: { value: 0 },
    time: { value: 0 },
    aspect: { value: 1 },
  },
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
  `,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse;
    uniform float vignette, grain, time, aspect;
    varying vec2 vUv;
    float azar(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      // viñeta: oscurece hacia las esquinas, redonda aunque la pantalla no sea cuadrada
      vec2 d = (vUv - 0.5) * vec2(aspect, 1.0) / max(aspect, 1.0);
      float r = length(d) * 1.41421;
      c.rgb *= mix(1.0, smoothstep(1.25, 0.35, r), vignette);
      // grano: ruido que cambia cada cuadro, más visible en los medios tonos
      float n = azar(vUv * 1000.0 + fract(time) * 100.0) - 0.5;
      float medios = 1.0 - abs(dot(c.rgb, vec3(0.299, 0.587, 0.114)) - 0.5) * 2.0;
      c.rgb += n * grain * 0.18 * (0.35 + 0.65 * medios);
      gl_FragColor = c;
    }
  `,
};

/** El pase de la lente: `set({ vignette, grain })`, `tick(dt)` y `aspect` en cada cuadro. */
export function createLensPass() {
  const pass = new ShaderPass(LensShader);
  pass.enabled = false;
  return Object.assign(pass, {
    /** @param {{ vignette?: number, grain?: number }} o */
    set(o) {
      if (o.vignette !== undefined) pass.uniforms.vignette.value = o.vignette;
      if (o.grain !== undefined) pass.uniforms.grain.value = o.grain;
      pass.enabled = pass.uniforms.vignette.value > 0 || pass.uniforms.grain.value > 0;
    },
    /** @param {number} dt @param {number} aspect */
    tick(dt, aspect) { pass.uniforms.time.value = (pass.uniforms.time.value + dt) % 1000; pass.uniforms.aspect.value = aspect; },
  });
}
