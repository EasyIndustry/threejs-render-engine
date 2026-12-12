# Cambios

## 0.10.0-rc.2 (pre-release)

- Arreglo: al apagar las sombras en cascada, si otro parche (p. ej. una GI) se encadenó arriba en los materiales, ya no se le pisa: el de las cascadas queda inerte en la cadena.

## 0.10.0-rc.1 (pre-release)

Realismo, etapa 2: luz que rebota (iluminación global horneada) y three nuevo.

- **Ruptura: three ≥ 0.187** (`peerDependencies`), three-gpu-pathtracer 0.0.28 justo (la última
  con `WebGLPathTracer`) y three-mesh-bvh ≥ 0.10.1. `PCFShadowMap` con `shadow.radius` en lugar de
  `PCFSoftShadowMap` (que three sacó), `HDRLoader` en lugar de `RGBELoader`, `THREE.Timer` en
  lugar de `THREE.Clock`; los rayos leen el shadow map como `DepthTexture`. Los tres avisos que da
  la 0.0.28 del path tracer (deprecado, `Clock`, `iridescenceThicknessRange`) se filtran mientras
  arma el render, y solo esos. El importmap de los ejemplos y del README pasa a three 0.187.0.
- **Iluminación global horneada** (`motor.gi`): una grilla de sondas de luz (`LightProbeGridWebGL`
  de three, cargado a pedido) con rebotes y sangrado de color en los materiales con luz de three.
  `await motor.gi({ enabled, bounds, resolution, probes, bounces, intensity, ambient, environment,
  preview, budget, size, helper })`; `rebake: true` y `onProgress(fracción, estado)` van en la
  llamada; `motor.gi.rebake()`; `motor.gi(null)` la apaga y suelta lo horneado; `motor.gi()` da el
  estado (`{ …opciones, active, baking, stage, progress, baked, grid, box, previewMs, ms, look,
  reason }`).
- Horneado progresivo: `budget` sondas por cuadro (`'auto'` se ajusta para no bajar de ~30
  cuadros por segundo), primero una vista previa de ~200 sondas y después la grilla fina; mientras
  tanto queda la luz anterior. Un pedido nuevo corta al anterior.
- Con la grilla prendida la ambiente del preset (hemisférica y la sonda de `motor.ambient`) baja a
  `ambient` y el entorno a `environment` (0,1 de fábrica): la grilla ya tiene la luz del cielo.
- Anda con sombras en cascada (se arregla el trozo de shader del CSM de three r187, que traía un
  bloque viejo de la grilla y la dejaba sin efecto; el horneado estira las cascadas a toda la caja),
  HDRI, `motor.ambient`, rayos, ortográfica y clay (en clay hornea con el material de clay; al
  cambiar entre clay y render rehornea solo).
- `userData.noGI`: lo que las sondas no ven (también lo `noRender`, líneas, puntos, sprites y
  espejos).
- No se rehornea sola con `motor.tweak({ sun })` ni al mover objetos: la app llama a
  `gi.rebake()`. El render final (path tracing) no usa la grilla, un `ShaderMaterial` propio no la
  recibe y lo metálico (`metalness` 1) no tiene difuso que iluminar.
- `examples/gi.html`: una sala con ventana, piso rojo y pared verde, con el sol en controles
  (rehornea al soltar), rebotes, cantidad de sondas, cascadas, ortográfica y ms de GPU; `?glb=URL`
  carga un modelo propio. La sala usa `area` 450 para que la cámara de sombra del sol la cubra.
- Costo (RTX 3060, 1080p): la sala hornea en 1,2–1,5 s (1440 sondas) y suma ~1 ms por cuadro en
  media; una casa de 334 mallas, 1620 sondas en ~4,8 s, y suma ~0,3–0,7 ms.
- Evaluados y no implementados: `SunLight` de three (sol con cascadas ajustadas a la vista, en el
  renderer): se superpone con `quality({ cascades })` (CSM, que ya anda con la grilla y con los
  rayos); pasarse a él queda para cuando el CSM de `three/addons` deje de servir. `unwrapUVs`
  (desplegar UVs para lightmaps): un lightmap pide tocar la geometría de la app y hornear por
  objeto; la grilla de sondas da luz indirecta sin tocar nada, y alcanza para lo que el motor muestra.

## 0.9.0-rc.1 (pre-release)

Realismo, etapa 1: un look más fotográfico sin ruido, todo opcional y con el look de siempre por
defecto (ningún preset ni calidad de fábrica cambia).

- **Tone mapping como dato del preset:** `preset.toneMapping`: `'aces'` (el de siempre, el de los
  tres de fábrica), `'agx'`, `'neutral'`, `'linear'`, `'reinhard'`, `'cineon'` o `'none'`
  (`TONE_MAPPINGS`). `motor.tweak({ toneMapping: 'agx' })`. El render final usa el mismo.
- **Sombras del sol en cascada (CSM):** `motor.quality({ cascades: 2 | 3 | 4 })` (0 de fábrica:
  la sombra única). Cada cascada es un mapa de `shadowMapSize`: nítida cerca de la cámara y lejos,
  en una escena de cualquier tamaño (escala con `area`). Sigue al sol del preset en cada cuadro
  (un `tweak({ sun })` se ve enseguida) y a la cámara que dibuja, también en ortográfica. El motor
  parchea solo los materiales que reciben luz (los nuevos también, una sola vez; un
  `onBeforeCompile` propio se encadena y no comparte programa con otros) y los deja como estaban
  al apagarlas. Con cascadas, las sombras se dibujan una vez por cuadro y no una vez por pasada.
  En el render final vuelve el sol de una sola luz. Sin sombras (`show({ shadows: false })`) no
  hay cascadas.
- **Luz ambiente desde la escena:** `motor.ambient({ source, position, intensity, hemisphere,
  environment, environmentIntensity, every, size })` captura un cubo desde un punto, con solo el
  cielo (`source: 'sky'`: el fondo y lo marcado con `userData.sky`, o el `Sky` de three) o con
  todo (`'scene'`), y lo vuelve una `LightProbe` que reemplaza (`hemisphere: 0`) o se suma a la
  hemisférica; con `environment: true`, también el entorno que se refleja (un HDRI manda sobre él).
  `every: N` recaptura cada N segundos; cada llamada con opciones captura (una Promise);
  `ambient(null)` vuelve a la hemisférica. `LightProbeGenerator` se carga a pedido.
- **Efectos de cámara** (`preset.effects` y `motor.effects()`, apagados de fábrica): LUT (`.cube`
  / `.3dl` por URL, cargado a pedido, o una `Data3DTexture` de la app) con `lutIntensity`, viñeta,
  grano y profundidad de campo (`BokehPass`; `focus`: `'target'`, una distancia o un punto
  `[x, y, z]`; `aperture` relativa a la distancia de foco). Orden: escena → AO → contorno fino →
  DOF → bloom → selección → tone mapping → LUT → viñeta y grano. Si el LUT no carga, queda el que
  había y la Promise se rechaza.
- `pathTrace` acepta `prepare()` (lo usa el motor para cambiar las cascadas por el sol).
- **Para la etapa siguiente (three nuevo):** el motor usa `PCFSoftShadowMap`, que three **depreca
  en r186**; al subir de versión hay que pasar a `PCFShadowMap` (con `shadow.radius`) o
  `VSMShadowMap`. Y el CSM de `three/addons` cambia en las versiones nuevas (`CSMShadowNode` para
  WebGPU): revisar `src/cascades.js`.
- Limitaciones: el render final no lleva LUT, viñeta, grano ni DOF (es la imagen del path tracer),
  ni la luz ambiente capturada (usa el HDRI o el degradé del preset). La captura de ambient lee
  la GPU (unos ms): con `every` chico se nota en una placa lenta.
- **Luz volumétrica** (`motor.godrays`): rayos de luz del sol en el aire, cortados por las sombras.
  Port de three-good-godrays 0.12.2 al EffectComposer de three (sin `postprocessing`): un raymarch
  por píxel contra el shadow map, a media resolución, un blur bilateral y un compuesto que sube los
  rayos respetando los bordes de profundidad. Va justo después de la escena; apagado no cuesta nada.
- Sección `godrays` nueva en los presets: `null` en studio, warm y dark (**no cambia su look**).
  Un preset propio la prende con `{ godrays: { density, maxDensity, distanceAttenuation, color,
  edgeStrength, edgeRadius, blur } }` (lo que no dice sale de los valores por defecto).
  `color: null` sigue al color y la intensidad del sol.
- Ajustes de calidad nuevos: `godrays` (baja false, media y alta true), `godraysSteps` (24, 40,
  60) y `godraysResolution` (0.25, 0.5, 0.5). Una calidad guardada de antes sigue andando (lo que
  no trae sale de su base).
- `godrays({ light })`: otra `DirectionalLight` o `PointLight` con sombra en lugar del sol (para
  sombras en cascada u otra luz de la app).
- Solo en el modo `render` y con sombras; el render final (path tracing) no tiene rayos.
- Con sombras en cascada, los rayos usan solos la cascada más grande (el sol de siempre deja de actualizar su sombra).
- `examples/godrays.html`: una sala con ventanas, techo y columnas, con el sol a contraluz.
- `THIRD_PARTY.md` con la licencia zlib de three-good-godrays.

## 0.8.0-rc.2 (pre-release)

- Arreglo en táctil: con `touch: { 1: null, 2: 'pan-zoom' }` (un dedo para la app, dos para la
  cámara) el pellizco nunca llegaba, porque el primer dedo no se anotaba y el segundo se tomaba
  como primero. Ahora cada dedo se anota aunque su gesto sea de la app, así dos dedos desplazan y
  acercan igual que siempre.

## 0.8.0-rc.1 (pre-release)

- **Entorno HDRI** (`motor.hdri`, #11): un panorama equirectangular que ilumina, se refleja en los
  materiales y se ve de fondo, en el visor y en el render final.
  `await motor.hdri('galpon.hdr', { background, intensity, blur, rotation })`: la fuente es una URL
  (`.hdr`, `.exr` o una imagen equirectangular común; el formato sale de la extensión, o se pide con
  `type`) o una `THREE.Texture` que la app ya tiene (el motor no la suelta). `background` (true) lo
  dibuja de fondo; `intensity` (1) es cuánto ilumina y brilla; `blur` (de 0 a 1) desenfoca el fondo;
  `rotation` gira el panorama, en grados alrededor de Y. `motor.hdri({ rotation: 90 })` cambia solo
  las opciones del que está, `motor.hdri(null)` vuelve al entorno de estudio y `motor.hdri()` dice
  cómo está (`{ active, source, background, intensity, blur, rotation }`).
- Los cargadores (`RGBELoader`, `EXRLoader`) vienen de `three/addons/`, que ya está en el importmap,
  y se piden recién al cargar un HDRI: sin dependencias nuevas. Si la carga falla, queda el entorno
  que había (la Promise se rechaza); un pedido nuevo cancela al que todavía está cargando.
- Con un HDRI de fondo no se dibujan el cielo ni la niebla del estudio, y el fondo se ve solo en los
  modos `render` y `clay` (como el piso). **El piso y la grilla del estudio tapan el panorama**:
  la app decide si los saca (`motor.show({ floor: false, grid: false })`).
- `render()` usa el HDRI como entorno (con su rotación, intensidad y fondo) en lugar del degradé
  `preset.render.sky` / `ground`. Sin HDRI todo se ve exactamente igual que en 0.7.0, y
  `preset.environment.intensity` sigue mandando sobre el entorno de estudio.
- Ejemplos: `examples/hdri/` trae cuatro panoramas de 1K (galpón, taller de carpintería, pasaje con
  plantas y jardín; CC0, de Poly Haven) y `examples/index.html` un selector con giro y desenfoque.
  Los `.hdr` no van en el paquete de npm, solo en el repo.

## 0.7.0

- **La cámara, con valores planos** (`motor.view`, #5): la app la mueve sin importar three.
  `view.get()` devuelve `{ position, target, up, fov, projection, zoom }`, que viaja por JSON;
  `view.set(estado)` es exacto (lo que no se pasa queda como está). Comandos relativos:
  `orbit(dYaw, dPitch, { around })`, `pan(dx, dy, { unit: 'px' | 'world' })`,
  `zoom(factor, { at })` (el punto bajo `at` queda quieto: zoom al cursor), `dolly(distancia)` y
  `lookAt(punto)`. Todos aceptan `{ animate: true | { duration, easing } }` y devuelven una
  Promise (true si llegó, false si otro comando o el usuario la cortó); un comando nuevo corta
  la animación en curso sin salto, y los relativos se suman a donde iba.
  `view.limits({ minDistance, maxDistance, minPitch, maxPitch, floor })` vale para el mouse, los
  comandos y las animaciones. `view.onChange`, `onStart` y `onEnd` (este, con la inercia ya
  terminada). La matemática es pura (`src/view.js`) y está probada en Node.
- Justo arriba o justo abajo la vista es exacta: `up` dice hacia dónde queda la pantalla, sin un
  `0.0001` escondido, y orbitar desde ahí (con un comando o con el mouse) no la hace girar.
- Sección `camera` nueva en los presets: `{ duration, easing, damping, margin }`: cuánto dura una
  animación, con qué easing, la inercia al soltar (0.12, como tenían los OrbitControls; 0, sin
  inercia) y el aire del encuadre. Un preset propio que no la tiene la toma de `studio`.
- **Vistas con nombre y encuadre por caja** (#6). `VIEWS` (también `motor.VIEWS`): front, back,
  right, left, top, bottom e iso, cada una `{ dir, up }`; arriba y abajo con su propio `up`.
  `view.go(vista, { fit, margin, animate })` va a una vista y encuadra (`fit`: una caja
  `{ min, max }` de arrays, unos objetos, por defecto todo el contenido; `false`: sin encuadrar).
  Una vista propia (una esquina, un ViewCube) es un `{ dir, up }`. `view.fit(caja | objetos)`
  encuadra sin cambiar de dirección.
- **Arreglo:** el encuadre usaba solo el fov vertical y una esfera de la diagonal: en una ventana
  más alta que ancha (un teléfono parado) cortaba los costados. Ahora usa el fov que limita y los
  8 vértices de la caja, con un margen (`preset.camera.margin`, 1.15). `frame(objects)` es
  `view.fit(objects)`: el encuadre queda más justo que antes. Sin objetos, encuadra las mallas
  visibles sin el estudio ni lo marcado con `userData.noRender` (guías, cotas).
- **Perspectiva y ortográfica** (#7): `view.projection('orthographic' | 'perspective')`, y
  `view.go('front', { projection: 'orthographic' })` en un paso (cambia al llegar). El cambio no
  salta: en ortográfica media pantalla de alto mide `distancia · tan(fov / 2)` en el plano del
  objetivo, igual que en perspectiva, así que acercar, desplazar y encuadrar son la misma cuenta
  (en ortográfica, acercar achica esa distancia). La cámara ortográfica se para lejos, para no
  cortar lo que queda entre ella y el objetivo, y la niebla se corre lo mismo. Siguen andando el
  AO, el contorno fino, la selección, el overlay, `snapshot()`, `onResize` y `render()` (el path
  tracer hace ortográfica). `get().zoom` queda en 1: el motor acerca con la distancia.
- **La entrada del usuario es del motor** (#8): mouse, touch y teclado pasan por los mismos
  comandos, así que los límites, el polo exacto y la ortográfica valen igual con el mouse.
  `view.input({ scheme, zoomToCursor, orbitAround, keyboard })`: esquemas de gestos `three` (el
  de antes, por defecto), `cad` (medio orbita, Shift + medio desplaza; el izquierdo y el derecho
  quedan para la app), `blender`, o una tabla propia (`SCHEMES` dice la forma); en todos, un dedo
  orbita y dos desplazan y pellizcan. `zoomToCursor`: la rueda acerca hacia el cursor.
  `orbitAround`: alrededor del objetivo, de lo que está bajo el cursor (`'cursor'`) o de lo
  seleccionado. `keyboard`: apagado por defecto (ningún listener); `true` usa `KEYS` (flechas
  orbitan, Shift + flechas desplazan, + y −, el numpad a las vistas como en Blender), con el
  foco en el visor; o una tabla propia. Encuadrar con F queda en la app.
- **Entrada directa** (#8): `view.drive({ orbit, pan, zoom })` con velocidades por segundo (un
  joystick, una SpaceMouse, un botón mantenido; `drive(null)` frena) y `view.nudge()` de un paso.
  La app lee el dispositivo; el motor no.
- **Quién se queda con el puntero** (#9): `view.claim(e => 'app' | 'camera')` se consulta antes de
  cada gesto (si dice `'app'`, el gesto entero es de la app; si tira un error, de la cámara), y
  `view.suspend(nombre)` bloquea la cámara con conteo hasta soltar (`view.suspended` dice
  quién). Suspender a mitad de un gesto lo termina limpio. La app ya no necesita registrar
  listeners en captura ni conocer el orden de los de three.
- **De la pantalla al mundo** (#10): `view.ray([x, y])` (el rayo por un píxel del visor, para
  elegir con el puntero), `view.project(punto)` (`[x, y, depth]` en píxeles, para etiquetas
  HTML) y `view.worldPerPixel(punto)` (para manijas de tamaño constante: en ortográfica es la
  misma en todos lados). Siempre con la cámara que dibuja: la app no guarda una cámara.
- **Ruptura:** sin OrbitControls. `motor.controls` es lo que queda de ellos: `target` (cambiarlo y
  llamar a `update()`), `enabled` (false bloquea como `view.suspend`) y `update()`. Lo demás
  (`mouseButtons`, `minDistance`, `addEventListener`, …) pasa a `view.input()`, `view.limits()`
  y `view.onStart` / `onEnd` / `onChange`. `{ controls: false }` sigue siendo sin ninguna
  entrada del motor.
- **Ruptura:** `motor.camera` ahora es la cámara que dibuja: la `PerspectiveCamera`, o la
  `OrthographicCamera` en ortográfica. Una app que guardó `motor.camera` en una variable sigue
  teniendo la de perspectiva; mejor leerla cada vez, o usar `motor.view`.

## 0.6.0

- `render()` ya no falla si la escena tiene un espejo (`Reflector` de three) o una malla con material
  de shader propio (`ShaderMaterial`, `RawShaderMaterial`): el path tracer no los entiende y quedan
  afuera de la imagen, como las líneas y los sprites (#1).
- La oclusión ambiental esconde lo marcado con `userData.noAO`, y los espejos se dejan afuera solos
  de las pasadas auxiliares (AO, aristas y contornos de selección): cada pasada que vuelve a dibujar
  la escena disparaba otra vez el reflejo (en calidad alta con una selección con detalle, 4 por
  cuadro); ahora es uno (#2).
- `motor.onResize(fn)`: avisa cuando cambian los píxeles del visor (la ventana, el contenedor o la
  resolución, también la automática) con `{ width, height, pixelRatio, drawingWidth, drawingHeight }`,
  para ajustar lo que la app dimensiona según el visor, como el render target de un espejo (#3).

## 0.5.0

- **Calidad, como en un juego** (`src/quality.js`): lo que cuesta GPU va aparte de la apariencia.
  `motor.quality('baja' | 'media' | 'alta')` cambia antialiasing (0/4/8), tamaño de las sombras
  (1024/2048/4096), oclusión ambiental, bloom, muestras del render final y la pista de texturas
  SD/HD para la app. Un ajuste suelto (`motor.quality({ antialias: 8 })`, `motor.ao({ enabled })`,
  `motor.bloom({ enabled })`) la vuelve `'personalizada'`; `motor.quality()` la devuelve como objeto
  plano para guardarla y restaurarla. `motor.suggestQuality()` la sugiere según la placa, y
  `motor.onQualityChange(fn)` avisa (la app cambia sus texturas). La resolución sigue aparte.
- **Ruptura**: salen del preset de apariencia `sun.shadowMapSize`, `bloom.enabled`, `ao.enabled`,
  `ao.samples` y `render.samples` (son de la calidad), y la opción `antialias` de `createEngine`
  (va `quality`). `bloom()` y `ao()` siguen aceptando `enabled`.
- `render()`: en imágenes chicas hace varias muestras por cuadro (hasta 16): un render de 200×150
  a 512 muestras pasó de 35 s a 6 s. En grandes, una por cuadro, como antes.

## 0.4.0

- Oclusión ambiental (`GTAOPass`): rincones, uniones y el contacto con el piso se oscurecen
  donde casi no llega la luz del ambiente. Sección `ao` en los presets (apagada por defecto) y
  `motor.ao({ enabled, radius, intensity, samples })`; el radio va en fracción de `area`, como
  las sombras (0.03 de un taller de 250 cm son 7,5 cm). Va justo después de la escena, antes de
  los contornos y del bloom.

## 0.3.0

- Bloom (`UnrealBloomPass`): lo que pasa de `threshold` en lineal (un emisivo con intensidad
  mayor que 1, un reflejo fuerte) se derrama alrededor. Sección `bloom` en los presets (apagado
  por defecto) y `motor.bloom({ enabled, strength, radius, threshold })`. Va antes de los
  contornos, para que la selección no brille.

## 0.2.1

- `resolution('auto')` no oscila: con vsync no se puede medir cuánto margen sobra, solo si se
  llega o no, así que subía hasta pasarse, bajaba y otra vez. Ahora, al bajar, calcula la
  escala que llega justo y no la pasa por un rato (`memory`, unos 10 s); si una prueba de subir
  falla, la próxima espera el doble (hasta 8 veces). Umbrales más ajustados: baja si el cuadro
  pasa el presupuesto en más de 10 %, considera estable hasta 4 %.

## 0.2.0

- `resolution(value, { min, max, fps })`: con cuántos píxeles se dibuja el visor, en vivo. Un
  número es la escala respecto de la resolución nativa (0.5: la mitad de ancho y de alto); el
  navegador estira la imagen a la ventana. `'auto'` la ajusta sola según lo que tarda cada
  cuadro (percentil 75 de 30 cuadros; baja rápido, sube despacio), entre `min` y `max`. También
  como opción de `createEngine({ resolution })`. El control está en `src/resolution.js` (puro,
  con pruebas). No toca `render()`.
- Arreglo: el contorno fino multiplicaba dos veces por el pixelRatio al cambiar de tamaño (el
  EffectComposer ya le pasa los píxeles reales). Con pixelRatio 1 no se notaba.

## 0.1.3

- `gpu({ print })`: en qué placa se dibuja — nombre, fabricante y tipo (`discrete`,
  `integrated`, `software` o `unknown`), tamaño del buffer, pixelRatio y MSAA usado y posible.
  Lo imprime en la consola con un aviso si es integrada o por software. La clasificación por
  nombre está en `src/gpu.js` (pura, con prueba). Elegir la placa no se puede desde una
  página: `powerPreference: 'high-performance'` es un pedido que el navegador y el sistema
  pueden ignorar.

## 0.1.2

- Antialiasing en el visor: el post-proceso dibuja a un render target con MSAA
  (`createEngine(…, { antialias: 4 })`, 0 lo apaga). Sin eso los bordes quedaban dentados,
  porque las texturas intermedias del composer no tienen el antialiasing del canvas.
- Los modos de vista (clay, wireframe, normals, matcap) cambian el material solo de las mallas
  de la app, cuadro a cuadro: antes pisaban también la grilla (líneas oscuras y gruesas) y el
  fondo (una franja negra donde iba el cielo).

## 0.1.1

- `render()`: las mallas con varios materiales salen bien. three-gpu-pathtracer 0.0.23 numera
  los grupos de la escena junta por malla pero despliega los arrays de materiales, así que una
  malla con varios materiales corría los índices de las siguientes (una pieza tomaba el
  material de otra, el piso la madera de la tapa). Durante el render, cada una se parte en una
  malla por grupo, con un solo material, y después se restaura.
- El ejemplo tiene una malla con un material por cara, que reproduce el caso.

## 0.1.0

Primera versión, a partir del render de carpinteria-online.

- `createEngine(container, { preset, area, fov, controls, pixelRatio })`: renderer, escena,
  cámara, OrbitControls y el estudio (luz hemisférica, sol con sombras, entorno, piso, grilla,
  niebla), todo escalado con `area`.
- Presets `studio`, `warm` y `dark`; `setPreset`, `tweak`, `definePreset` y `{ extends }`.
- `show({ grid, floor, sky, fog, shadows })`: prender y apagar partes del estudio. Cielo
  degradé como fondo.
- `select(objects, { detail })`: contorno de selección (OutlinePass con blending para color
  premultiplicado) y, con `detail`, una línea fina por objeto.
- `edges({ … })`: contorno fino de geometría (profundidad + normales, 1px, color del material
  oscurecido). Respeta `userData.noEdge`.
- Modos de vista: `render`, `clay`, `wireframe`, `normals`, `matcap`.
- `frame()`, `snapshot()`, `onFrame()`, `overlay` (gizmos fuera del post-proceso), `dispose()`.
- `render({ samples, width, height, bounces, camera, onProgress, signal })`: path tracing con
  three-gpu-pathtracer (cargado a pedido) a un PNG. Respeta `userData.noRender`.
- `help()`, con una prueba que exige que la tabla y la API coincidan.
