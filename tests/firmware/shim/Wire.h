// Wire falso con una pantalla LCD 16x2 + PCF8574 simulada: decodifica lo que el sketch le escribe.
#pragma once
#include <Arduino.h>

extern int shim_lcd_dir;           // dirección I2C de la pantalla simulada (0 = no hay pantalla)

struct LcdSim {
  char pantalla[2][17];
  int dir = 0, iniciados = 0, nibble = -1;
  bool e_alto = false;
  LcdSim() { borrar(); }
  void borrar() { for (auto &f : pantalla) { memset(f, ' ', 16); f[16] = 0; } dir = 0; }
  // Cada byte llega al PCF8574; el chip toma el dato cuando E baja (RS = bit 0, D4-D7 = bits altos).
  void byte(uint8_t b) {
    bool e = b & 4;
    if (e_alto && !e) tomar((b >> 4) & 0xF, b & 1);
    e_alto = e;
  }
  void tomar(int n, int rs) {
    // Los cuatro nibbles sueltos del arranque (3, 3, 3, 2). Un 3 sin pareja y con RS=0 solo puede ser el
    // principio de un nuevo arranque: ninguna otra orden empieza por 3.
    if (iniciados >= 4 && nibble < 0 && rs == 0 && n == 3) { iniciados = 1; return; }
    if (iniciados < 4) { iniciados++; return; }
    if (nibble < 0) { nibble = n; return; }
    int v = (nibble << 4) | n;
    nibble = -1;
    if (rs) {
      int fila = dir >= 0x40 ? 1 : 0, col = dir - (fila ? 0x40 : 0);
      if (col >= 0 && col < 16) pantalla[fila][col] = (char)v;
      dir++;
    } else if (v == 0x01) {
      borrar();
    } else if (v & 0x80) {
      dir = v & 0x7F;
    }
  }
};
extern LcdSim shim_lcd;

struct WireShim {
  uint8_t destino = 0;
  void begin() {}
  void setClock(uint32_t) {}
  void beginTransmission(uint8_t d) { destino = d; }
  size_t write(uint8_t b) { if (shim_lcd_dir && destino == shim_lcd_dir) shim_lcd.byte(b); return 1; }
  uint8_t endTransmission() { return (shim_lcd_dir && destino == shim_lcd_dir) ? 0 : 2; }
};
extern WireShim Wire;
