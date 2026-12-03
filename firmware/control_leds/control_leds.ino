/*
 * control_leds.ino  -  DuinoVisor
 *
 * 3 LEDs con PWM (pines 3, 5, 6, tabla `leds[]`) + sensor DHT11 (pin 2).
 * Placa: Arduino 101 o Mega 2560 (en la 101 solo 3, 5, 6 y 9 tienen PWM; en un UNO también valen).
 * Pantalla LCD 16x2 con adaptador I2C (opcional, sin librería): temperatura, humedad y lo que hace el semáforo.
 * Bocina en el pin 8 (activa por defecto; también pasiva con tone): pitidos del semáforo, alarma y melodías.
 * La última orden manda: un LED manual, TERMO, SEQ o una melodía (BUZZ MUSICA) cortan lo que movía las luces antes.
 * Matriz de LEDs 8x8 con MAX7219 (opcional, orden MAT): DIN 11, CS 10, CLK 12; figura según el LED encendido.
 * Protocolo de texto, una orden por línea, por dos canales a la vez:
 *   - puerto serie a 9600 baudios (programa de escritorio);
 *   - Bluetooth LE, solo en el 101 (aplicación del celular): servicio con los UUID del
 *     «Nordic UART Service»; el celular escribe las órdenes en RX y recibe las respuestas
 *     por notificaciones de TX, en trozos de hasta 20 bytes. Cada línea termina en '\n'.
 * Las órdenes y respuestas son idénticas por ambos canales. Cada orden se responde por el
 * canal que la envió; las lecturas del sensor (DATA) salen por los dos.
 * En el Mega 2560 (sin Bluetooth) solo funciona el puerto serie.
 * NUNCA se usa delay(): todo se planifica con millis().
 *
 * Librerías (Gestor de librerías del IDE):
 *   - DHT sensor library (Adafruit)
 *   - Adafruit Unified Sensor
 *   - CurieBLE (viene con el paquete de placas «Intel Curie Boards»)
 */
#include <Arduino.h>
#include <DHT.h>
#include <Wire.h>

#if defined(ARDUINO_ARCH_ARC32)      // Arduino 101: tiene Bluetooth LE
#define CON_BLE
#include <CurieBLE.h>
#endif

#define PIN_DHT      2
#define PIN_MAT_DIN  11     // matriz de LEDs 8x8 (MAX7219): DIN, CLK y CS
#define PIN_MAT_CLK  12
#define PIN_MAT_CS   10
#define PIN_BUZZER   8       // bocina: pata + (la larga) al pin, pata - a GND
#define MAX_LINEA    63      // más largo que esto se descarta
#define MAX_TOKENS   6
#define HISTERESIS   1.0f    // grados que hay que bajar para cambiar de zona (TERMO)

DHT dht(PIN_DHT, DHT11);

enum Modo : uint8_t { M_OFF, M_ON, M_BLINK, M_FADE };

struct Led {
  char          id;           // 'R', 'G' o 'Y'
  uint8_t       pin;          // pin con PWM
  Modo          modo;
  uint8_t       brillo;       // 0-255
  uint16_t      onMs;         // BLINK
  uint16_t      offMs;        // BLINK
  uint16_t      periodo;      // FADE
  uint32_t ultimoCambio; // BLINK: último cambio de fase; FADE: inicio del ciclo
  bool          fase;         // BLINK: true = encendido
  int16_t       pwm;          // último valor escrito (-1 = ninguno)
};

// La lista de LEDs. Agregar uno es añadir una línea aquí (en un pin con PWM) y su entrada en
// LEDS de duinovisor/dominio/placa.py, en el mismo orden. Las secuencias que no lo nombran lo dejan apagado.
Led leds[] = {
  { 'R',  3, M_OFF, 0, 0, 0, 0, 0, false, -1 },
  { 'G',  5, M_OFF, 0, 0, 0, 0, 0, false, -1 },
  { 'Y',  6, M_OFF, 0, 0, 0, 0, 0, false, -1 },
};
#define LARGO(tabla) (sizeof(tabla) / sizeof((tabla)[0]))
const uint8_t N_LEDS = LARGO(leds);

// ---- estado del sensor y del semáforo térmico ----
uint32_t periodoDht  = 2000;
uint32_t ultimoDht   = 0;
bool          termoActivo = false;
float         termoMin = 22, termoMax = 28;
int8_t        zona = -1;           // 0 verde, 1 amarillo, 2 rojo intermitente

// Semáforo térmico: qué LED se enciende en cada zona (0 fresco, 1 templado, 2 calor); el resto se apaga.
// Misma tabla que LUZ_DE_ZONA en duinovisor/dominio/termometro.py.
struct DefZona { char led; Modo modo; };
const DefZona ZONAS_TERMO[] = { {'G', M_ON}, {'Y', M_ON}, {'R', M_BLINK} };

// ---- secuencias (SEQ): la app tiene la misma tabla para espejarlas ----
// Cada paso fija el brillo de cada LED durante `ms` milisegundos. Las columnas de `brillo` siguen el
// orden de leds[] (aquí R, G, Y); las que falten valen 0, así que un LED nuevo queda apagado.
struct PasoSeq { uint8_t brillo[N_LEDS]; uint16_t ms; };
const PasoSeq SEQ_VIAL[]    = { {{0, 255, 0}, 5000}, {{0, 0, 255}, 1500}, {{255, 0, 0}, 5000} };
const PasoSeq SEQ_FANT[]    = { {{255, 0, 0}, 150}, {{0, 0, 255}, 150}, {{0, 255, 0}, 150}, {{0, 0, 255}, 150} };
const PasoSeq SEQ_ALERTA[]  = { {{0, 0, 255}, 500}, {{0, 0, 0}, 500} };
struct DefSeq { const char *nombre; const PasoSeq *pasos; uint8_t n; };
const DefSeq SECUENCIAS[] = {
  { "VIAL",       SEQ_VIAL,   LARGO(SEQ_VIAL) },
  { "FANTASTICO", SEQ_FANT,   LARGO(SEQ_FANT) },
  { "ALERTA",     SEQ_ALERTA, LARGO(SEQ_ALERTA) },
};
const uint8_t N_SECUENCIAS = LARGO(SECUENCIAS);
const DefSeq *seqDef = NULL;        // NULL = ninguna secuencia activa
uint8_t  seqPaso = 0;
uint16_t seqVel = 100;              // % de velocidad (25-400)
bool     seqPausa = false;
uint32_t seqInicioPaso = 0;
uint32_t seqRestante = 0;           // ms que le faltaban al paso al pausar

// ---- pantalla LCD 16x2 con adaptador I2C (chip PCF8574), opcional ----
// Cableado: GND, VCC (5 V), SDA y SCL. Mega 2560: SDA = pin 20, SCL = pin 21. Arduino 101: los pines SDA y SCL
// junto a AREF. Si no hay pantalla, lcdDir queda en 0 y todo lo demás funciona igual.
#define LCD_RS       0x01    // bits del PCF8574: RS, E (pulso de escritura) y luz de fondo; D4-D7 en los 4 altos
#define LCD_E        0x04
#define LCD_LUZ      0x08
#define LCD_COLS     16
#define LCD_FILAS    2
#define LCD_PERIODO  200     // ms entre actualizaciones de la pantalla
#define LCD_LISTA    255     // valor de lcdPaso cuando la pantalla ya terminó de arrancar

// Orden de los pines del PCF8574 hacia la pantalla (varía según el fabricante del adaptador; LCD MAPA n lo cambia):
//   1 = lo habitual: P0 RS, P1 RW, P2 E, P3 luz, D4-D7 en P4-P7
//   2 = alternativo:  D4-D7 en P0-P3, P4 RS, P5 RW, P6 E, P7 luz
uint8_t  lcdMapa = 1;
uint8_t  lcdDir = 0;         // dirección I2C encontrada (0x27 o 0x3F); 0 = no hay pantalla
uint32_t lcdUltimo = 0;
char     lcdPantalla[LCD_FILAS][LCD_COLS + 1];   // lo que ya está escrito en la pantalla
uint8_t  lcdPaso = LCD_LISTA;     // paso del arranque de la pantalla (LCD_LISTA = ya arrancó)
uint32_t lcdPasoSiguiente = 0;
// ---- matriz de LEDs 8x8 con MAX7219 (opcional) ----
// Muestra una figura según el LED que esté encendido (verde: flecha, amarillo: exclamación, rojo: equis) y,
// mientras suena una melodía, barras que suben y bajan. Sin módulo conectado no pasa nada.
#define MAT_PERIODO  100     // ms entre actualizaciones
bool     matActiva = true;   // MAT ON / OFF
uint8_t  matBrillo = 4;      // 0-15
uint8_t  matGiro = 0;        // 0-3: cuartos de vuelta, según cómo quede puesto el módulo
uint32_t matUltimo = 0;
uint8_t  matFila[8];         // lo que ya está escrito en el módulo
const uint8_t FIG_VERDE[8]    = { 0x18, 0x3C, 0x7E, 0xFF, 0x18, 0x18, 0x18, 0x18 };   // flecha hacia arriba
const uint8_t FIG_AMARILLO[8] = { 0x18, 0x18, 0x18, 0x18, 0x18, 0x00, 0x18, 0x18 };   // exclamación
const uint8_t FIG_ROJO[8]     = { 0x81, 0x42, 0x24, 0x18, 0x18, 0x24, 0x42, 0x81 };   // equis
bool     hayDatos = false;   // la última lectura del DHT fue buena
float    ultimaT = 0, ultimaH = 0;

// ---- bocina ----
// Activa (la de fondo sellado): suena sola con un tono fijo al darle corriente; aquí solo se enciende y se apaga.
// Pasiva (se ve la placa verde por debajo): necesita que la placa genere el tono con tone().
// `BUZZ TIPO ACTIVA|PASIVA` cambia de tipo sin volver a subir el sketch.
#define BOCINA_ACTIVA_INICIAL 1
#define TONO_CAMBIO_HZ     1500    // un pitido corto cuando el semáforo cambia de color
#define TONO_CAMBIO_MS     60
#define TONO_ROJO_HZ       800     // con el rojo encendido: un pitido cada PERIODO_ROJO_MS
#define TONO_ROJO_MS       120
#define PERIODO_ROJO_MS    1000
#define TONO_ALARMA_HZ     2000    // la alarma de la app: tres pitidos
#define TONO_ALARMA_MS     150
#define TONO_ALARMA_PAUSA  100
#define PASO_MIN_PITIDO    300     // los pasos de secuencia más cortos que esto no pitan
#define TONO_SUAVE_HZ      1000    // el «tic» suave del amarillo: corto y más grave que el aviso de cambio
#define TONO_SUAVE_MS      40
#define PERIODO_AMARILLO_MS 2000   // con el termómetro en amarillo: un tic cada 2 s
// Volumen de la bocina activa (BUZZ VOL 1-5): se baja encendiéndola solo una parte del tiempo (PWM del pin 8).
// 5 = encendida del todo. Con la pasiva no hace nada: tone() siempre suena igual de fuerte.
const uint8_t DUTY_VOL[] = { 0, 10, 30, 70, 140, 255 };
uint8_t  volumen = 5;
bool     sonidoActivo = true;      // BUZZ OFF silencia los pitidos automáticos y la alarma
bool     bocinaActiva = BOCINA_ACTIVA_INICIAL;
bool     bocinaSuena = false;      // bocina activa encendida ahora
uint32_t bocinaApagar = 0;
uint16_t pitidoHz = 0, pitidoMs = 0, pitidoPausa = 0;
uint8_t  pitidosFaltan = 0;
uint32_t pitidoSiguiente = 0;      // hasta cuándo suena el pitido actual (con su pausa)
uint32_t proximoRojo = 0;
uint32_t proximoAmarillo = 0;
bool     amarilloFaseAntes = false;        // para detectar cada destello del amarillo intermitente
bool     seqLuzAntes = false;              // el paso anterior de la secuencia tenía alguna luz encendida

// ---- música (BUZZ MUSICA nombre): la pasiva toca las notas; la activa solo marca el ritmo ----
struct Nota { uint16_t hz; uint16_t ms; };     // hz = 0: silencio
#define NA 400                                  // negra
#define NB 800                                  // blanca
const Nota MEL_ESTRELLITA[] = {
  {262,NA},{262,NA},{392,NA},{392,NA},{440,NA},{440,NA},{392,NB},
  {349,NA},{349,NA},{330,NA},{330,NA},{294,NA},{294,NA},{262,NB},
  {392,NA},{392,NA},{349,NA},{349,NA},{330,NA},{330,NA},{294,NB},
  {392,NA},{392,NA},{349,NA},{349,NA},{330,NA},{330,NA},{294,NB},
  {262,NA},{262,NA},{392,NA},{392,NA},{440,NA},{440,NA},{392,NB},
  {349,NA},{349,NA},{330,NA},{330,NA},{294,NA},{294,NA},{262,NB} };
const Nota MEL_CUMPLE[] = {
  {392,300},{392,100},{440,400},{392,400},{523,400},{494,800},
  {392,300},{392,100},{440,400},{392,400},{587,400},{523,800},
  {392,300},{392,100},{784,400},{659,400},{523,400},{494,400},{440,400},
  {698,300},{698,100},{659,400},{523,400},{587,400},{523,800} };
const Nota MEL_NAVIDAD[] = {
  {330,250},{330,250},{330,500},{330,250},{330,250},{330,500},
  {330,250},{392,250},{262,375},{294,125},{330,1000},
  {349,250},{349,250},{349,375},{349,125},{349,250},{330,250},{330,250},{330,125},{330,125},
  {330,250},{294,250},{294,250},{330,250},{294,500},{392,500} };
struct DefMel { const char *nombre; const Nota *notas; uint8_t n; };
const DefMel MELODIAS[] = {
  { "ESTRELLITA", MEL_ESTRELLITA, LARGO(MEL_ESTRELLITA) },
  { "CUMPLE",     MEL_CUMPLE,     LARGO(MEL_CUMPLE) },
  { "NAVIDAD",    MEL_NAVIDAD,    LARGO(MEL_NAVIDAD) } };
const DefMel *melodia = NULL;                   // NULL = no suena música
uint8_t  notaActual = 0;
uint32_t notaSiguiente = 0;

// ---- búferes de entrada: uno por canal, para no mezclar órdenes a medias ----
struct Entrada {
  char    linea[MAX_LINEA + 1];
  uint8_t largo;
  bool    desbordada;
};
Entrada entradaSerie = { {0}, 0, false };

// ======================================================================
// Utilidades
// ======================================================================
bool numero(const char *s, long &out) {
  if (s == NULL || *s == '\0') return false;
  const char *p = s;
  if (*p == '-') p++;
  if (*p == '\0') return false;
  for (const char *q = p; *q; q++) if (*q < '0' || *q > '9') return false;
  out = atol(s);
  return true;
}

Led *ledPorId(char id) {
  for (uint8_t i = 0; i < N_LEDS; i++) if (leds[i].id == id) return &leds[i];
  return NULL;
}

Led *buscarLed(const char *s) {
  if (s == NULL || s[0] == '\0' || s[1] != '\0') return NULL;
  return ledPorId(s[0]);
}

const char *nombreModo(Modo m) {
  switch (m) {
    case M_ON:    return "ON";
    case M_BLINK: return "BLINK";
    case M_FADE:  return "FADE";
    default:      return "OFF";
  }
}

void apagarTodos() {
  for (uint8_t i = 0; i < N_LEDS; i++) leds[i].modo = M_OFF;
}

void cortarMusica();

// Una orden manual de LED cancela el semáforo térmico, las secuencias y la música y deja
// todo apagado, para que no queden LEDs encendidos por detrás.
void cancelarAutomatismos() {
  cortarMusica();
  if (termoActivo || seqDef != NULL) {
    termoActivo = false; zona = -1;
    seqDef = NULL; seqPausa = false;
    apagarTodos();
  }
}

// ======================================================================
// Bocina. Nada aquí espera: tone() con duración suena sola y la activa se apaga con millis().
// ======================================================================
void sonar(uint16_t hz, uint16_t ms, uint32_t ahora) {
  if (bocinaActiva) {
    if (volumen >= 5) digitalWrite(PIN_BUZZER, HIGH);
    else analogWrite(PIN_BUZZER, DUTY_VOL[volumen]);
    bocinaSuena = true;
    bocinaApagar = ahora + ms;
  } else {
    tone(PIN_BUZZER, hz, ms);
  }
}

void apagarTodos();
void fijarLed(Led &l, uint8_t b);
#define BRILLO_MUSICA 150
// Las luces siguen la melodía: cada nota enciende un LED distinto (rojo, verde, amarillo, ...); en el silencio, ninguno.
void detenerMusica() {
  if (melodia != NULL) { melodia = NULL; apagarTodos(); }
}

void silenciarBocina() {
  detenerMusica();
  noTone(PIN_BUZZER);
  digitalWrite(PIN_BUZZER, LOW);
  bocinaSuena = false;
}

// La última orden manda: un LED, TERMO o SEQ cortan la melodía (y su nota) antes de mover las luces.
void cortarMusica() {
  if (melodia != NULL) silenciarBocina();
}

void pitar(uint16_t hz, uint16_t ms, uint8_t veces, uint16_t pausa) {
  pitidoHz = hz; pitidoMs = ms; pitidoPausa = pausa; pitidosFaltan = veces;
  pitidoSiguiente = millis();
}

void pitidoSuave() {                         // amarillo que parpadea: un tic por destello
  if (sonidoActivo && pitidosFaltan == 0) pitar(TONO_SUAVE_HZ, TONO_SUAVE_MS, 1, 0);
}

void pitidoDeCambio() {                      // el semáforo cambió de color
  if (sonidoActivo && pitidosFaltan == 0) pitar(TONO_CAMBIO_HZ, TONO_CAMBIO_MS, 1, 0);
}

bool encendido(char id) {
  Led *l = ledPorId(id);
  return l != NULL && l->modo != M_OFF && l->brillo > 0;
}
bool rojoEncendido()     { return encendido('R'); }

// Una nota por llamada; el 85 % de cada nota suena y el resto queda en silencio para separarlas.
void actualizarMusica(uint32_t ahora) {
  if ((int32_t)(ahora - notaSiguiente) < 0) return;
  if (notaActual >= melodia->n) { detenerMusica(); return; }
  const Nota &n = melodia->notas[notaActual];
  for (uint8_t i = 0; i < N_LEDS; i++) fijarLed(leds[i], (n.hz > 0 && i == notaActual % N_LEDS) ? BRILLO_MUSICA : 0);
  notaActual++;
  if (n.hz > 0) sonar(n.hz, (uint16_t)(n.ms * 85UL / 100), ahora);
  notaSiguiente = ahora + n.ms;
}

void actualizarBocina(uint32_t ahora) {
  bool destello = false;                                       // el amarillo acaba de encenderse en modo BLINK
  Led *amar = ledPorId('Y');
  if (amar != NULL) {
    bool f = amar->modo == M_BLINK && amar->fase;
    destello = f && !amarilloFaseAntes;
    amarilloFaseAntes = f;
  }
  if (melodia != NULL) {                                       // la música manda sobre los pitidos automáticos
    if (bocinaSuena && (int32_t)(ahora - bocinaApagar) >= 0) { digitalWrite(PIN_BUZZER, LOW); bocinaSuena = false; }
    actualizarMusica(ahora);
    return;
  }
  if (bocinaSuena && (int32_t)(ahora - bocinaApagar) >= 0) {   // se acabó el pitido de la bocina activa
    digitalWrite(PIN_BUZZER, LOW);
    bocinaSuena = false;
  }
  if ((int32_t)(ahora - pitidoSiguiente) < 0) return;          // el pitido anterior sigue sonando
  if (pitidosFaltan > 0) {
    sonar(pitidoHz, pitidoMs, ahora);
    pitidosFaltan--;
    pitidoSiguiente = ahora + pitidoMs + pitidoPausa;
  } else if (sonidoActivo && rojoEncendido() && (int32_t)(ahora - proximoRojo) >= 0) {
    sonar(TONO_ROJO_HZ, TONO_ROJO_MS, ahora);
    proximoRojo = ahora + PERIODO_ROJO_MS;
    pitidoSiguiente = ahora + TONO_ROJO_MS;
  } else if (sonidoActivo && destello) {
    sonar(TONO_SUAVE_HZ, TONO_SUAVE_MS, ahora);
    pitidoSiguiente = ahora + TONO_SUAVE_MS;
  } else if (sonidoActivo && termoActivo && zona == 1 && (int32_t)(ahora - proximoAmarillo) >= 0) {
    sonar(TONO_SUAVE_HZ, TONO_SUAVE_MS, ahora);                // termómetro en amarillo: tic lento
    proximoAmarillo = ahora + PERIODO_AMARILLO_MS;
    pitidoSiguiente = ahora + TONO_SUAVE_MS;
  }
}

// ======================================================================
// Pantalla LCD (HD44780 en modo de 4 bits a través del PCF8574)
// ======================================================================
void lcdBus(uint8_t v) {
  Wire.beginTransmission(lcdDir);
  Wire.write(v);
  Wire.endTransmission();
}

// Un byte para el PCF8574: el nibble de datos (4 bits bajos de d), RS, E y la luz, en el orden de lcdMapa.
uint8_t lcdArmar(uint8_t d, bool rs, bool e) {
  if (lcdMapa == 2) return (uint8_t)((d & 0x0F) | (rs ? 0x10 : 0) | (e ? 0x40 : 0) | 0x80);
  return (uint8_t)(((d & 0x0F) << 4) | (rs ? LCD_RS : 0) | (e ? LCD_E : 0) | LCD_LUZ);
}

// Un nibble (los 4 bits altos de v) con su pulso de E. Cada escritura I2C ya dura más que lo que pide el chip.
void lcdNibble(uint8_t v, uint8_t rs) {
  lcdBus(lcdArmar((uint8_t)(v >> 4), rs != 0, true));
  lcdBus(lcdArmar((uint8_t)(v >> 4), rs != 0, false));
}

void lcdByte(uint8_t v, uint8_t rs) {
  lcdNibble(v, rs);
  lcdNibble((uint8_t)(v << 4), rs);
}

// Arranque del chip por pasos: cada llamada hace una escritura y anota cuándo toca la siguiente, sin esperar.
// Así `LCD` y `LCD MAPA` no paran el Bluetooth, los parpadeos ni la bocina mientras la pantalla arranca.
void lcdArrancar(uint32_t ahora) {
  if ((int32_t)(ahora - lcdPasoSiguiente) < 0) return;
  switch (lcdPaso) {
    case 0: lcdNibble(0x30, 0); lcdPasoSiguiente = ahora + 5; break;
    case 1: lcdNibble(0x30, 0); lcdPasoSiguiente = ahora + 5; break;
    case 2: lcdNibble(0x30, 0); lcdPasoSiguiente = ahora + 1; break;
    case 3:
      lcdNibble(0x20, 0);                      // pasa a 4 bits
      lcdByte(0x28, 0);                        // 2 líneas, 5x8
      lcdByte(0x0C, 0);                        // pantalla encendida, sin cursor
      lcdByte(0x01, 0);                        // borrar (tarda unos 2 ms)
      lcdPasoSiguiente = ahora + 3;
      break;
    default:
      lcdByte(0x06, 0);                        // el cursor avanza a la derecha
      lcdPaso = LCD_LISTA;
      lcdUltimo = ahora - LCD_PERIODO;         // se dibuja en la próxima vuelta
      return;
  }
  lcdPaso++;
}

void lcdReiniciar();

void lcdBuscar() {
  Wire.begin();                                // 100 kHz, lo que garantiza el PCF8574
  const uint8_t dirs[] = { 0x27, 0x3F };       // PCF8574 y PCF8574A
  for (uint8_t i = 0; i < sizeof(dirs); i++) {
    Wire.beginTransmission(dirs[i]);
    if (Wire.endTransmission() == 0) { lcdDir = dirs[i]; break; }
  }
  lcdReiniciar();
}

// Arranca el chip de la pantalla y deja anotado que está en blanco (se redibuja en la próxima vuelta).
void lcdReiniciar() {
  if (lcdDir == 0) return;
  lcdPaso = 0;                                 // el chip tarda ~50 ms en arrancar; lcdArrancar lo hace sin esperar
  lcdPasoSiguiente = millis() + 50;
  for (uint8_t f = 0; f < LCD_FILAS; f++) {
    memset(lcdPantalla[f], ' ', LCD_COLS);
    lcdPantalla[f][LCD_COLS] = '\0';
  }
}

const char *nombreColor(char id) {
  switch (id) {
    case 'R': return "ROJO";
    case 'G': return "VERDE";
    case 'Y': return "AMARILLO";
    default:  return NULL;       // un LED nuevo sin nombre: se muestra su letra
  }
}

void lcdAgregar(char *dst, uint8_t &p, uint8_t tope, const char *txt) {
  while (*txt && p < tope) dst[p++] = *txt++;
}

// Los LEDs encendidos (en cualquier modo), por nombre: «VERDE», «ROJO+VERDE». Si no caben, por letra: «R+G+Y».
void lcdColores(char *dst) {          // dst: al menos 48 bytes
  for (uint8_t modo = 0; modo < 2; modo++) {
    uint8_t p = 0, cuantos = 0;
    for (uint8_t i = 0; i < N_LEDS; i++) {
      if (leds[i].modo == M_OFF) continue;
      if (cuantos++) lcdAgregar(dst, p, 46, "+");
      const char *nom = nombreColor(leds[i].id);
      if (modo == 0 && nom != NULL) { lcdAgregar(dst, p, 46, nom); }
      else { char l[2] = { leds[i].id, '\0' }; lcdAgregar(dst, p, 46, l); }
    }
    if (cuantos == 0) { p = 0; lcdAgregar(dst, p, 46, "APAGADOS"); }
    dst[p] = '\0';
    if (p <= LCD_COLS) return;        // cabe: se queda con los nombres
  }
}

// Arma los dos textos: arriba temperatura y humedad; abajo lo que hace el semáforo:
// «VIAL VERDE», «PAUSA VERDE», «TERMO AMARILLO», «ROJO+VERDE» (manual) o «APAGADOS».
void lcdComponer(char nuevo[LCD_FILAS][LCD_COLS + 1]) {
  for (uint8_t f = 0; f < LCD_FILAS; f++) { memset(nuevo[f], ' ', LCD_COLS); nuevo[f][LCD_COLS] = '\0'; }
  char arriba[24];
  if (hayDatos) {
    float t = ultimaT < -99 ? -99 : (ultimaT > 99 ? 99 : ultimaT);       // el DHT11 mide 0-50 °C y 20-90 %
    float h = ultimaH < 0 ? 0 : (ultimaH > 100 ? 100 : ultimaH);
    int dt = (int)(t * 10.0f + (t < 0 ? -0.5f : 0.5f));                  // décimas de grado
    int ab = dt < 0 ? -dt : dt;
    snprintf(arriba, sizeof arriba, "T:%s%d.%dC H:%d%%", dt < 0 ? "-" : "", ab / 10, ab % 10, (int)(h + 0.5f));
  } else {
    snprintf(arriba, sizeof arriba, "T:--.-C H:--%%");
  }
  memcpy(nuevo[0], arriba, strnlen(arriba, LCD_COLS));

  char colores[48];
  lcdColores(colores);
  uint8_t p = 0;
  if (seqDef != NULL && seqPausa) {
    lcdAgregar(nuevo[1], p, LCD_COLS, "PAUSA ");
  } else if (seqDef != NULL) {
    lcdAgregar(nuevo[1], p, LCD_COLS, seqDef->nombre);
    lcdAgregar(nuevo[1], p, LCD_COLS, " ");
  } else if (termoActivo) {
    if (zona < 0) { lcdAgregar(nuevo[1], p, LCD_COLS, "TERMO ESPERA"); return; }
    lcdAgregar(nuevo[1], p, LCD_COLS, "TERMO ");
  }
  lcdAgregar(nuevo[1], p, LCD_COLS, colores);
}

// Solo reescribe las letras que cambiaron, para ocupar poco el bus.
void actualizarPantalla(uint32_t ahora) {
  if (lcdDir == 0) return;
  if (lcdPaso != LCD_LISTA) { lcdArrancar(ahora); return; }
  if (ahora - lcdUltimo < LCD_PERIODO) return;
  lcdUltimo = ahora;
  char nuevo[LCD_FILAS][LCD_COLS + 1];
  lcdComponer(nuevo);
  for (uint8_t f = 0; f < LCD_FILAS; f++) {
    int cursor = -1;                                            // columna donde caería la próxima letra
    for (uint8_t c = 0; c < LCD_COLS; c++) {
      if (nuevo[f][c] == lcdPantalla[f][c]) continue;
      if (cursor != c) lcdByte((uint8_t)(0x80 | (f ? 0x40 : 0x00) | c), 0);
      lcdByte((uint8_t)nuevo[f][c], LCD_RS);
      lcdPantalla[f][c] = nuevo[f][c];
      cursor = c + 1;
    }
  }
}

// ======================================================================
// Matriz de LEDs 8x8 (MAX7219, 16 bits por registro, a mano con tres pines)
// ======================================================================
void matByte(uint8_t b) {
  for (int8_t i = 7; i >= 0; i--) {
    digitalWrite(PIN_MAT_CLK, LOW);
    digitalWrite(PIN_MAT_DIN, (b >> i) & 1);
    digitalWrite(PIN_MAT_CLK, HIGH);
  }
}

void matEnviar(uint8_t reg, uint8_t val) {
  digitalWrite(PIN_MAT_CS, LOW);
  matByte(reg);
  matByte(val);
  digitalWrite(PIN_MAT_CS, HIGH);
}

void matIniciar() {
  pinMode(PIN_MAT_DIN, OUTPUT); pinMode(PIN_MAT_CLK, OUTPUT); pinMode(PIN_MAT_CS, OUTPUT);
  digitalWrite(PIN_MAT_CS, HIGH); digitalWrite(PIN_MAT_CLK, LOW);
  matEnviar(0x0F, 0);                    // sin modo de prueba
  matEnviar(0x09, 0);                    // sin decodificación: cada bit es un LED
  matEnviar(0x0B, 7);                    // las ocho filas
  matEnviar(0x0A, matBrillo);
  matEnviar(0x0C, 1);                    // encendida
  for (uint8_t f = 0; f < 8; f++) { matEnviar(f + 1, 0); matFila[f] = 0; }
}

// Gira la figura giro cuartos de vuelta (a la derecha).
void matGirar(const uint8_t *src, uint8_t *dst, uint8_t giro) {
  uint8_t a[8], b[8];
  memcpy(a, src, 8);
  for (uint8_t v = 0; v < giro; v++) {
    for (uint8_t y = 0; y < 8; y++) {
      b[y] = 0;
      for (uint8_t x = 0; x < 8; x++) if (a[7 - x] & (0x80 >> y)) b[y] |= (uint8_t)(0x80 >> x);
    }
    memcpy(a, b, 8);
  }
  memcpy(dst, a, 8);
}

// Qué dibujar ahora: barras mientras suena una melodía; si no, la figura del LED encendido (rojo, amarillo, verde).
void matComponer(uint8_t *fig) {
  memset(fig, 0, 8);
  if (melodia != NULL && notaActual > 0) {
    const Nota &n = melodia->notas[notaActual - 1];
    for (uint8_t c = 0; c < 8; c++) {
      uint8_t alto = n.hz == 0 ? 1 : (uint8_t)(1 + (n.hz / 7 + c * 5 + notaActual * 3) % 8);
      for (uint8_t f = 8 - alto; f < 8; f++) fig[f] |= (uint8_t)(0x80 >> c);
    }
    return;
  }
  static const char orden[] = { 'R', 'Y', 'G' };
  for (uint8_t k = 0; k < 3; k++) {
    Led *l = ledPorId(orden[k]);
    if (l == NULL || l->pwm == 0) continue;
    memcpy(fig, orden[k] == 'R' ? FIG_ROJO : (orden[k] == 'Y' ? FIG_AMARILLO : FIG_VERDE), 8);
    return;
  }
}

void actualizarMatriz(uint32_t ahora) {
  if (!matActiva || ahora - matUltimo < MAT_PERIODO) return;
  matUltimo = ahora;
  uint8_t fig[8], rot[8];
  matComponer(fig);
  matGirar(fig, rot, matGiro);
  for (uint8_t f = 0; f < 8; f++) {
    if (rot[f] == matFila[f]) continue;
    matEnviar(f + 1, rot[f]);
    matFila[f] = rot[f];
  }
}

// ======================================================================
// Semáforo térmico: el Arduino decide, así funciona aunque la app se cierre
// ======================================================================
void aplicarZona(int8_t z, uint32_t ahora) {
  apagarTodos();
  if (z < 0 || z >= (int8_t)LARGO(ZONAS_TERMO)) return;
  Led *l = ledPorId(ZONAS_TERMO[z].led);
  if (l == NULL) return;
  l->modo = ZONAS_TERMO[z].modo;
  l->brillo = 255;
  if (l->modo == M_BLINK) {                                  // intermitente: 250 ms y 250 ms
    l->onMs = 250; l->offMs = 250;
    l->fase = true; l->ultimoCambio = ahora;
  }
  pitidoDeCambio();
}

void evaluarTermo(float t, uint32_t ahora) {
  int8_t bruta = (t < termoMin) ? 0 : (t < termoMax ? 1 : 2);
  int8_t nueva = zona;
  if (zona < 0 || bruta > zona) {
    nueva = bruta;                       // subir de zona es inmediato
  } else if (bruta < zona) {
    float umbral = (zona == 2) ? termoMax : termoMin;
    if (t < umbral - HISTERESIS) nueva = bruta;   // bajar exige histéresis
  }
  if (nueva != zona) {
    zona = nueva;
    aplicarZona(zona, ahora);
  }
}

// ======================================================================
// Secuencias
// ======================================================================
void fijarLed(Led &l, uint8_t b) {
  l.modo = b ? M_ON : M_OFF;
  l.brillo = b;
}

uint32_t durPaso() {
  uint32_t d = (uint32_t)seqDef->pasos[seqPaso].ms * 100UL / seqVel;
  return d < 20 ? 20 : d;
}

void aplicarPasoSeq() {
  const PasoSeq &p = seqDef->pasos[seqPaso];
  for (uint8_t i = 0; i < N_LEDS; i++) fijarLed(leds[i], p.brillo[i]);
  bool hayLuz = false, soloAmarillo = true;
  for (uint8_t i = 0; i < N_LEDS; i++) {
    if (p.brillo[i]) { hayLuz = true; if (leds[i].id != 'Y') soloAmarillo = false; }
  }
  if (durPaso() >= PASO_MIN_PITIDO && hayLuz) {                // el paso «todo apagado» no pita
    if (soloAmarillo && !seqLuzAntes) pitidoSuave();           // amarillo que parpadea (ALERTA): tic suave por destello
    else pitidoDeCambio();
  }
  seqLuzAntes = hayLuz;
}

void actualizarSecuencia(uint32_t ahora) {
  if (seqDef == NULL || seqPausa) return;
  uint32_t dur = durPaso();
  bool cambio = false;
  while (ahora - seqInicioPaso >= dur) {     // los pasos caen en sumas exactas: no se acumula error
    seqInicioPaso += dur;
    seqPaso = (seqPaso + 1) % seqDef->n;
    dur = durPaso();
    cambio = true;
  }
  if (cambio) aplicarPasoSeq();
}

void ordenSeq(char **tok, uint8_t n, uint32_t ahora, Print &out) {
  if (n < 2 || n > 3) { out.println("ERR uso SEQ nombre [vel] | OFF | PAUSA | SEGUIR"); return; }
  if (strcmp(tok[1], "OFF") == 0) {
    cortarMusica();
    if (seqDef != NULL) { seqDef = NULL; seqPausa = false; apagarTodos(); }
    out.println("OK SEQ");
  } else if (strcmp(tok[1], "PAUSA") == 0) {
    if (seqDef == NULL) { out.println("ERR sin secuencia"); return; }
    if (!seqPausa) {
      uint32_t dur = durPaso(), t = ahora - seqInicioPaso;
      seqRestante = (t >= dur) ? 0 : dur - t;
      seqPausa = true;
    }
    out.println("OK SEQ");
  } else if (strcmp(tok[1], "SEGUIR") == 0) {
    if (seqDef == NULL) { out.println("ERR sin secuencia"); return; }
    if (seqPausa) {
      seqInicioPaso = ahora - (durPaso() - seqRestante);
      seqPausa = false;
    }
    out.println("OK SEQ");
  } else {
    const DefSeq *def = NULL;
    for (uint8_t i = 0; i < N_SECUENCIAS; i++) if (strcmp(tok[1], SECUENCIAS[i].nombre) == 0) def = &SECUENCIAS[i];
    if (def == NULL) {                                       // ERR secuencia VIAL FANTASTICO ALERTA
      out.print("ERR secuencia");
      for (uint8_t i = 0; i < N_SECUENCIAS; i++) { out.print(' '); out.print(SECUENCIAS[i].nombre); }
      out.println();
      return;
    }
    long vel = 100;
    if (n == 3 && (!numero(tok[2], vel) || vel < 25 || vel > 400)) { out.println("ERR velocidad 25-400"); return; }
    cortarMusica();
    termoActivo = false; zona = -1;
    seqLuzAntes = false;
    seqDef = def; seqPaso = 0; seqVel = (uint16_t)vel; seqPausa = false; seqInicioPaso = ahora;
    aplicarPasoSeq();
    out.println("OK SEQ");
  }
}

// ======================================================================
// Procesamiento de órdenes
// ======================================================================
// Ejecuta una orden y responde por `out`, el canal que la envió (serie o BLE).
void procesarComando(char *texto, Print &out) {
  for (char *c = texto; *c; c++) if (*c >= 'a' && *c <= 'z') *c -= 32;   // a mayúsculas

  char *tok[MAX_TOKENS];
  uint8_t n = 0;
  for (char *p = strtok(texto, " \t"); p != NULL && n < MAX_TOKENS; p = strtok(NULL, " \t")) tok[n++] = p;
  if (n == 0) return;                                    // línea vacía: se ignora

  uint32_t ahora = millis();
  long a, b, c;

  if (strcmp(tok[0], "PING") == 0) {
    out.println("PONG OAC-LEDS 1");

  } else if (strcmp(tok[0], "LED") == 0) {
    if (n < 3)                      { out.println("ERR faltan argumentos"); return; }
    Led *l = buscarLed(tok[1]);
    if (l == NULL) {                                         // ERR led R G Y
      out.print("ERR led");
      for (uint8_t i = 0; i < N_LEDS; i++) { out.print(' '); out.print(leds[i].id); }
      out.println();
      return;
    }

    if (strcmp(tok[2], "OFF") == 0) {
      if (n != 3)                   { out.println("ERR argumentos"); return; }
      cancelarAutomatismos();
      l->modo = M_OFF;

    } else if (strcmp(tok[2], "ON") == 0) {
      if (n != 4)                   { out.println("ERR uso LED c ON brillo"); return; }
      if (!numero(tok[3], a) || a < 0 || a > 255) { out.println("ERR brillo 0-255"); return; }
      cancelarAutomatismos();
      l->modo = M_ON; l->brillo = (uint8_t)a;

    } else if (strcmp(tok[2], "BLINK") == 0) {
      if (n != 6)                   { out.println("ERR uso LED c BLINK brillo on off"); return; }
      if (!numero(tok[3], a) || a < 0 || a > 255) { out.println("ERR brillo 0-255"); return; }
      if (!numero(tok[4], b) || !numero(tok[5], c) || b < 20 || c < 20 || b > 60000 || c > 60000) {
        out.println("ERR tiempo 20-60000 ms"); return;
      }
      cancelarAutomatismos();
      l->modo = M_BLINK; l->brillo = (uint8_t)a;
      l->onMs = (uint16_t)b; l->offMs = (uint16_t)c;
      l->fase = true; l->ultimoCambio = ahora;

    } else if (strcmp(tok[2], "FADE") == 0) {
      if (n != 5)                   { out.println("ERR uso LED c FADE brillo periodo"); return; }
      if (!numero(tok[3], a) || a < 0 || a > 255) { out.println("ERR brillo 0-255"); return; }
      if (!numero(tok[4], b) || b < 200 || b > 60000) { out.println("ERR periodo 200-60000 ms"); return; }
      cancelarAutomatismos();
      l->modo = M_FADE; l->brillo = (uint8_t)a;
      l->periodo = (uint16_t)b; l->ultimoCambio = ahora;

    } else {
      out.println("ERR modo"); return;
    }
    out.print("OK LED "); out.println(l->id);

  } else if (strcmp(tok[0], "DHT") == 0) {
    if (n != 2 || !numero(tok[1], a) || a < 1000 || a > 3600000L) {
      out.println("ERR periodo 1000-3600000 ms"); return;     // 1000 ms: límite del DHT11
    }
    periodoDht = (uint32_t)a;
    out.println("OK DHT");

  } else if (strcmp(tok[0], "TERMO") == 0) {
    if (n == 2 && strcmp(tok[1], "OFF") == 0) {
      cortarMusica();
      termoActivo = false; zona = -1; seqDef = NULL; seqPausa = false; apagarTodos();
      out.println("OK TERMO");
    } else if (n == 3 && numero(tok[1], a) && numero(tok[2], b) && a < b) {
      termoMin = (float)a; termoMax = (float)b;
      cortarMusica();
      termoActivo = true; zona = -1; seqDef = NULL; seqPausa = false; apagarTodos();   // se enciende con la próxima lectura
      out.println("OK TERMO");
    } else {
      out.println("ERR uso TERMO tmin tmax (tmin<tmax) | TERMO OFF");
    }

  } else if (strcmp(tok[0], "SEQ") == 0) {
    ordenSeq(tok, n, ahora, out);

  } else if (strcmp(tok[0], "BUZZ") == 0) {
    if (n == 2 && strcmp(tok[1], "ON") == 0) {
      sonidoActivo = true;
    } else if (n == 2 && strcmp(tok[1], "OFF") == 0) {
      sonidoActivo = false; pitidosFaltan = 0; silenciarBocina();
    } else if (n == 3 && strcmp(tok[1], "TIPO") == 0 &&
               (strcmp(tok[2], "ACTIVA") == 0 || strcmp(tok[2], "PASIVA") == 0)) {
      silenciarBocina();
      bocinaActiva = (strcmp(tok[2], "ACTIVA") == 0);
    } else if (n == 2 && strcmp(tok[1], "ALARMA") == 0) {
      if (sonidoActivo) pitar(TONO_ALARMA_HZ, TONO_ALARMA_MS, 3, TONO_ALARMA_PAUSA);
    } else if (n == 3 && strcmp(tok[1], "VOL") == 0) {
      if (!numero(tok[2], a) || a < 1 || a > 5) { out.println("ERR volumen 1-5"); return; }
      volumen = (uint8_t)a;
    } else if (n == 3 && strcmp(tok[1], "MUSICA") == 0) {
      if (strcmp(tok[2], "PARAR") == 0) { silenciarBocina(); }
      else {
        const DefMel *m = NULL;
        for (uint8_t i = 0; i < LARGO(MELODIAS); i++) if (strcmp(tok[2], MELODIAS[i].nombre) == 0) m = &MELODIAS[i];
        if (m == NULL) { out.println("ERR musica ESTRELLITA | CUMPLE | NAVIDAD | PARAR"); return; }
        silenciarBocina();
        seqDef = NULL; seqPausa = false;                         // la música manda sobre las luces
        termoActivo = false; zona = -1;                          // y corta el semáforo térmico, como SEQ
        apagarTodos();
        melodia = m; notaActual = 0; notaSiguiente = ahora;
      }
    } else if (n == 4 && strcmp(tok[1], "TONO") == 0) {          // un pitido suelto, aunque esté en silencio
      if (!numero(tok[2], a) || !numero(tok[3], b) || a < 100 || a > 5000 || b < 20 || b > 2000) {
        out.println("ERR tono 100-5000 Hz, 20-2000 ms"); return;
      }
      sonar((uint16_t)a, (uint16_t)b, ahora);
    } else {
      out.println("ERR uso BUZZ ON | OFF | ALARMA | TONO hz ms | TIPO ACTIVA|PASIVA"); return;
    }
    out.println("OK BUZZ");

  } else if (strcmp(tok[0], "MAT") == 0) {          // matriz de LEDs 8x8
    if (n == 2 && strcmp(tok[1], "ON") == 0) {
      matActiva = true; matEnviar(0x0C, 1); matUltimo = ahora - MAT_PERIODO;
    } else if (n == 2 && strcmp(tok[1], "OFF") == 0) {
      matActiva = false; matEnviar(0x0C, 0);
    } else if (n == 3 && strcmp(tok[1], "BRILLO") == 0) {
      if (!numero(tok[2], a) || a < 0 || a > 15) { out.println("ERR brillo 0-15"); return; }
      matBrillo = (uint8_t)a; matEnviar(0x0A, matBrillo);
    } else if (n == 3 && strcmp(tok[1], "GIRO") == 0) {
      if (!numero(tok[2], a) || a < 0 || a > 3) { out.println("ERR giro 0-3"); return; }
      matGiro = (uint8_t)a; matUltimo = ahora - MAT_PERIODO;
    } else {
      out.println("ERR uso MAT ON | OFF | BRILLO 0-15 | GIRO 0-3"); return;
    }
    out.println("OK MAT");

  } else if (strcmp(tok[0], "LCD") == 0 && n == 1) {  // ¿se encontró la pantalla? (para diagnosticar)
    if (lcdDir == 0) out.println("ERR sin pantalla");
    else {
      lcdReiniciar();                              // vuelve a arrancar la pantalla: sirve si quedó rara
      out.print("OK LCD "); out.println(lcdDir == 0x27 ? "27" : "3F");
    }

  } else if (strcmp(tok[0], "LCD") == 0 && n == 3 && strcmp(tok[1], "MAPA") == 0) {
    if (lcdDir == 0) out.println("ERR sin pantalla");
    else if (!numero(tok[2], a) || a < 1 || a > 2) out.println("ERR mapa 1-2");
    else { lcdMapa = (uint8_t)a; lcdReiniciar(); out.print("OK LCD MAPA "); out.println(lcdMapa); }

  } else if (strcmp(tok[0], "STATUS") == 0) {
    for (uint8_t i = 0; i < N_LEDS; i++) {
      out.print("STATE "); out.print(leds[i].id); out.print(' ');
      out.print(nombreModo(leds[i].modo)); out.print(' ');
      out.print(leds[i].brillo); out.print(' ');
      out.print(leds[i].onMs); out.print(' ');
      out.print(leds[i].offMs); out.print(' ');
      out.println(leds[i].periodo);
    }
    if (seqDef == NULL) {
      out.println("STATE SEQ OFF");
    } else {
      out.print("STATE SEQ "); out.print(seqDef->nombre); out.print(' ');
      out.print(seqVel); out.print(' '); out.println(seqPausa ? "PAUSA" : "RUN");
    }
    out.println("OK STATUS");

  } else {
    out.println("ERR comando");
  }
}

// ======================================================================
// Entrada de texto: junta caracteres hasta '\n' (igual para serie y BLE)
// ======================================================================
void recibirCaracter(Entrada &e, char c, Print &canal) {
  if (c == '\r') return;
  if (c == '\n') {
    if (e.desbordada) {
      canal.println("ERR linea larga");
    } else {
      e.linea[e.largo] = '\0';
      procesarComando(e.linea, canal);
    }
    e.largo = 0; e.desbordada = false;
  } else if (e.largo < MAX_LINEA) {
    e.linea[e.largo++] = c;
  } else {
    e.desbordada = true;            // se descarta hasta el salto de línea
  }
}

// ======================================================================
// Bluetooth LE (solo Arduino 101)
// ======================================================================
#ifdef CON_BLE
// UUID del «Nordic UART Service»: muchas apps de prueba (nRF Connect, Serial Bluetooth Terminal)
// lo reconocen como un puerto serie, así se puede probar la placa sin la app de DuinoVisor.
#define NOMBRE_BLE    "DuinoVisor"
#define UUID_SERVICIO "6E400001-B5A3-F393-E0A9-E50E24DCCA9E"
#define UUID_RX       "6E400002-B5A3-F393-E0A9-E50E24DCCA9E"   // el celular escribe órdenes
#define UUID_TX       "6E400003-B5A3-F393-E0A9-E50E24DCCA9E"   // la placa notifica respuestas
#define BLE_TROZO     20       // bytes por paquete BLE
// Ritmo de las notificaciones. La radio del 101 DESCARTA EN SILENCIO las que no caben en su cola (CurieBLE
// dice «enviado» siempre), así que se manda como mucho un trozo por intervalo de conexión, que el enlace
// saca seguro. El intervalo lo elige el celular; se mide al conectar y cada segundo.
#define BLE_PAUSA_MIN_MS      15     // nunca más seguido que esto
#define BLE_PAUSA_INICIAL_MS  50     // hasta conocer el intervalo real (Android suele usar 30-50 ms)
#define BLE_REVISAR_MS        1000   // cada cuánto se vuelve a leer el intervalo
#define BLE_INTERVALO_MIN_MS  15     // intervalo que se le pide al celular, para no ir lento
#define BLE_INTERVALO_MAX_MS  30

BLEService        bleServicio(UUID_SERVICIO);
BLECharacteristic bleRx(UUID_RX, BLEWrite | BLEWriteWithoutResponse, BLE_TROZO);
BLECharacteristic bleTx(UUID_TX, BLENotify, BLE_TROZO);

// Cola circular de bytes; N debe ser potencia de 2. Un solo productor y un solo consumidor.
template <uint16_t N>
struct Cola {
  static_assert((N & (N - 1)) == 0, "N debe ser potencia de 2");
  uint8_t datos[N];
  volatile uint16_t ini = 0, fin = 0;      // ini: próximo a sacar; fin: próximo hueco
  uint16_t usados() const { return (uint16_t)(fin - ini); }
  uint16_t libres() const { return N - usados(); }
  bool meter(uint8_t c) {
    if (libres() == 0) return false;
    datos[fin & (N - 1)] = c;
    fin = fin + 1;
    return true;
  }
  uint8_t mirar(uint16_t i) const { return datos[(ini + i) & (N - 1)]; }
  void descartar(uint16_t n) { ini = ini + n; }
  void vaciar() { ini = fin; }
};

Cola<128> bleEntrada;     // lo que escribe el celular (lo llena bleAlEscribir)
Cola<256> bleSalida;      // respuestas pendientes de notificar (la vacía bleAtender)
Entrada   entradaBle = { {0}, 0, false };
bool      bleConectado = false;
uint32_t  bleUltimoEnvio = 0;
uint32_t  blePausa = BLE_PAUSA_INICIAL_MS;   // separación entre notificaciones (≈ intervalo de conexión)
uint32_t  bleRevisado = 0;                   // última vez que se leyó el intervalo
uint8_t   bleMediciones = 0;                 // lecturas del intervalo en esta conexión

// OJO: BLE.connected() no sirve aquí; BLE es la propia placa y siempre da false. Lo que cuenta es si el
// celular (el «central») sigue conectado; bleAtender lo consulta una vez por vuelta y lo guarda en bleConectado.
bool bleActivo() { return bleConectado && bleTx.subscribed(); }

// Lo que se imprime aquí va al celular. Junta cada línea y la pasa entera a la cola; si no cabe,
// la descarta entera, así nunca llega media línea.
class SalidaBle : public Print {
 public:
  using Print::write;
  size_t write(uint8_t c) override {
    if (c == '\r') return 1;
    if (largo < sizeof(linea)) linea[largo++] = c; else desbordada = true;
    if (c == '\n') {
      if (!desbordada && bleActivo() && bleSalida.libres() >= largo) {
        for (uint8_t i = 0; i < largo; i++) bleSalida.meter(linea[i]);
      }
      largo = 0; desbordada = false;
    }
    return 1;
  }
 private:
  uint8_t linea[MAX_LINEA + 1];
  uint8_t largo = 0;
  bool    desbordada = false;
};
SalidaBle salidaBle;

// La pila BLE llama aquí con cada trozo que escribe el celular. Solo copia: se procesa en loop().
void bleAlEscribir(BLEDevice, BLECharacteristic caracteristica) {
  const uint8_t *v = caracteristica.value();
  int n = caracteristica.valueLength();
  for (int i = 0; i < n; i++) if (!bleEntrada.meter(v[i])) break;
}

void bleIniciar() {
  BLE.begin();
  BLE.setLocalName(NOMBRE_BLE);
  BLE.setAdvertisedService(bleServicio);
  bleServicio.addCharacteristic(bleRx);
  bleServicio.addCharacteristic(bleTx);
  BLE.addService(bleServicio);
  bleRx.setEventHandler(BLEWritten, bleAlEscribir);
  BLE.advertise();
}

// Lee el intervalo de conexión y ajusta blePausa. En la segunda lectura (ya pasada la conexión inicial)
// le pide al celular un intervalo corto; puede aceptarlo o no, por eso se sigue midiendo.
void bleMedirIntervalo(uint32_t ahora) {
  bleRevisado = ahora;
  BLEDevice central = BLE.central();
  if (bleMediciones == 1) central.setConnectionInterval(BLE_INTERVALO_MIN_MS, BLE_INTERVALO_MAX_MS);
  if (bleMediciones < 255) bleMediciones++;
  int intervalo = central.getConnectionInterval();
  if (intervalo >= 7 && intervalo <= 4000) {
    uint32_t pausa = (uint32_t)intervalo + 1;
    blePausa = pausa > BLE_PAUSA_MIN_MS ? pausa : BLE_PAUSA_MIN_MS;
  }
}

void bleAtender(uint32_t ahora) {
  BLE.poll();
  bool conectado = BLE.central().connected();
  if (conectado != bleConectado) {
    // Cada conexión empieza limpia: sin órdenes a medias ni respuestas para el celular anterior.
    bleConectado = conectado;
    bleEntrada.vaciar(); bleSalida.vaciar();
    entradaBle.largo = 0; entradaBle.desbordada = false;
    blePausa = BLE_PAUSA_INICIAL_MS; bleMediciones = 0;
    if (conectado) bleMedirIntervalo(ahora);
    else BLE.advertise();                                // volver a estar visible para reconectar
  }
  if (conectado && ahora - bleRevisado >= BLE_REVISAR_MS) bleMedirIntervalo(ahora);
  while (bleEntrada.usados() > 0) {
    char c = (char)bleEntrada.mirar(0);
    bleEntrada.descartar(1);
    recibirCaracter(entradaBle, c, salidaBle);
  }
  if (bleSalida.usados() == 0 || ahora - bleUltimoEnvio < blePausa) return;
  if (!bleActivo()) { bleSalida.vaciar(); return; }
  uint8_t trozo[BLE_TROZO];
  uint16_t n = bleSalida.usados() < BLE_TROZO ? bleSalida.usados() : BLE_TROZO;
  for (uint16_t i = 0; i < n; i++) trozo[i] = bleSalida.mirar(i);
  if (bleTx.writeValue(trozo, n)) bleSalida.descartar(n);   // si falla, se reintenta en la próxima pausa
  bleUltimoEnvio = ahora;
}
#else
void bleIniciar() {}
void bleAtender(uint32_t) {}
#endif

// ======================================================================
// Las tareas de cada vuelta de loop()
// ======================================================================
void leerSerie() {
  while (Serial.available() > 0) recibirCaracter(entradaSerie, (char)Serial.read(), Serial);
}

void actualizarLeds(uint32_t ahora) {
  for (uint8_t i = 0; i < N_LEDS; i++) {
    Led &l = leds[i];
    int16_t v = 0;
    switch (l.modo) {
      case M_OFF:
        v = 0;
        break;
      case M_ON:
        v = l.brillo;
        break;
      case M_BLINK: {
        uint32_t dur = l.fase ? l.onMs : l.offMs;
        if (ahora - l.ultimoCambio >= dur) {      // resta sin signo: segura al desbordar millis()
          l.fase = !l.fase;
          l.ultimoCambio = ahora;
        }
        v = l.fase ? l.brillo : 0;
        break;
      }
      case M_FADE: {
        while (ahora - l.ultimoCambio >= l.periodo) l.ultimoCambio += l.periodo;
        uint32_t pos = ahora - l.ultimoCambio;           // 0 .. periodo-1
        uint32_t mitad = l.periodo / 2;
        uint32_t x = (pos < mitad) ? pos : (l.periodo - pos);   // onda triangular
        float f = (float)x / (float)mitad;                    // 0..1
        v = (int16_t)(l.brillo * f * f + 0.5f);               // f*f: corrección gamma
        if (v > l.brillo) v = l.brillo;                       // con periodo impar f puede pasar de 1
        break;
      }
    }
    if (v != l.pwm) {
      analogWrite(l.pin, v);
      l.pwm = v;
    }
  }
}

void informarLectura(Print &out, bool ok, float t, float h) {
  if (!ok) { out.println("DATA ERR"); return; }
  out.print("DATA T="); out.print(t, 1);
  out.print(" H=");     out.println(h, 1);
}

void leerSensor(uint32_t ahora) {
  if (ahora - ultimoDht < periodoDht) return;
  ultimoDht = ahora;
  // Esta es la única parte "lenta" (~25 ms). La librería desactiva las
  // interrupciones unos ms mientras lee los bits.
  float h = dht.readHumidity();
  float t = dht.readTemperature();
  bool ok = !(isnan(h) || isnan(t));
  hayDatos = ok;
  if (ok) { ultimaT = t; ultimaH = h; }
  informarLectura(Serial, ok, t, h);                         // la lectura va por todos los canales
#ifdef CON_BLE
  informarLectura(salidaBle, ok, t, h);
#endif
  if (ok && termoActivo) evaluarTermo(t, ahora);            // si falla, TERMO conserva la última zona
}

void setup() {
  Serial.begin(9600);
  dht.begin();
  pinMode(PIN_BUZZER, OUTPUT);
  digitalWrite(PIN_BUZZER, LOW);
  for (uint8_t i = 0; i < N_LEDS; i++) {
    pinMode(leds[i].pin, OUTPUT);
    analogWrite(leds[i].pin, 0);
    leds[i].pwm = 0;
  }
  bleIniciar();
  lcdBuscar();
  matIniciar();
}

void loop() {
  uint32_t ahora = millis();
  leerSerie();
  bleAtender(ahora);
  actualizarSecuencia(ahora);
  actualizarLeds(ahora);
  leerSensor(ahora);
  actualizarBocina(ahora);
  actualizarPantalla(ahora);
  actualizarMatriz(ahora);
}
