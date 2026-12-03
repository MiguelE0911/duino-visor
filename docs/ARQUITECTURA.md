# Arquitectura de DuinoVisor

## Capas

```
ui  ──►  hardware  ──►  dominio
 │                        ▲
 └──►  almacenamiento  ───┘
```

| Capa | Puede importar | No puede usar | Qué contiene |
| --- | --- | --- | --- |
| `dominio` | solo `dominio` | Tkinter, `serial`, archivos, hilos | Reglas puras: qué es un LED válido, qué orden se envía, cómo se comporta el Arduino en cada milisegundo |
| `hardware` | `dominio` | Tkinter | Hablar con la placa (real o simulada) |
| `almacenamiento` | `dominio` | Tkinter, `serial` | Leer y escribir archivos del usuario |
| `ui` | todas | — | La ventana |

`tests/test_arquitectura.py` comprueba estas reglas leyendo los `import` de cada módulo. Si falla, la
dependencia va al revés: mueve el código a la capa correcta en lugar de añadir una excepción.

## Catálogo de componentes

`dominio/placa.py` es la **única lista** de lo que hay conectado: `LEDS` (letra, nombre, pin, color real y
posición en el semáforo) y el sensor `DHT`. Nada más en Python escribe las letras R/G/Y por su cuenta:
`leds.COLORES`, los nombres de la ventana, el orden del semáforo, los colores del tema, los pines de la
protoboard, el simulador y las escenas se derivan de ella. Las tablas de datos que nombran LEDs concretos
(los pasos de `secuencias.SECUENCIAS` y `termometro.LUZ_DE_ZONA`) usan su letra, y lo que no nombran queda
apagado.

El `firmware/` (sketch) es la otra mitad del contrato: `dominio/protocolo.py`, `secuencias.py`,
`termometro.py`, `leds.brillo_en` y `placa.py` deben coincidir con él (`leds[]`, `PIN_DHT`, `ZONAS_TERMO` y las
tablas `SEQ_*`, cuyas columnas siguen el orden de `leds[]`). `tests/firmware/test_contrato.py` compara esas
tablas leyendo el `.ino`, sin compilar; `tests/firmware/test_sketch.py` lo compila con g++ y compara su salida
con el dominio milisegundo a milisegundo.

## Placas y subida del sketch

`dominio/placas.py` lista las placas admitidas (`PLACAS`: id, nombre, `fqbn` y núcleo de arduino-cli, y pistas para
reconocerlas por la descripción USB). `hardware/subida.py` arma los comandos de `arduino-cli` y los ejecuta en un
proceso aparte, entregando cada línea de salida; `hardware/enlace.describir_puertos()` da los puertos con su
descripción. Para **añadir una placa**: una entrada en `PLACAS` (comprueba que los pines de `placa.py` tienen PWM
en ella; `tests/dominio/test_placas.py` lo comprueba para las actuales).

## La ventana: `App` y sus mixins

`ui/app.py` define `App`, que hereda de un mixin por cada responsabilidad. Todos comparten `self`
(las variables de Tk, `enlace`, `aplicado`, ...), así que cada módulo se lee por separado pero funcionan
como una sola clase.

| Módulo | Responsabilidad |
| --- | --- |
| `app.py` | Crea el estado y las variables, arma la ventana, `al_cambiar`, el bucle `_ciclo` y `_recibir` |
| `vistas/cabecera.py` | Título, estado de conexión, pestañas, «Aplicar» y menú |
| `vistas/luces.py` | Semáforo o protoboard, editor del LED elegido y animaciones |
| `vistas/clima.py` | Medidor y barras o termómetro y gota, avisos, semáforo térmico, gráfica y franja de alarma |
| `vistas/terminal.py` | Pestaña «Terminal»: consola, lista de puertos, placa elegida y panel de subida |
| `vistas/detalles.py` | Registro de comunicación (también se ve en la Terminal) |
| `vistas/configuracion.py` | Pestaña Configuración (conexión, sensor, apariencia, cada ajuste con su explicación), preferencias y cambio de tema (reconstruye la ventana) |
| `vistas/acerca.py` | Ventana «Acerca de» |
| `controladores/conexion.py` | Buscar la placa, conectar y desconectar (en hilos, vía `cola_ui`) |
| `controladores/envio.py` | Leer la ventana, armar los pasos y enviarlos uno a uno esperando OK/ERR |
| `controladores/cambios.py` | Qué muestra la barra de cambios sin aplicar (base, envío, aplicado, fallo) |
| `controladores/espejo.py` | Lo que el Arduino está haciendo, calculado desde lo confirmado, y la ficha del componente elegido |
| `fichas.py` | Textos de las fichas de la protoboard: LEDs, sensor y módulos (sin Tkinter; se prueban solos) |
| `widgets/protoboard.py` | El lienzo de la protoboard: zoom, arrastre, teclado, paso del ratón, barra de herramientas y animación |
| `widgets/dibujo_placa.py` | Cómo se dibuja cada pieza (placa, protoboard, cables, resistencias, LEDs, DHT11, LCD, matriz y bocina) y lo que ocupa cada módulo (`CAJAS_MODULOS`) |
| `widgets/ficha.py` | La tarjeta flotante de la ficha |
| `widgets/geometria.py` | Cuentas sin Tkinter: curvas de los cables, degradados, encaje, zoom y vista previa |
| `widgets/raster.py` | Pintar con Pillow: adaptador con la API del Canvas, mesa, LEDs con resplandor y cables resaltados |
| `widgets/avisos.py` | El aviso flotante de cambios sin aplicar (una ventanita sin bordes que sigue a la principal) |
| `controladores/secuencias.py` | Iniciar, pausar, seguir y detener animaciones |
| `controladores/archivos.py` | Escenas y CSV (diálogos de archivo) |
| `controladores/sensor.py` | Historial de lecturas y alarmas |
| `controladores/terminal.py` | Comandos a mano y subir el sketch (hilo + `cola_ui`) |

Regla práctica: si un método crea widgets va en `vistas/`; si decide qué hacer, en `controladores/`; si
la decisión no necesita la ventana para nada, en `dominio/`.

## Recorrido de una orden

1. El usuario cambia algo → una variable de Tk → `App.al_cambiar` marca «cambios sin aplicar».
2. «Aplicar» → `EnvioMixin.aplicar` → `dominio.protocolo.plan` calcula los pasos.
3. Cada paso sale por `hardware.enlace.Enlace` y espera respuesta (`SIN_RESPUESTA_MS`, un reintento).
4. `App._recibir` interpreta la línea con `dominio.protocolo.interpretar`; con `OK`,
   `EspejoMixin._confirmado` actualiza `aplicado` y el espejo.
5. `App._ciclo` pinta el semáforo, la protoboard y los chips con `EspejoMixin._brillos_espejo`.

## Dónde va cada cosa al ampliar

| Quiero añadir… | Pasos |
| --- | --- |
| Un LED nuevo | Una entrada en `LEDS` de `dominio/placa.py`, la misma línea en `leds[]` del sketch (pin con PWM) y en `LEDS` de `movil/js/catalogo.js`. El resto se adapta solo; ver «Añadir un LED» en el README |
| Una animación nueva | `SECUENCIAS` y `NOMBRES_SEQ` en `dominio/secuencias.py` (pasos `(ms, {LED: brillo})`), la misma tabla en el sketch (una columna por LED, en el orden de `leds[]`) y en `movil/js/catalogo.js`. La ventana, el celular y los simuladores la muestran solos |
| Un modo de LED nuevo | `MODOS`, `errores` y `brillo_en` en `dominio/leds.py`; `comando_led` en `dominio/protocolo.py`; el sketch; el simulador; la etiqueta en `ui/constantes.MODOS` y sus controles en `vistas/luces.py` |
| Una orden nueva del protocolo | Función `comando_*` / `Paso` en `dominio/protocolo.py` (y `confirmar` si cambia el estado), el sketch y el simulador |
| Un sensor nuevo | Su lectura en `dominio/protocolo.interpretar`, su `Sensor` en `SENSORES` de `dominio/placa.py` (con su `descripcion` para la ficha), el simulador, su dibujo en `widgets/protoboard.py` con la etiqueta `sel_<id>`, y una vista o tarjeta en `ui/vistas/` |
| Un módulo nuevo (LCD, matriz, bocina…) | Su `Modulo` en `MODULOS` de `dominio/placa.py` (tipo, pines de la cabecera, `descripcion` y color), su dibujo y su caja en `widgets/dibujo_placa.py` (`CAJAS_MODULOS`), sus textos en `_MODULOS` de `ui/fichas.py` y, si el tipo es nuevo, su icono en `widgets/ficha.py`. La protoboard le da clic, halo, anillo, pines resaltados y ficha sola |
| Un ajuste nuevo | Su fila con `_fila_ajuste` (título, explicación y control) en `vistas/configuracion.py`; si se recuerda, su clave y valor por defecto en `almacenamiento/preferencias.POR_DEFECTO` |
| Una pestaña o panel nuevo | Un mixin en `ui/vistas/` (y otro en `ui/controladores/` si tiene lógica), añadido a la lista de bases de `App` |
| Un widget nuevo | En el módulo de su familia dentro de `ui/widgets/` (o uno nuevo), heredando de `base.Lienzo` |
| Un formato de archivo nuevo | Un módulo en `almacenamiento/` y su acción en `ui/controladores/archivos.py` |
| Una capa nueva | Su carpeta en `duinovisor/`, sus reglas en `PERMITIDAS` de `tests/test_arquitectura.py` y en esta página |

Cada cambio en `dominio/` lleva su prueba en `tests/dominio/`, y si toca el contrato con la placa, también
en `tests/firmware/`.

## Dibujar con Tkinter sin que se trabe

Tk repinta de una vez **el rectángulo que abarca todo lo que cambió** desde el último repintado. Si en un
fotograma cambian un LED a la izquierda y la ficha abajo a la derecha, se repinta casi todo el lienzo, y el coste
crece con el número de elementos (con ~2000 elementos vectoriales, ~55 ms: más que el ciclo de 50 ms).

Por eso la vista protoboard tiene dos capas:

- **Lo fijo es una imagen** pintada con Pillow (`widgets/raster.py`): mesa, placa, protoboard, cables y
  resistencias. `LienzoImagen` imita la parte de la API del Canvas que usa `dibujo_placa`, así las mismas funciones
  dibujan en la imagen o, si no hay Pillow, en el lienzo. Se pinta al doble de tamaño y se reduce (antialiasing);
  las letras se escriben después, ya reducida. Con la imagen, repintar todo cuesta ~5 ms.
- **Lo vivo son pocos elementos**: los LEDs (una imagen por nivel de brillo, en caché), anillos, halos, la barra de
  herramientas y la ficha. Se cambian con `itemconfigure`, sin redibujar la escena.

Reglas: no hacer `tag_raise`/`tag_lower` de capas grandes en cada fotograma; con zoom o desplazamiento, redibujar
solo la escena (`_redibujar_escena`); y para algo que dependa de lo que hay bajo el ratón, buscarlo por geometría
(`_componente_en`) y no por las etiquetas de los elementos, que en la imagen no existen. Para medir, pon la pantalla
al 125 % o 150 %: es donde se nota.

## La app del celular (`movil/`)

Una página web con **Web Bluetooth** (HTML, CSS y JavaScript sin framework ni compilación) que habla con la
placa por BLE con **las mismas órdenes de texto** que el escritorio. No comparte código con Python, pero sí el
contrato: `tests/firmware/` comprueba que sus tablas y su placa simulada coinciden con el sketch.

```
app.js ──► envio.js ──► protocolo.js ──► catalogo.js
   │                         ▲
   ├──► vistas/luces.js ──► luces.js         (pantalla Luces y qué cambia cada gesto)
   │        └──► vistas/semaforo.js          (semáforo 3D en SVG)
   ├──► vistas/ajustes.js, tema.js           (pantalla Ajustes: tema y color de acento)
   ├──► vistas/clima.js ──► clima.js         (pantalla Clima: avisos, frecuencia, zona, gráfica, CSV)
   ├──► vistas/placa.js ──► placa.js         (pantalla Placa: bocina, matriz, LCD; la terminal está en index.html)
   ├──► preferencias.js                      (lo que se recuerda en el celular)
   ├──► sw.js ──► fuera-de-linea.js          (service worker: abrir sin internet)
   ├──► transporte.js ──► lineas.js          (Bluetooth: el único módulo que lo toca)
   └──► simulador.js  ──► automatismos.js    (modo demo, con la misma interfaz que transporte.js)
```

| Módulo | Qué hace | ¿Toca el navegador? |
| --- | --- | --- |
| `catalogo.js` | LEDs, UUID BLE, límites, animaciones, zonas del semáforo térmico y ritmos (espejo de `dominio/` y del sketch) | No |
| `protocolo.js` | Armar órdenes, interpretar respuestas, leer `STATUS`, brillo en cada instante, textos de resumen | No |
| `luces.js` | Qué configuración resulta de cada gesto (interruptor, modo, brillo, ritmo; completa tiempos válidos porque `STATUS` da 0 en los que el modo no usa), «todas a la vez» y cómo queda la placa tras una orden `SEQ` (`trasOrdenSeq`) | No |
| `automatismos.js` | Animaciones (`SecuenciaLocal`), melodías (`MusicaLocal`: qué luz enciende cada nota y cuándo acaba, como `actualizarMusica()` del sketch) y zonas del semáforo térmico | No |
| `placa.js` | Lo que se sabe de la bocina, la matriz y la LCD (`null` = no se sabe: `STATUS` no lo dice), qué deja cada orden aceptada (`anotarPlaca`), qué órdenes cortan la música y el valor de − / + partiendo del de fábrica | No |
| `lineas.js` | Partir una orden en paquetes de 20 bytes y rearmar las líneas que llegan | No |
| `envio.js` | Una orden a la vez, espera su `OK`/`ERR`/`PONG`, un reintento; recoge las líneas `STATE`; avisa de cada orden aceptada (`alAceptar`) | No |
| `simulador.js` | `PlacaSimulada` (responde como el sketch) y `TransporteDemo` | No |
| `transporte.js` | Web Bluetooth: elegir la placa, notificaciones, escribir en trozos, reconectar con esperas crecientes | Sí |
| `vistas/luces.js` | Crea y pinta la pantalla Luces: «Tus luces» (semáforo, qué las controla, encender/apagar todas), tarjeta por LED (interruptor, modo, brillo, ritmo) y animaciones (velocidad de `VELOCIDADES_MOVIL`, sin acelerar; pausa) | Sí |
| `vistas/semaforo.js` | Semáforo 3D en SVG con la geometría de `SemaforoVirtual` del escritorio; cada luz es un botón y su brillo, la variable CSS `--nivel` | Sí |
| `vistas/ajustes.js` | Tarjeta «Apariencia» de Ajustes: tema y muestras de acento (la conexión y «Acerca de» están en `index.html`) | Sí |
| `tema.js` | Paletas y acentos (espejo de `ui/tema.py`, comprobado por `test_contrato.py`), «auto» según el sistema y las variables CSS que pone `app.js` en `<html>` | No |
| `clima.js` | `Alarma` (espejo de `dominio/alarmas.py`), frecuencia deducida de las lecturas (`periodoEstimado`), zona del semáforo térmico según `STATUS` (`zonaDeLeds`), puntos de la gráfica y contorno de la gota (espejo de `grafica.py` e `indicadores.py`) y CSV (mismo formato que `exportar.py`) | No |
| `fuera-de-linea.js` | `VERSION` y `ARCHIVOS`: lo que guarda el service worker (las pruebas exigen que esté cada archivo de `js/`, `css/` e `iconos/`) | No |
| `sw.js` (fuera de `js/`) | Service worker de tipo módulo: guarda `ARCHIVOS` al instalarse; luego «primero la red» (`cache: "no-cache"`, límite de 4 s) y, sin red, lo guardado | Sí (es el worker) |
| `preferencias.js` | Semáforo térmico y avisos en `localStorage`; como `almacenamiento/preferencias.py`, solo acepta valores del tipo por defecto y nunca lanza | No (el almacén se pasa) |
| `vistas/comunes.js` | Crear elementos y SVG, segmentados, interruptores y botones − / + | Sí |
| `vistas/clima.js` | Crea y pinta la pantalla Clima: termómetro y gota (SVG), gráfica, frecuencia (`PERIODOS_MOVIL`), semáforo, avisos y CSV | Sí |
| `vistas/placa.js` | Crea y pinta la pantalla Placa: bocina (sonido, volumen, melodías), matriz (encendida, brillo, giro) y LCD (probar, mapa); «—» y «Enviando…» | Sí |
| `app.js` | Conexión, estado de la placa, acciones de Luces, Clima y Placa, avisos, terminal y órdenes a mano | Sí |

- **Instalable y sin internet:** `manifest.json` (rutas relativas: sirve en `/duino-visor/` de GitHub Pages y en
  `localhost`) e íconos PNG generados desde los SVG (`pruebas/herramientas/iconos.mjs`, con Edge o Chrome sin
  ventana). `app.js` registra `sw.js` y muestra «Instalar en este dispositivo» cuando el navegador lo ofrece
  (`beforeinstallprompt`). «Primero la red» evita que quede una versión vieja; el límite de 4 s evita esperar a una
  red muy lenta. Instalada, abre y controla la placa sin internet, porque el Bluetooth no lo necesita.
- **Transporte intercambiable:** `TransporteBle` y `TransporteDemo` tienen la misma interfaz (`conectar`,
  `escribir`, `desconectar`, `alLinea`, `alEstado`). Para una app nativa bastaría otro transporte.
- **Al conectar** se envía `PING` (¿es nuestra placa?) y `STATUS`; luego `STATUS` cada 5 s mientras la página
  está visible, porque el escritorio puede cambiar la placa por USB. La app **no** reinicia la placa al
  conectarse (a diferencia del escritorio, que envía `TERMO OFF`).
- **Luces:** cada gesto se envía al momento (sin «Aplicar»). Mientras espera el `OK`, la tarjeta muestra
  «Enviando…» y lo pedido; con el `OK` pasa a confirmado y luego se relee `STATUS`, porque una orden de LED
  corta la animación y el semáforo térmico y cambia las demás luces. Si falla, avisa y vuelve a lo que diga la
  placa. El interruptor recupera la última configuración encendida de esa luz.
- **Clima sin protocolo nuevo:** `STATUS` no dice si `TERMO` está activo ni el periodo de `DHT`. La app recuerda
  lo último que envió (preferencias) y lo contrasta con `STATUS`: si las luces no son las de una zona
  (`zonaDeLeds` da `null`), o están todas apagadas después de una lectura, alguien lo apagó. Tras la primera
  lectura de una conexión pide un `STATUS` para confirmarlo. Con cada `DATA` calcula la zona igual que la placa
  (`zonaTermo`), así Luces la muestra sin preguntar. Una orden `LED` o `SEQ <nombre>` confirmada lo da por
  apagado, como hace el sketch. El periodo sale de la mediana de los últimos intervalos entre lecturas (hacen
  falta 4; se ignoran las ráfagas de menos de 0,5 s tras un congelamiento y una lectura perdida no lo mueve).
  El historial de lecturas (hasta 100 000) se conserva al reconectar, con un hueco en la gráfica.
- **Enlace con pérdidas:** la radio del 101 descarta en silencio las notificaciones que no caben, y una línea
  puede llegar cortada o pegada a otra. Por eso: el sketch manda un trozo por intervalo de conexión; `envio.js`
  reemplaza en la fila las órdenes con la misma `clave` (una por luz, `SEQ`, `STATUS`) y espera 1,5 s con un
  reintento; `lineaValida` detecta líneas rotas; `leerStatus` dice si la respuesta vino `completo` (si no, se
  aplica lo válido y se vuelve a preguntar); tras un «sin respuesta» se lee la placa antes de avisar, porque casi
  siempre solo se perdió el `OK`. `STATUS` (6-7 paquetes seguidos, lo que peor lleva el enlace) se pide solo al
  conectar, tras cortar una animación con una luz, tras un fallo y cada 5 s si no estás tocando nada; tras una
  orden `SEQ` confirmada, `luces.trasOrdenSeq` calcula cómo quedó la placa, igual que el sketch. `TransporteDemo` puede imitar ese enlace (`pausaMs`, `perdida`).
- **Pruebas:** `cd movil && node --test` (módulos sin navegador). `tests/firmware/test_contrato.py` compara
  `catalogo.js` con `dominio/` y los UUID con el sketch, y `test_sketch.py` envía las mismas órdenes al sketch
  compilado y a `PlacaSimulada` (con `movil/pruebas/herramientas/puente.js`). Necesitan `node`; sin él se omiten.
