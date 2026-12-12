// Las pruebas del realismo: tone mapping y efectos en el preset, cascadas en la calidad, la luz
// ambiente capturada y los cortes de las cascadas. Lo que dibuja se prueba en examples/index.html.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PRESETS, TONE_MAPPINGS, resolvePreset, mergePreset } from '../src/presets.js';
import { QUALITY, mergeQuality, qualityName } from '../src/quality.js';
import { AMBIENT_DEFAULTS, mergeAmbient, cascadeBreaks, lutKind } from '../src/realism.js';
import { esCielo } from '../src/flags.js';

test('tone mapping: dato del preset; los de fábrica siguen en aces (el look de siempre)', () => {
  for (const n of ['studio', 'warm', 'dark']) assert.equal(PRESETS[n].toneMapping, 'aces', n);
  assert.equal(resolvePreset({ extends: 'warm', toneMapping: 'agx' }).toneMapping, 'agx');
  for (const t of TONE_MAPPINGS) assert.equal(mergePreset(PRESETS.studio, { toneMapping: t }).toneMapping, t);
  assert.throws(() => mergePreset(PRESETS.studio, { toneMapping: 'filmic' }), /toneMapping: va 'aces'/);
  assert.throws(() => mergePreset(PRESETS.studio, { toneMapping: null }), /no se puede apagar/);
});

test('efectos de cámara: apagados de fábrica, se pisan por clave y se validan', () => {
  for (const n of ['studio', 'warm', 'dark']) {
    const e = PRESETS[n].effects;
    assert.equal(e.vignette, 0); assert.equal(e.grain, 0); assert.equal(e.lut, null); assert.equal(e.dof, false);
  }
  const p = mergePreset(PRESETS.studio, { effects: { vignette: 0.4, focus: [1, 2, 3] } });
  assert.equal(p.effects.vignette, 0.4);
  assert.deepEqual(p.effects.focus, [1, 2, 3]);
  assert.equal(p.effects.grain, 0, 'lo que no se dice queda');
  assert.equal(mergePreset(p, { effects: { focus: 120 } }).effects.focus, 120);
  assert.equal(mergePreset(p, { effects: { lut: 'a/b.cube' } }).effects.lut, 'a/b.cube');
  assert.throws(() => mergePreset(PRESETS.studio, { effects: { vignette: 2 } }), /effects\.vignette: va de 0 a 1/);
  assert.throws(() => mergePreset(PRESETS.studio, { effects: { focus: 'centro' } }), /effects\.focus/);
  assert.throws(() => mergePreset(PRESETS.studio, { effects: { focus: -1 } }), /effects\.focus/);
  assert.throws(() => mergePreset(PRESETS.studio, { effects: { dof: 1 } }), /effects\.dof/);
  assert.throws(() => mergePreset(PRESETS.studio, { effects: { lut: '' } }), /effects\.lut/);
  assert.throws(() => mergePreset(PRESETS.studio, { effects: { bokeh: true } }), /effects\.bokeh/);
});

test('cascadas: ajuste de la calidad, apagado en las de fábrica, 0, 2, 3 o 4', () => {
  for (const q of ['baja', 'media', 'alta']) assert.equal(QUALITY[q].cascades, 0, q);
  const c = mergeQuality(QUALITY.alta, { cascades: 3 });
  assert.equal(c.cascades, 3);
  assert.equal(qualityName(c), 'personalizada');
  assert.equal(qualityName(mergeQuality(c, { cascades: 0 })), 'alta');
  assert.throws(() => mergeQuality(QUALITY.media, { cascades: 5 }), /cascades: va 0 \(sombra única\), 2, 3 o 4/);
  assert.throws(() => mergeQuality(QUALITY.media, { cascades: 1 }), /cascades/);
});

test('cortes de las cascadas: crecen, el último es 1, y empiezan donde hay algo', () => {
  const b = cascadeBreaks(4, 1, 1000);
  assert.equal(b.length, 4);
  assert.equal(b.at(-1), 1);
  for (let i = 1; i < b.length; i++) assert.ok(b[i] > b[i - 1], `${b}`);
  // la primera cascada (cerca) es la más chica: más nítida
  const anchos = b.map((x, i) => x - (b[i - 1] ?? 0.001));
  assert.ok(anchos[0] < anchos[1] && anchos[1] < anchos[3], `${anchos}`);
  // lambda 0: uniforme; 1: logarítmico
  assert.deepEqual(cascadeBreaks(2, 1, 100, 1, 0), [50.5 / 100, 1]);
  assert.ok(Math.abs(cascadeBreaks(2, 1, 100, 1, 1)[0] - 0.1) < 1e-12);
  // en ortográfica la escena empieza lejos de la cámara: el primer corte va después de start
  const o = cascadeBreaks(3, 1, 3000, 2000);
  assert.ok(o[0] * 3000 > 2000, `${o}`);
  assert.throws(() => cascadeBreaks(0, 1, 10), /cascadas/);
  assert.throws(() => cascadeBreaks(3, 10, 5), /near y far/);
});

test('ambient: opciones con defaults, validadas, sin typos', () => {
  assert.equal(AMBIENT_DEFAULTS.source, 'sky');
  assert.equal(AMBIENT_DEFAULTS.hemisphere, 0, 'por defecto la captura reemplaza a la hemisférica');
  const base = { ...AMBIENT_DEFAULTS };
  assert.deepEqual(mergeAmbient(base), base);
  const a = mergeAmbient(base, { source: 'scene', position: [0, 150, 0], every: 2, hemisphere: 0.3, environment: 1 });
  assert.deepEqual(a.position, [0, 150, 0]);
  assert.equal(a.environment, true);
  assert.equal(mergeAmbient(a, { position: null }).position, null);
  assert.throws(() => mergeAmbient(base, { fuente: 'sky' }), /opción de ambient desconocida: fuente/);
  assert.throws(() => mergeAmbient(base, { source: 'hdri' }), /ambient\.source/);
  assert.throws(() => mergeAmbient(base, { position: [0, 1] }), /ambient\.position/);
  assert.throws(() => mergeAmbient(base, { hemisphere: 2 }), /de 0 a 1/);
  assert.throws(() => mergeAmbient(base, { size: 8 }), /16 a 512/);
  assert.throws(() => mergeAmbient(base, { every: -1 }), /ambient\.every/);
  assert.throws(() => mergeAmbient(base, [1]), /objeto/);
  assert.equal(base.source, 'sky', 'no toca la base');
});

test('lutKind y esCielo', () => {
  assert.equal(lutKind('luts/calido.CUBE?v=1'), 'cube');
  assert.equal(lutKind('x.3dl'), '3dl');
  assert.throws(() => lutKind('x.png'), /LUT desconocido/);
  assert.ok(esCielo({ userData: { sky: true } }));
  assert.ok(esCielo({ userData: {}, isSky: true }), 'el Sky de three cuenta solo');
  assert.ok(!esCielo({ userData: {} }));
});

test('realism.js es puro', async () => {
  const s = await readFile(new URL('../src/realism.js', import.meta.url), 'utf8');
  assert.doesNotMatch(s, /^import .* from 'three/m);
  assert.doesNotMatch(s, /\b(document|window)\./);
});
