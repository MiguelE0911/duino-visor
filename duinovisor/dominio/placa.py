"""Componentes conectados a la placa: la única lista de LEDs, sensores y módulos de DuinoVisor.

El resto del programa (protocolo, secuencias, simulador, ventana, escenas) se arma a partir de esta lista; no
hay que repetir los LEDs en ningún otro sitio de Python.

Debe coincidir con firmware/control_leds/control_leds.ino: la tabla `leds[]` (mismo orden, letra y pin) y
`PIN_DHT`. Lo comprueba tests/firmware/test_contrato.py.

Para añadir un LED: una entrada en LEDS y una línea en `leds[]` del sketch, en un pin con PWM
(en el Arduino 101 solo 3, 5, 6 y 9). Las secuencias que no lo nombran lo dejan apagado.
"""
from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class Led:
    id: str          # letra del protocolo: «LED <id> ON 128»
    nombre: str      # para mensajes: «LED Rojo: ...»
    luz: str         # para la ventana: «Luz roja»
    pin: int         # pin con PWM
    color: str       # color del LED real (#rrggbb), para dibujarlo igual
    fila: int        # posición de arriba abajo en el semáforo y en los chips
    columna: int = 99  # posición de izquierda a derecha en la protoboard (como en el montaje real)


@dataclass(frozen=True)
class Sensor:
    id: str
    nombre: str
    pin: int             # pin de datos
    descripcion: str = ""   # qué es, en lenguaje llano (para su ficha en la protoboard)
    alimentacion: str = "5V"
    color: str = "#1c7ed6"  # para dibujarlo y en su ficha


@dataclass(frozen=True)
class Modulo:
    """Pieza opcional que el sketch maneja sola (pantalla, matriz, bocina): la ventana solo la dibuja y la explica."""
    id: str
    nombre: str
    tipo: str               # "pantalla", "matriz" o "bocina": qué icono lleva su ficha
    pines: tuple[str, ...]  # pines de la placa que usa, con su nombre en la cabecera («8», «SDA»)
    descripcion: str = ""   # qué es, en lenguaje llano (para su ficha en la protoboard)
    color: str = "#868e96"  # para su ficha y su ayuda


# En el mismo orden que `leds[]` del sketch (es el orden de STATUS y de las columnas de sus secuencias).
LEDS: tuple[Led, ...] = (
    Led("R", "Rojo", "Luz roja", pin=3, color="#e5533d", fila=0, columna=2),
    Led("G", "Verde", "Luz verde", pin=5, color="#4fbf5f", fila=2, columna=0),
    Led("Y", "Amarillo", "Luz amarilla", pin=6, color="#f2c14e", fila=1, columna=1),
)
DHT = Sensor("DHT", "DHT11", pin=2,
             descripcion="Un sensor que mide la temperatura (de 0 a 50 °C, con unos 2 °C de margen) y la "
                         "humedad del aire (de 20 a 90 %). Envía las dos medidas por un solo cable de datos.")
PIN_MATRIZ_DIN = 11    # matriz de LEDs 8x8 (MAX7219); en el sketch, PIN_MAT_DIN/CLK/CS
PIN_MATRIZ_CLK = 12
PIN_MATRIZ_CS = 10
PIN_BUZZER = 8        # bocina activa o pasiva (BUZZ TIPO); en el sketch, PIN_BUZZER
SENSORES: tuple[Sensor, ...] = (DHT,)

# Módulos opcionales: si no están conectados, todo lo demás funciona igual.
LCD = Modulo("LCD", "Pantalla LCD", "pantalla", ("SDA", "SCL"), color="#2f7ae5",
             descripcion="Una pantalla de 2 renglones con 16 letras cada uno. Un pequeño adaptador (I2C) le permite "
                         "recibir todo el texto por solo dos cables de datos; su tornillo azul ajusta el contraste.")
MATRIZ = Modulo("MAT", "Matriz de LEDs 8x8", "matriz",
                (str(PIN_MATRIZ_DIN), str(PIN_MATRIZ_CS), str(PIN_MATRIZ_CLK)), color="#e03131",
                descripcion="64 lucecitas en 8 filas y 8 columnas. Un chip (MAX7219) las enciende una a una para "
                            "dibujar figuras, así el Arduino solo necesita tres cables para manejarlas todas.")
BOCINA = Modulo("BUZ", "Bocina", "bocina", (str(PIN_BUZZER),), color="#7950f2",
                descripcion="Un zumbador que suena cuando el Arduino le da corriente. La «activa» suena sola con "
                            "un tono fijo; la «pasiva» necesita que el Arduino le marque la nota, y por eso puede "
                            "tocar melodías.")
MODULOS: tuple[Modulo, ...] = (LCD, MATRIZ, BOCINA)

RESISTENCIA_LED = "220 Ω"
RESISTENCIA_DHT = "10 kΩ"           # pull-up entre DATA y 5V

# Atajos derivados de la lista
PINES = {led.id: led.pin for led in LEDS}
PIN_DHT = DHT.pin
_POR_ID = {led.id: led for led in LEDS}


_SENSOR_POR_ID = {s.id: s for s in SENSORES}
_MODULO_POR_ID = {m.id: m for m in MODULOS}


def led(id_: str) -> Led:
    """Definición del LED con esa letra (KeyError si no existe)."""
    return _POR_ID[id_]


def sensor(id_: str) -> Sensor:
    """Definición del sensor con ese id (KeyError si no existe)."""
    return _SENSOR_POR_ID[id_]


def modulo(id_: str) -> Modulo:
    """Definición del módulo con ese id (KeyError si no existe)."""
    return _MODULO_POR_ID[id_]
