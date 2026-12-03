// Catálogo de la placa para la app del celular: espejo de duinovisor/dominio/placa.py (LEDs),
// de secuencias.py y termometro.py (tablas de datos) y de los UUID BLE del sketch.
// tests/firmware/test_contrato.py comprueba que todo coincide. Si añades un LED, cámbialo también aquí.

// En el mismo orden que `leds[]` del sketch (es el orden de STATUS).
export const LEDS = [
  { id: "R", nombre: "Rojo", luz: "Luz roja", color: "#e5533d", fila: 0 },
  { id: "G", nombre: "Verde", luz: "Luz verde", color: "#4fbf5f", fila: 2 },
  { id: "Y", nombre: "Amarillo", luz: "Luz amarilla", color: "#f2c14e", fila: 1 },
];
export const COLORES = LEDS.map((l) => l.id);
export const ledPorId = (id) => LEDS.find((l) => l.id === id);

// Bluetooth LE: los UUID del «Nordic UART Service» (en minúsculas, como los pide Web Bluetooth).
export const BLE = {
  nombre: "DuinoVisor",
  servicio: "6e400001-b5a3-f393-e0a9-e50e24dcca9e",
  rx: "6e400002-b5a3-f393-e0a9-e50e24dcca9e", // el celular escribe órdenes
  tx: "6e400003-b5a3-f393-e0a9-e50e24dcca9e", // la placa notifica respuestas
  trozo: 20, // bytes por paquete
};

// Límites del protocolo (iguales que el sketch y dominio/leds.py, protocolo.py, secuencias.py).
export const MODOS = ["OFF", "ON", "BLINK", "FADE"];
export const BRILLO_MAX = 255;
export const MIN_BLINK_MS = 20;
export const MIN_FADE_MS = 200;
export const MAX_MS = 60000;
export const MIN_DHT_MS = 1000;
export const MAX_DHT_MS = 3600000;
export const VEL_MIN = 25;
export const VEL_MAX = 400;
export const MIN_PASO_MS = 20;
export const PONG = "PONG OAC-LEDS";

// Animaciones: cada paso es [ms, {LED: brillo}]; los LEDs que no nombra quedan apagados.
export const SECUENCIAS = {
  VIAL: [[5000, { G: 255 }], [1500, { Y: 255 }], [5000, { R: 255 }]],
  FANTASTICO: [[150, { R: 255 }], [150, { Y: 255 }], [150, { G: 255 }], [150, { Y: 255 }]],
  ALERTA: [[500, { Y: 255 }], [500, {}]],
};
export const NOMBRES_SEQ = { VIAL: "Semáforo vial", FANTASTICO: "Auto fantástico", ALERTA: "Alerta amarilla" };

// Velocidades que ofrece el celular (% de la normal). El protocolo admite de VEL_MIN a VEL_MAX, pero desde el
// celular no se acelera: con animaciones rápidas y cambios seguidos, el Bluetooth del 101 se trababa
// (2026-11-28). El escritorio, por USB, sigue ofreciendo todo el rango.
export const VELOCIDADES_MOVIL = [[25, "Muy lenta"], [50, "Lenta"], [100, "Normal"]];

// Cada cuánto mide el sensor (ms), a elegir desde el celular. El protocolo admite desde MIN_DHT_MS (1 s), pero
// el celular no baja de 2 s: cada lectura del DHT11 frena las interrupciones unos ms y manda un mensaje más por
// Bluetooth, y el del 101 es delicado (2026-11-28). El escritorio ofrece también 1 s.
export const PERIODOS_MOVIL = [[2000, "2 s"], [5000, "5 s"], [10000, "10 s"], [30000, "30 s"], [60000, "1 min"]];

// Semáforo térmico: qué LED se enciende en cada zona (0 fresco, 1 templado, 2 calor).
export const HISTERESIS_TERMO = 1.0;
export const LUZ_DE_ZONA = [
  { color: "G", modo: "ON", brillo: 255 },
  { color: "Y", modo: "ON", brillo: 255 },
  { color: "R", modo: "BLINK", brillo: 255, on_ms: 250, off_ms: 250 },
];
export const NOMBRES_ZONA = ["Fresco", "Templado", "Calor"];   // uno por zona de LUZ_DE_ZONA

// Bocina, matriz y pantalla (órdenes BUZZ, MAT y LCD del sketch). La placa no cuenta cómo las tiene: la app
// muestra lo que le envió. Las melodías son las de MELODIAS[] del sketch, nota a nota ([hz, ms]; hz 0 = silencio):
// la app y el demo las usan para saber cuándo acaba cada una y qué luz enciende cada nota (BRILLO_MUSICA).
export const MELODIAS = [
  ["ESTRELLITA", "Estrellita", [
    [262, 400], [262, 400], [392, 400], [392, 400], [440, 400], [440, 400], [392, 800], [349, 400],
    [349, 400], [330, 400], [330, 400], [294, 400], [294, 400], [262, 800], [392, 400], [392, 400],
    [349, 400], [349, 400], [330, 400], [330, 400], [294, 800], [392, 400], [392, 400], [349, 400],
    [349, 400], [330, 400], [330, 400], [294, 800], [262, 400], [262, 400], [392, 400], [392, 400],
    [440, 400], [440, 400], [392, 800], [349, 400], [349, 400], [330, 400], [330, 400], [294, 400],
    [294, 400], [262, 800],
  ]],
  ["CUMPLE", "Cumpleaños feliz", [
    [392, 300], [392, 100], [440, 400], [392, 400], [523, 400], [494, 800], [392, 300], [392, 100],
    [440, 400], [392, 400], [587, 400], [523, 800], [392, 300], [392, 100], [784, 400], [659, 400],
    [523, 400], [494, 400], [440, 400], [698, 300], [698, 100], [659, 400], [523, 400], [587, 400],
    [523, 800],
  ]],
  ["NAVIDAD", "Navidad", [
    [330, 250], [330, 250], [330, 500], [330, 250], [330, 250], [330, 500], [330, 250], [392, 250],
    [262, 375], [294, 125], [330, 1000], [349, 250], [349, 250], [349, 375], [349, 125], [349, 250],
    [330, 250], [330, 250], [330, 125], [330, 125], [330, 250], [294, 250], [294, 250], [330, 250],
    [294, 500], [392, 500],
  ]],
];
export const BRILLO_MUSICA = 150;
// Cómo arranca la placa (las variables del sketch): de aquí parten los − / + cuando no se sabe el valor.
export const PLACA_DE_FABRICA = { sonido: true, volumen: 5, matriz: { activa: true, brillo: 4, giro: 0 }, lcdMapa: 1 };
export const VOLUMEN_MIN = 1;
export const VOLUMEN_MAX = 5;
export const MAT_BRILLO_MAX = 15;
export const MAT_GIRO_MAX = 3;

// Lo que se elige en la pantalla en vez de milisegundos (igual que ui/constantes.py del escritorio).
export const RITMOS = {
  BLINK: { lento: 1000, normal: 500, rapido: 200 },
  FADE: { lento: 4000, normal: 2000, rapido: 1000 },
};
export const NOMBRES_MODO = { OFF: "Apagada", ON: "Encendida", BLINK: "Parpadea", FADE: "Respira" };
export const NOMBRES_RITMO = { lento: "Lento", normal: "Normal", rapido: "Rápido" };
