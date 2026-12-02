// Driver: compila el .ino tal cual (como si fuera un Arduino 101, con BLE) y lo maneja por stdin.
//   > texto      envía una línea por el "puerto serie"
//   b> texto     el celular envía una línea por BLE, en trozos de 20 bytes, y luego corre loop()
//   ble on|off   el celular se conecta (y se suscribe a las notificaciones) o se va
//   ble nosub    conectado pero sin suscribirse a las notificaciones
//   ble intervalo N   el celular usa un intervalo de conexión de N ms
//   t N          avanza N ms (llama a loop() cada ms)
//   dht T H|nan  fija lo que lee el sensor
//   start N      fija millis() inicial (para probar el desborde)
//   pwm          muestra el último PWM de cada pin
//   lcd          muestra el texto de la pantalla simulada
//   mat          muestra la matriz 8x8 simulada (MAX7219): filas y registros
// Variable de entorno LCD: none = sin pantalla, 3F = pantalla en 0x3F (por defecto 0x27).
// Salida: "< línea" por serie, "b< línea" por BLE, "@ms NOTIF n" por cada notificación BLE
// y "@ms PIDE_INTERVALO min max" cuando la placa pide otro intervalo de conexión.
#define ARDUINO_ARCH_ARC32 1
#include "Arduino.h"
#include "DHT.h"
#include "CurieBLE.h"
#include "Wire.h"
#include <iostream>
#include <sstream>
#include <map>

uint32_t shim_millis = 0;
float shim_dht_t = 24.0f, shim_dht_h = 50.0f;
bool shim_ble_conectado = false, shim_ble_suscrito = false;
int shim_ble_anuncios = 0;
int shim_ble_intervalo = 30;
SerialShim Serial;
int shim_lcd_dir = 0x27;
LcdSim shim_lcd;
WireShim Wire;
BLELocal BLE;
static std::map<int,int> ultimo;
// MAX7219 simulado en los pines 10 (CS), 11 (DIN) y 12 (CLK): arma los 16 bits y los reparte en registros.
static int mat_pin[16] = {0}, mat_bits = 0;
static unsigned mat_sh = 0;
static int mat_reg[16] = {0};
static int mat_fila[8] = {0};
void shim_dw_log(uint8_t pin, int val) {
  if (pin == 8) { printf("@%u DW P%d %d\n", shim_millis, pin, val); return; }
  if (pin < 10 || pin > 12) return;
  int antes = mat_pin[pin]; mat_pin[pin] = val;
  if (pin == 10 && val == 0) { mat_bits = 0; mat_sh = 0; }
  if (pin == 12 && antes == 0 && val == 1 && mat_pin[10] == 0) { mat_sh = (mat_sh << 1) | mat_pin[11]; mat_bits++; }
  if (pin == 10 && antes == 0 && val == 1 && mat_bits == 16) {
    int reg = (mat_sh >> 8) & 0xFF, v = mat_sh & 0xFF;
    if (reg >= 1 && reg <= 8) mat_fila[reg - 1] = v; else if (reg < 16) mat_reg[reg] = v;
  }
}
void shim_tone_log(uint8_t pin, unsigned int hz, unsigned long ms) {
  printf("@%u TONE P%d %u %lu\n", shim_millis, pin, hz, ms);
}
void shim_pwm_log(uint8_t pin, int val) { printf("@%u P%d=%d\n", shim_millis, pin, val); ultimo[pin] = val; }

#include "../../firmware/control_leds/control_leds.ino"

int main() {
  if (const char *v = getenv("LCD")) shim_lcd_dir = !strcmp(v, "none") ? 0 : !strcmp(v, "3F") ? 0x3F : 0x27;
  setup();
  std::string l;
  while (std::getline(std::cin, l)) {
    if (l.empty()) continue;
    if (l[0] == '>') { Serial.feed(l.substr(2) + "\n"); loop(); }
    else if (l.rfind("b> ", 0) == 0) {
      std::string texto = l.substr(3) + "\n";
      for (size_t i = 0; i < texto.size(); i += BLE_MAX_ATTR_DATA_LEN) bleRx.recibir(texto.substr(i, BLE_MAX_ATTR_DATA_LEN));
      loop();
    }
    else if (l == "ble on")    { shim_ble_conectado = shim_ble_suscrito = true; loop(); }
    else if (l == "ble nosub") { shim_ble_conectado = true; shim_ble_suscrito = false; loop(); }
    else if (l.rfind("ble intervalo ", 0) == 0) { shim_ble_intervalo = atoi(l.c_str() + 14); }
    else if (l == "ble off")   { shim_ble_conectado = shim_ble_suscrito = false; loop(); }
    else if (l.rfind("t ", 0) == 0) { long n = atol(l.c_str() + 2); for (long i = 0; i < n; i++) { shim_millis++; loop(); } }
    else if (l.rfind("start ", 0) == 0) { shim_millis = (uint32_t)strtoul(l.c_str() + 6, 0, 10); ultimoDht = shim_millis; }
    else if (l.rfind("dht ", 0) == 0) {
      std::istringstream s(l.substr(4)); std::string a, b; s >> a >> b;
      if (a == "nan") { shim_dht_t = shim_dht_h = NAN; } else { shim_dht_t = atof(a.c_str()); shim_dht_h = atof(b.c_str()); }
    }
    else if (l == "mat") { printf("MAT"); for (int f : mat_fila) printf(" %02x", f); printf(" | on=%d brillo=%d\n", mat_reg[12], mat_reg[10]); }
    else if (l == "lcd") { printf("LCD [%s] [%s]\n", shim_lcd.pantalla[0], shim_lcd.pantalla[1]); }
    else if (l == "pwm") { printf("PWM 3=%d 5=%d 6=%d\n", ultimo[3], ultimo[5], ultimo[6]); }
  }
  return 0;
}
