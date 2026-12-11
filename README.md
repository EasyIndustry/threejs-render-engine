# threejs-render-engine

Cómo se ve una escena de [three.js](https://threejs.org). La app pone lo suyo en la escena y
decide qué está seleccionado; el motor pone el resto: el estudio (luces, sombras, entorno,
cielo, piso, grilla), el contorno de selección, el contorno fino de geometría, los modos de
vista y el **render final con path tracing en un click**.

```js
import { createEngine } from 'threejs-render-engine';

const motor = createEngine(document.body, { preset: 'warm', quality: 'media', area: 250 });
motor.quality(motor.suggestQuality());          // alta en una placa dedicada, baja en una integrada
motor.content.add(miMalla);
motor.frame();                                  // encuadrar
motor.select([miMalla], { detail: true });     // contorno de selección
motor.show({ grid: false, sky: true });        // prender y apagar partes del estudio
motor.mode = 'clay';                            // render | clay | wireframe | normals | matcap
motor.edges({ enabled: true });                 // contorno fino de geometría
motor.view.orbit(45, 0, { animate: true });     // la cámara con valores planos, sin tocar three
const vista = motor.view.get();                 // { position, target, up, fov, … }: va al documento como JSON
motor.view.go('front', { fit: { min: [0, 0, 0], max: [60, 75, 40] } });   // vista con nombre, encuadrando una caja
const png = await motor.render({ samples: 300, width: 1920, height: 1080 });
motor.help();                                   // todo lo que hay
```

- **Calidad, como en un juego**: `motor.quality('baja' | 'media' | 'alta')` — antialiasing,
  sombras, oclusión ambiental, bloom, muestras del render — o ajustes sueltos, que la vuelven
  `'personalizada'`. Aparte del preset de apariencia (el look) y de la resolución.
  `motor.suggestQuality()` la elige según la placa.
- **Por presets.** Cómo se ve sale de un preset (`studio`, `warm`, `dark`): fondo, cielo,
  niebla, luces, sombras, piso, grilla, colores de los contornos y el entorno del render. Un
  cliente nuevo es un preset nuevo, no código: `definePreset('cliente', { extends: 'warm',
  selection: { color: '#0a7' } })`.
- **A cualquier escala.** `area` es el radio de la zona de trabajo en la unidad de la escena
  (250 en cm es un taller): sombras, grilla, niebla y cámara se escalan con ella.
- **La cámara, con valores planos.** `motor.view` la mueve sin que la app importe three:
  `get()` y `set(estado)` (serializable con JSON: la vista se guarda con el documento),
  `orbit`, `pan`, `zoom` (hacia el cursor con `at`), `dolly`, `lookAt`, todos con
  `{ animate }` y una Promise; `limits()` (distancia, cabeceo, piso) en todos los caminos; y
  `onChange`, `onStart`, `onEnd`. Vistas con nombre (`motor.VIEWS`: front, back, right, left,
  top, bottom, iso, o un `{ dir, up }` propio) con `view.go()`, y encuadre con `view.fit()`:
  una caja `{ min, max }` o unos objetos, con el aspecto de la pantalla (no se corta en un
  teléfono parado). La navegación es del motor: `view.input({ scheme: 'cad' })` deja el
  botón izquierdo para la app, `zoomToCursor`, `orbitAround: 'cursor'`, teclado opcional;
  `view.drive()` para un joystick o un botón mantenido; y `view.claim()` / `view.suspend()`
  para que un gizmo o un arrastre no pelee con la órbita. `view.ray()`, `view.project()` y
  `view.worldPerPixel()` pasan de la pantalla al mundo y al revés, sin tocar three. Perspectiva u ortográfica con `view.projection()`, sin salto (el plano
  del objetivo se ve del mismo tamaño), y todo sigue andando: contornos, selección, overlay,
  `snapshot()` y `render()`. Justo arriba la vista es exacta, sin ángulos mágicos. La duración, el
  easing, la inercia y el margen del encuadre están en el preset (`camera`).
- **Render en un click.** `render()` hace path tracing de la escena como está, en un
  renderer aparte del tamaño pedido, y devuelve un PNG. El visor sigue andando mientras.
- **Bordes suaves.** El post-proceso usa MSAA (`antialias: 4` por defecto); el render final
  ya sale suave porque el path tracing muestrea dentro de cada píxel.
- **Sin build.** Módulos ES, el navegador los carga tal cual. Sin dependencias propias:
  three es *peer*, y three-gpu-pathtracer solo hace falta si se usa `render()` (se carga
  la primera vez que se pide).

## Realismo

Un look más fotográfico, todo opcional (los presets y calidades de fábrica se ven como siempre):

```js
motor.tweak({ toneMapping: 'agx' });               // 'aces' (de fábrica) | 'agx' | 'neutral' | 'linear' | …
motor.quality({ cascades: 3 });                   // sombra del sol en cascadas: nítida cerca y lejos
await motor.ambient({ source: 'sky', every: 2 }); // la luz ambiente sale del cielo de la app
await motor.effects({ lut: 'luts/calido.cube', vignette: 0.4, grain: 0.2 });
motor.effects({ dof: true, focus: [0, 50, 0] });  // profundidad de campo con foco en un punto
```

- **Tone mapping** (`preset.toneMapping`): AgX quema los blancos con suavidad y no vira los
  colores saturados (el look de arquitectura); `neutral` respeta el color base de los materiales.
- **Sombras en cascada** (`quality({ cascades: 2 | 3 | 4 })`): para escenas grandes (`area` de
  miles): cada cascada es un mapa de `shadowMapSize`. Sigue al sol del preset (un `tweak({ sun })`
  por cuadro, como un ciclo de día) y a la cámara, también en ortográfica. El motor parchea los
  materiales de la escena solo; un `onBeforeCompile` propio sigue andando.
- **Luz ambiente capturada** (`motor.ambient`): captura el entorno en un cubo y lo vuelve una sonda
  de luz que reemplaza (o se suma a) la hemisférica, y si se pide el entorno que se refleja. Con
  `source: 'sky'` entra solo el fondo y lo marcado con `userData.sky` (un domo de cielo propio de
  la app; el `Sky` de three cuenta solo); con `'scene'`, todo lo que se ve.
- **Efectos de cámara** (`preset.effects`, `motor.effects()`): LUT `.cube` / `.3dl` (o una
  `Data3DTexture`), viñeta, grano y profundidad de campo (`focus`: `'target'`, una distancia o un
  punto). Van en el visor, `snapshot()` incluido; el render final no los lleva.

En `examples/index.html` está todo en la barra de abajo; `?grande` arma una escena de área 3000
para las cascadas, y `bench(n)` en la consola mide los ms por cuadro sin vsync.
## Luz volumétrica

```js
motor.godrays({ enabled: true });                       // la luz del sol en el aire, cortada por las sombras
motor.godrays({ density: 3, maxDensity: 0.5 });          // el look: va al preset (preset.godrays)
motor.godrays({ raymarchSteps: 60, resolution: 0.5 });   // lo costoso: va a la calidad
motor.godrays();                                         // { enabled, active, reason, density, …, light }
```

Rayos de luz (*god rays*) con un raymarch por píxel contra el shadow map del sol: se ven donde el
aire está iluminado y se cortan donde algo hace sombra (ventanas, columnas, árboles). Es un port
de [three-good-godrays](https://github.com/Ameobea/three-good-godrays) 0.12.2 al EffectComposer
de three, sin `postprocessing` (ver [`THIRD_PARTY.md`](THIRD_PARTY.md)).

- **El look va en el preset** (`preset.godrays`, `null` = sin rayos; así vienen los de fábrica,
  para no cambiar su look): `density` (cuánta niebla junta un rayo que cruza toda el `area`: escala
  con ella), `maxDensity` (de 0 a 1, el tope), `distanceAttenuation` (cuánto se apagan lejos de
  la luz), `color` (`null`: el color del sol por su intensidad, así sigue a `motor.tweak({ sun })`
  de un motor de clima; un atardecer anaranjado da rayos anaranjados), `edgeStrength` y
  `edgeRadius` (1 o 2: cuánto respetan los bordes al subir de resolución) y `blur` (`true`,
  `false` o `{ variance, kernelSize }`, el blur bilateral).
- **Lo costoso va en la calidad:** `quality({ godrays, godraysSteps, godraysResolution })`. Baja no
  los permite; media 40 pasos a media resolución; alta 60. `godrays({ enabled: true })` los prende
  en el preset y en la calidad; `enabled: false` los saca del preset.
- **Cuándo se dibujan:** solo en el modo `render` (en clay, normals, wireframe y matcap no) y
  con sombras (`show({ shadows })`, `preset.sun.shadows`, `quality({ shadows })`). `godrays().reason`
  dice qué falta: `'preset'`, `'quality'`, `'mode'` o `'shadows'`. Apagados no cuestan nada.
- El volumen de los rayos es el de la cámara de sombra del sol (el `area`). Andan con fondo liso,
  cielo, HDRI y un domo de cielo que no escribe profundidad (cuenta como lejano), en perspectiva y
  en ortográfica, con selección, contornos y `snapshot()`.
- **Otra luz:** `motor.godrays({ light: miLuz })` usa una `DirectionalLight` o `PointLight` con
  `castShadow` en lugar del sol (por ejemplo una cascada de unas sombras CSM, la más grande);
  `light: null` vuelve al sol.
- **El render final (path tracing) no tiene rayos:** son un efecto del visor.
- Costo medido en una RTX 3060 (escena de `examples/godrays.html`): ~0,5 ms por cuadro a 1080p
  y ~2,2 ms a 4K con la calidad media; ~1 ms y ~3 ms con la alta.

Para probarlo: `examples/godrays.html` (una sala con ventanas y columnas, con el sol a contraluz).

## Iluminación global

```js
await motor.gi({ enabled: true });                         // hornea y avisa cuando termina
motor.gi({ bounds: { min, max }, resolution: [24, 8, 24], bounces: 2 });
motor.gi({ intensity: 1.5 });                              // sin volver a hornear
await motor.gi.rebake();                                   // cambió el sol o la escena: volver a hornear
motor.gi();                                                // { …opciones, active, baking, progress, baked, grid, box, previewMs, ms, reason }
motor.gi(null);                                            // apagarla y soltar lo horneado
```

Luz que rebota, horneada en una grilla de sondas de luz (`LightProbeGridWebGL` de three, que se
carga a pedido): un piso rojo tiñe la pared y el techo, los rincones quedan más oscuros y lo que no
ve el sol no queda negro. Cada sonda captura un cubo de la escena y guarda la luz que le llega; los
materiales estándar la toman por posición, interpolando entre las sondas vecinas.

- **Horneado progresivo:** se hornea de a pedazos, `budget` sondas por cuadro (`'auto'`: las que
  entran sin bajar de ~30 cuadros por segundo), primero una grilla gruesa de vista previa (~200
  sondas, en menos de un segundo) y después la fina; mientras tanto queda la luz anterior y el visor
  sigue andando. La Promise de `gi()` se resuelve con el estado al terminar; `onProgress(fracción,
  estado)` avisa en el camino. Un pedido nuevo corta al que está horneando.
- **Opciones:** `bounds` (`'auto'`: lo de la app con un 10 % de margen, desde el piso; `'content'`:
  la caja justa; o `{ min, max }`), `resolution` (`[nx, ny, nz]`, un espaciado en unidades de la
  escena, o `null`: las que salen de `probes`, 1500 de fábrica), `bounces` (rebotes de más, 1),
  `size` (el lado de cada cara del cubo, 16 px), `intensity`, `ambient` y `environment` (cuánto
  queda de la ambiente y del entorno del preset con la grilla prendida: la grilla ya tiene la luz
  del cielo; 0,1), `preview`, `budget` y `helper` (dibuja las sondas, para depurar). Cambiar la
  caja, la resolución, la cantidad, los rebotes o `size` hornea de nuevo; `intensity`, `ambient`,
  `environment`, `budget` y `helper`, no.
- **El estado:** `probes` es la opción pedida; `baked`, cuántas sondas tiene la grilla horneada
  (con 1500 pedidas pueden salir 1440: se reparten parejas en la caja), y `grid` cuántas por eje.
- **No se rehornea sola.** Un `motor.tweak({ sun })` (un ciclo de día, un motor de clima) cambia la
  luz directa enseguida, pero la indirecta sigue siendo la horneada: la app llama a `gi.rebake()`
  cuando termina de mover el sol (en `examples/gi.html`, al soltar el control). Lo mismo si mueve o
  agrega objetos, o cambia de preset. Pasar a clay (o volver) sí rehornea solo.
- **La grilla cubre `bounds`.** Fuera de la caja no hay luz indirecta: queda la ambiente rebajada
  (`ambient`), que se ve más oscura. Y la luz directa que capturan las sondas lleva las sombras del
  sol: conviene que `area` cubra la escena entera, porque lo que queda fuera de la cámara de sombra
  del sol de siempre (±0,9·`area`) no hace sombra y la luz se cuela (manchas de sol imposibles
  adentro de una sala). Con cascadas (`quality({ cascades })`) el horneado las estira a toda la caja.
- **Qué ven las sondas:** todo lo que se ve, salvo lo marcado `userData.noGI` o `noRender`, líneas,
  puntos, sprites, espejos y la ayuda de las sondas; sin niebla.
- **Con lo demás:** anda con sombras en cascada (el motor arregla el trozo de shader del CSM de
  three, que trae un bloque viejo de la grilla), con `motor.ambient` (queda la parte `ambient` de
  la sonda capturada), con un HDRI (las sondas lo ven y la grilla ilumina con él; `environment`
  rebaja también sus reflejos), con los rayos (`godrays`), en perspectiva y en ortográfica. En
  clay hornea con el material de clay (sin el sangrado de color de los materiales).
- **Lo que no la recibe:** el render final (el path tracer calcula su propia luz y no usa la
  grilla); un `ShaderMaterial` propio (la grilla entra por el trozo de luces de los materiales de
  three: `MeshStandardMaterial`, `MeshPhysicalMaterial`, …); y lo metálico, que no
  tiene difuso: con `metalness: 1` solo queda el reflejo del entorno, rebajado a `environment`, y
  se ve oscuro (pasa con modelos glTF en `KHR_materials_pbrSpecularGlossiness`, que three no lee y
  quedan con `metalness` 1).
- **Costo**, medido en una RTX 3060 a 1920×1080 (timer query del post-proceso): la sala de
  `examples/gi.html` (1440 sondas, 1 rebote) hornea la vista previa en 0,15–0,5 s y todo en
  1,2–1,5 s; dibujar con la grilla suma ~1 ms por cuadro en media y ~0,5 ms en alta. Una casa de
  334 mallas (`gi.html?glb=…`): vista previa ~0,4–0,6 s (162 sondas), 1620 sondas en ~4,8 s, 5103
  en ~13 s; dibujar suma ~0,3–0,7 ms en media y nada medible en alta.

Para probarlo: `examples/gi.html` (una sala con una ventana, piso rojo y una pared verde, con el
sol en controles); `?glb=URL` carga un modelo propio.

## Ruptura: three ≥ 0.187

Desde la 0.10 el motor pide **three ≥ 0.187** (`peerDependencies`): la app tiene que subir three
(y el importmap, ver abajo). Lo que cambia:

- **Sombras:** `PCFSoftShadowMap` ya no existe en three; el motor usa `PCFShadowMap` con
  `shadow.radius` (el borde suave de siempre). Una app que tocaba `renderer.shadowMap.type` a mano
  tiene que pasar a `PCFShadowMap` o `VSMShadowMap`.
- **HDRI:** los `.hdr` se cargan con `HDRLoader` (three sacó `RGBELoader`).
- **Reloj:** el motor usa `THREE.Timer` en lugar de `THREE.Clock` (deprecado).
- **Render final:** three-gpu-pathtracer **0.0.28** justo y three-mesh-bvh **0.10.1**. La 0.0.28
  avisa en la consola que `WebGLPathTracer` está deprecado, usa un `THREE.Clock` y lee
  `iridescenceThicknessRange`: el motor filtra esos tres avisos mientras arma el render (solo
  esos; el resto pasa).
- Los rayos leen el shadow map como `DepthTexture` (comparación por hardware) y la iluminación
  global usa `LightProbeGridWebGL`: las dos cosas necesitan three 0.187.

## Estructura

```
src/
  index.js        createEngine: el estudio, el post-proceso, los modos y la API
  view.js         la cámara como valores planos: estado, orbitar, desplazar, acercar, límites (puro)
  gestures.js     qué hace cada gesto y cada tecla: esquemas three, cad, blender (puro)
  presets.js      los presets (puro: sin three)
  hdri.js         las opciones del entorno HDRI y el formato del archivo (puro)
  realism.js      opciones de ambient, cortes de las cascadas y formato de LUT (puro)
  cascades.js     la sombra del sol en cascadas (CSM) y el parche de los materiales
  lens.js         viñeta y grano
  godrays.js      las opciones de la luz volumétrica y cuándo se dibuja (puro)
  godrays-pass.js el pase de la luz volumétrica (port de three-good-godrays, licencia zlib)
  gi.js           las opciones de la iluminación global, la caja y la grilla de sondas (puro)
  probes.js       el horneado progresivo de la grilla de sondas (LightProbeGridWebGL)
  flags.js        las marcas de userData (noEdge, noAO, noRender, noGI, sky) (puro)
  edges.js        el contorno fino de geometría (profundidad + normales, 1px)
  pathtracer.js   el render final (three-gpu-pathtracer)
  help.js         help(): la ayuda de la API
  members.js      la tabla de help() (pura: una prueba la compara con la API)
examples/         una página para probarlo, godrays.html para la luz volumétrica, gi.html para la iluminación global, y examples/hdri/ con panoramas de prueba (CC0)
test/             las pruebas, en Node
```

## Usarlo, sin build

```html
<script type="importmap">
  {
    "imports": {
      "three": "https://cdn.jsdelivr.net/npm/three@0.187.0/build/three.module.js",
      "three/addons/": "https://cdn.jsdelivr.net/npm/three@0.187.0/examples/jsm/",
      "three/examples/jsm/": "https://cdn.jsdelivr.net/npm/three@0.187.0/examples/jsm/",
      "three-mesh-bvh": "https://cdn.jsdelivr.net/npm/three-mesh-bvh@0.10.1/build/index.module.js",
      "three-gpu-pathtracer": "https://cdn.jsdelivr.net/npm/three-gpu-pathtracer@0.0.28/build/index.module.js"
    }
  }
</script>
```

Las tres últimas entradas son solo para `render()`. three-gpu-pathtracer importa
`three/examples/jsm/…` (no `three/addons/`), por eso va esa entrada aparte.

**Versiones.** El motor pide three **≥ 0.187** (la grilla de sondas de `motor.gi`, el shadow map como
`DepthTexture` que leen los rayos, `HDRLoader`, `Timer`). Para `render()` va three-gpu-pathtracer
**0.0.28** justo: es la última con `WebGLPathTracer` (la 0.0.29 lo saca y deja solo el de WebGPU),
con three-mesh-bvh 0.10.1. La 0.0.28 avisa en la consola que `WebGLPathTracer` está deprecado, usa
un `THREE.Clock` y lee `iridescenceThicknessRange`: el motor calla esos tres avisos mientras arma el
render (y solo esos). Sigue numerando mal los grupos de una malla con varios materiales, así que el
motor la sigue partiendo en una malla por grupo.

## Lo que el motor hace por la app

| | |
|---|---|
| `userData.noEdge` | el objeto no sale en el contorno fino (piso, grilla, cotas, guías) |
| `userData.noAO` | el objeto no entra en la oclusión ambiental |
| `userData.noRender` | el objeto no sale en el render final |
| `userData.noGI` | las sondas de la iluminación global no lo ven (`motor.gi`) |
| `userData.sky` | el objeto es parte del cielo: entra en `motor.ambient({ source: 'sky' })` |
| `motor.content` | un grupo para lo de la app (o directo en `motor.scene`) |
| `motor.overlay` | una escena encima de todo y fuera del post-proceso: gizmos, manijas |
| `motor.onFrame(fn)` | algo que corre en cada cuadro (etiquetas CSS2D, animaciones) |
| `motor.onResize(fn)` | avisa cuando cambian los píxeles del visor (ventana o resolución): ahí se ajusta lo que la app dimensiona según el visor, como el reflejo de un espejo |
| `motor.hdri(fuente, opciones)` | un panorama HDRI (`.hdr`, `.exr`, imagen o `THREE.Texture`) que ilumina, se refleja y se ve de fondo, en el visor y en el render final; ver abajo |

En el render final no salen líneas, puntos, sprites, espejos (`Reflector`) ni mallas con material de
shader propio (el path tracer no los entiende: un espejo, ahí, es un material estándar con
`metalness: 1, roughness: 0`). Los espejos tampoco entran en las aristas, la oclusión ambiental ni los contornos de selección:
así cada uno cuesta un render extra por cuadro y no uno por pasada. La luz hemisférica no existe para el
path tracer: ese relleno lo da un entorno degradé (`preset.render.sky` / `ground`).

**Un lugar de fondo (HDRI).** `await motor.hdri('galpon.hdr', { rotation: 90, blur: 0.1 })` pone un
panorama equirectangular que ilumina y se refleja en los materiales (y entra al render final); con
`{ background: false }` solo ilumina. `motor.hdri({ rotation: 180 })` cambia las opciones del que está,
`motor.hdri(null)` vuelve al estudio. El piso y la grilla del estudio tapan el panorama:
`motor.show({ floor: false, grid: false })` los saca. En `examples/hdri/` hay cuatro de prueba.

## Pruebas

```
node --test
```

Lo que dibuja se prueba a ojo en `examples/index.html` (servido por HTTP: `python3 -m
http.server` en la raíz del repo y abrir `/examples/`).

## Contribuir

El motor es agnóstico: no entra la solución de una app, entra la herramienta que resuelve esa
clase de problema para cualquier app. Qué entra y cómo se evalúa un pedido está en
[`POLITICA.md`](POLITICA.md); cómo se contribuye, en [`CONTRIBUTING.md`](CONTRIBUTING.md).

## Licencia

MIT. `src/godrays-pass.js` es una versión alterada de three-good-godrays (zlib): ver
[`THIRD_PARTY.md`](THIRD_PARTY.md).
