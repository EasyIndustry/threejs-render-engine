// La iluminación global horneada (motor.gi): las opciones, la caja, la resolución de la grilla, el
// presupuesto por cuadro y el arreglo del trozo de shader del CSM. Lo que hornea se prueba en
// examples/gi.html.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GI_DEFAULTS, PREVIEW_PROBES, mergeGi, giNeedsRebake, giBounds, giResolution, giBudget, giState, csmChunkWithProbeGrid } from '../src/gi.js';
import { sinGI } from '../src/flags.js';

test('mergeGi: los valores por defecto, lo que pisa y lo que no se guarda', () => {
  const o = mergeGi(GI_DEFAULTS, { bounces: 2, ambient: 0.2, rebake: true, onProgress: () => {} });
  assert.equal(o.bounces, 2);
  assert.equal(o.ambient, 0.2);
  assert.equal(o.intensity, GI_DEFAULTS.intensity);
  assert.ok(!('rebake' in o) && !('onProgress' in o));
  assert.equal(GI_DEFAULTS.ambient, 0.1);
  assert.throws(() => { /** @type {any} */ (GI_DEFAULTS).ambient = 1; });
});

test('mergeGi: una clave que no existe o un valor fuera de rango es un error claro', () => {
  assert.throws(() => mergeGi(GI_DEFAULTS, { rebotes: 2 }), /desconocida: rebotes/);
  assert.throws(() => mergeGi(GI_DEFAULTS, { bounces: 1.5 }), /gi\.bounces/);
  assert.throws(() => mergeGi(GI_DEFAULTS, { ambient: 2 }), /gi\.ambient: va de 0 a 1/);
  assert.throws(() => mergeGi(GI_DEFAULTS, { budget: 0 }), /gi\.budget/);
  assert.throws(() => mergeGi(GI_DEFAULTS, { size: 4 }), /gi\.size/);
  assert.throws(() => mergeGi(GI_DEFAULTS, { resolution: [4, 0, 4] }), /gi\.resolution/);
  assert.throws(() => mergeGi(GI_DEFAULTS, { bounds: { min: [0, 0, 0], max: [1, 0, 1] } }), /min < max/);
  assert.throws(() => mergeGi(GI_DEFAULTS, { bounds: 'todo' }), /gi\.bounds/);
  assert.throws(() => mergeGi(GI_DEFAULTS, null), /objeto/);
});

test('mergeGi: bounds y resolution en sus tres formas, copiados', () => {
  const caja = { min: [-1, 0, -1], max: [1, 2, 1] };
  const o = mergeGi(GI_DEFAULTS, { bounds: caja, resolution: [8, 4, 8] });
  caja.min[0] = 99;
  assert.deepEqual(o.bounds, { min: [-1, 0, -1], max: [1, 2, 1] });
  assert.deepEqual(o.resolution, [8, 4, 8]);
  assert.equal(mergeGi(o, { resolution: 0.5 }).resolution, 0.5);
  assert.equal(mergeGi(o, { resolution: null }).resolution, null);
  assert.equal(mergeGi(o, { bounds: 'content' }).bounds, 'content');
  assert.equal(mergeGi(o, { budget: 'auto' }).budget, 'auto');
});

test('giNeedsRebake: la caja, la resolución y los rebotes hornean de nuevo; la intensidad y la ambiente no', () => {
  const a = mergeGi(GI_DEFAULTS, {});
  assert.equal(giNeedsRebake(a, mergeGi(a, { intensity: 2, ambient: 0.3, environment: 0.5, helper: true, budget: 8 })), false);
  assert.equal(giNeedsRebake(a, mergeGi(a, { bounces: 2 })), true);
  assert.equal(giNeedsRebake(a, mergeGi(a, { resolution: [4, 4, 4] })), true);
  assert.equal(giNeedsRebake(a, mergeGi(a, { bounds: { min: [0, 0, 0], max: [1, 1, 1] } })), true);
  assert.equal(giNeedsRebake(a, mergeGi(a, { size: 32 })), true);
});

test('giBounds: una caja explícita queda tal cual; content es la caja justa', () => {
  const content = { min: /** @type {[number, number, number]} */ ([-10, 0, -5]), max: /** @type {[number, number, number]} */ ([10, 6, 5]) };
  assert.deepEqual(giBounds({ min: [0, 0, 0], max: [1, 2, 3] }, { content, area: 100 }), { min: [0, 0, 0], max: [1, 2, 3] });
  assert.deepEqual(giBounds('content', { content, area: 100, floor: 0 }), content);
});

test('giBounds: auto suma un 10 % de cada lado y no baja del piso', () => {
  const content = { min: /** @type {[number, number, number]} */ ([-10, 0, -5]), max: /** @type {[number, number, number]} */ ([10, 6, 5]) };
  const b = giBounds('auto', { content, area: 100, floor: 0 });
  assert.deepEqual(b.min.map((x) => +x.toFixed(6)), [-12, 0, -6]);
  assert.deepEqual(b.max.map((x) => +x.toFixed(6)), [12, 6.6, 6]);
  // algo que flota sobre el piso: la caja baja hasta el piso
  const flota = giBounds('auto', { content: { min: [0, 4, 0], max: [2, 6, 2] }, area: 100, floor: 0 });
  assert.equal(flota.min[1], 0);
  // sin piso, el margen va para abajo también
  assert.ok(giBounds('auto', { content, area: 100, floor: null }).min[1] < 0);
});

test('giBounds: sin contenido, la zona de trabajo; un plano chato igual tiene alto', () => {
  assert.deepEqual(giBounds('content', { content: null, area: 50 }), { min: [-50, 0, -50], max: [50, 25, 50] });
  const plano = giBounds('content', { content: { min: [0, 0, 0], max: [10, 0, 10] }, area: 100 });
  assert.ok(plano.max[1] - plano.min[1] > 0);
});

test('giResolution: explícita, por espaciado y por cantidad de sondas', () => {
  const caja = { min: /** @type {[number, number, number]} */ ([0, 0, 0]), max: /** @type {[number, number, number]} */ ([20, 5, 10]) };
  assert.deepEqual(giResolution(caja, [3, 2, 1], { probes: 100 }), [3, 2, 1]);
  assert.deepEqual(giResolution(caja, 1, { probes: 100 }), [20, 5, 10]);
  const r = giResolution(caja, null, { probes: 1000 });
  const n = r[0] * r[1] * r[2];
  assert.ok(n > 500 && n < 2000, `${r} → ${n}`);
  // el espaciado es parejo: la relación entre ejes sigue a la de la caja
  assert.ok(r[0] > r[2] && r[2] > r[1]);
  // por lo menos 2 por eje
  assert.deepEqual(giResolution(caja, 100, { probes: 8 }), [2, 2, 2]);
  const prev = giResolution(caja, null, { probes: PREVIEW_PROBES });
  assert.ok(prev[0] * prev[1] * prev[2] <= PREVIEW_PROBES * 1.5);
});

test('giResolution: nunca más sondas de las que entran en la placa', () => {
  const caja = { min: /** @type {[number, number, number]} */ ([0, 0, 0]), max: /** @type {[number, number, number]} */ ([100, 100, 100]) };
  const r = giResolution(caja, 1, { probes: 10, max: 4096 });
  assert.ok(r[0] * r[1] * r[2] <= 4096, `${r}`);
  assert.throws(() => giResolution(caja, [64, 64, 64], { probes: 10, max: 4096 }), /más de 4096/);
});

test('giBudget: sube con cuadros rápidos, baja con lentos, entre min y max', () => {
  assert.ok(giBudget(8, 10) > 8);
  assert.ok(giBudget(8, 60) < 8);
  assert.equal(giBudget(8, 30), 8);
  assert.equal(giBudget(1, 500), 1);
  assert.equal(giBudget(256, 1), 256);
  assert.equal(giBudget(10, 500, { min: 4 }), 7);
});

test('csmChunkWithProbeGrid: cambia el bloque viejo del CSM por el de three, y si no está lo deja', () => {
  const core = 'a\n#if NUM_HEMI_LIGHTS > 0\n#pragma unroll_loop_start\nx\n#pragma unroll_loop_end\n#endif\n#if NUM_LIGHT_PROBE_GRIDS > 0\nint g;\n#pragma unroll_loop_start\nA\n#pragma unroll_loop_end\n#pragma unroll_loop_start\nB\n#pragma unroll_loop_end\n\n#endif\n\n#endif\nz';
  const csm = 'CSM_cascades\n#ifdef USE_LIGHT_PROBES_GRID\n  irradiance += getLightProbeGridIrradiance( p, n );\n#endif\n\n#endif\nfin';
  const r = csmChunkWithProbeGrid(csm, core);
  assert.match(r, /CSM_cascades/);
  assert.match(r, /#if NUM_LIGHT_PROBE_GRIDS > 0\nint g;[\s\S]*B\n#pragma unroll_loop_end\n\n#endif\n\n#endif\nfin$/);
  assert.doesNotMatch(r, /USE_LIGHT_PROBES_GRID/);
  // ya arreglado, u otra versión de three sin el bloque: tal cual
  assert.equal(csmChunkWithProbeGrid(r, core), r);
  assert.equal(csmChunkWithProbeGrid('sin nada', core), 'sin nada');
  assert.equal(csmChunkWithProbeGrid(csm, 'core sin grilla'), csm);
});

test('sinGI: las sondas no ven guías, líneas ni espejos; un domo de shader sí', () => {
  const o = (/** @type {any} */ x) => ({ userData: {}, ...x });
  assert.equal(sinGI(o({ isMesh: true, material: {} })), false);
  assert.equal(sinGI(o({ isMesh: true, material: { isShaderMaterial: true } })), false);
  assert.equal(sinGI(o({ userData: { noGI: true } })), true);
  assert.equal(sinGI(o({ userData: { noRender: true } })), true);
  assert.equal(sinGI(o({ isLine: true })), true);
  assert.equal(sinGI(o({ isReflector: true })), true);
});

test('giState: probes sigue siendo la opción pedida; lo horneado va en baked', () => {
  const o = mergeGi(GI_DEFAULTS, { probes: 1500 });
  const st = giState(o, { probes: 1440, baking: false, stage: null, resolution: [12, 8, 15], previewMs: 145.4, ms: 1170.6 }, { box: { min: [0, 0, 0], max: [1, 1, 1] }, look: 'render' });
  assert.equal(st.probes, 1500);
  assert.equal(st.baked, 1440);
  assert.deepEqual(st.grid, [12, 8, 15]);
  assert.equal(st.active, true);
  assert.equal(st.progress, 1);
  assert.equal(st.previewMs, 145);
  assert.equal(st.ms, 1171);
  // nunca horneada: la opción por defecto y nada horneado
  const nada = giState(null, null);
  assert.equal(nada.enabled, false);
  assert.equal(nada.probes, GI_DEFAULTS.probes);
  assert.equal(nada.baked, 0);
  assert.equal(nada.active, false);
  // horneando: el avance que se pasa
  assert.equal(giState(o, { probes: 0, baking: true, stage: 'preview' }, { progress: 0.3 }).progress, 0.3);
});
