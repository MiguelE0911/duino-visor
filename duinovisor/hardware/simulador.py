"""Arduino falso: imita al sketch control_leds.ino para trabajar sin la placa (modo --demo).

Implementa lo mínimo de la interfaz de pyserial.Serial que usa hardware.enlace
(write, readline, in_waiting, reset_input_buffer, close, timeout, is_open),
con las mismas órdenes y las mismas respuestas del sketch.
"""
from __future__ import annotations

import math
import queue
import threading
import time

from duinovisor.dominio.leds import COLORES
from duinovisor.dominio.secuencias import SECUENCIAS, VEL_MAX, VEL_MIN, SecuenciaLocal
from duinovisor.dominio.termometro import leds_de_zona, zona_termo


class ArduinoSimulado:
    def __init__(self, reloj=time.monotonic, hilo: bool = True, retardo_arranque: float = 0.0):
        self.reloj = reloj
        self.timeout = 0.1
        self.is_open = True
        self._t0 = reloj()
        self._salida: "queue.Queue[bytes]" = queue.Queue()
        self._buf = b""
        self._lock = threading.Lock()
        # estado, igual que el sketch
        self.leds = {c: dict(modo="OFF", brillo=0, on=0, off=0, periodo=0, t0=0, fase=True)
                     for c in COLORES}
        self.periodo_dht = 2000
        self._ultimo_dht = 0
        self.termo_activo = False
        self.termo = (22, 28)
        self.zona = -1
        self.seq = SecuenciaLocal()
        self.sonido = True              # BUZZ ON / OFF
        self.bocina_activa = True       # BUZZ TIPO ACTIVA / PASIVA
        self.volumen = 5                # BUZZ VOL 1-5
        self.melodia = None             # BUZZ MUSICA nombre (None = parada)
        self.mat_activa, self.mat_brillo, self.mat_giro = True, 4, 0     # MAT ON/OFF, BRILLO 0-15, GIRO 0-3
        self.lcd_mapa = 1                                                # LCD MAPA 1-2 (el demo simula la pantalla)
        self.alarmas_sonadas = 0        # cuántas veces la app pidió BUZZ ALARMA con el sonido encendido
        self._stop = threading.Event()
        self._hilo = None
        if hilo:
            self._hilo = threading.Thread(target=self._bucle, daemon=True)
            self._hilo.start()

    # ---- reloj ----
    def ms(self) -> int:
        return int((self.reloj() - self._t0) * 1000)

    # ---- interfaz estilo pyserial ----
    def write(self, datos: bytes) -> int:
        with self._lock:
            self._buf += datos
            while b"\n" in self._buf:
                linea, self._buf = self._buf.split(b"\n", 1)
                texto = linea.decode("ascii", "ignore").replace("\r", "")
                if len(texto) > 63:
                    respuestas = ["ERR linea larga"]
                else:
                    respuestas = self.procesar(texto)
                for r in respuestas:
                    self._salida.put((r + "\n").encode())
        return len(datos)

    def readline(self) -> bytes:
        try:
            return self._salida.get(timeout=self.timeout)
        except queue.Empty:
            return b""

    @property
    def in_waiting(self) -> int:
        return self._salida.qsize()

    def reset_input_buffer(self):
        while not self._salida.empty():
            self._salida.get_nowait()

    def close(self):
        self.is_open = False
        self._stop.set()

    # ---- lógica del sketch ----
    @staticmethod
    def _num(s):
        try:
            if s.lstrip("-").isdigit():
                return int(s)
        except AttributeError:
            pass
        return None

    def _cortar_musica(self):
        """Como silenciarBocina() del sketch: sin melodía y, si sonaba una, todo apagado."""
        if self.melodia is not None:
            self.melodia = None
            self._apagar_todos()

    def _cancelar_termo(self):
        """Una orden manual de LED cancela el semáforo térmico, las secuencias y la música."""
        self._cortar_musica()
        if self.termo_activo or self.seq.activa:
            self.termo_activo = False
            self.zona = -1
            self.seq.detener()
            self._apagar_todos()

    def _apagar_todos(self):
        for led in self.leds.values():
            led["modo"] = "OFF"

    def procesar(self, texto: str) -> list[str]:
        tok = texto.upper().split()
        if not tok:
            return []
        ahora = self.ms()
        if tok[0] == "PING":
            return ["PONG OAC-LEDS 1"]
        if tok[0] == "LED":
            return self._led(tok, ahora)
        if tok[0] == "DHT":
            a = self._num(tok[1]) if len(tok) == 2 else None
            if a is None or not 1000 <= a <= 3_600_000:
                return ["ERR periodo 1000-3600000 ms"]
            self.periodo_dht = a
            return ["OK DHT"]
        if tok[0] == "TERMO":
            if len(tok) == 2 and tok[1] == "OFF":
                self._cortar_musica()
                self.termo_activo = False
                self.zona = -1
                self.seq.detener()
                self._apagar_todos()
                return ["OK TERMO"]
            a = self._num(tok[1]) if len(tok) == 3 else None
            b = self._num(tok[2]) if len(tok) == 3 else None
            if a is None or b is None or a >= b:
                return ["ERR uso TERMO tmin tmax (tmin<tmax) | TERMO OFF"]
            self.termo = (a, b)
            self._cortar_musica()
            self.termo_activo = True
            self.zona = -1
            self.seq.detener()
            self._apagar_todos()
            return ["OK TERMO"]
        if tok[0] == "SEQ":
            return self._orden_seq(tok, ahora)
        if tok[0] == "BUZZ":
            return self._buzz(tok)
        if tok[0] == "MAT":
            return self._mat(tok)
        if tok[0] == "LCD":
            return self._lcd(tok)
        if tok[0] == "STATUS":
            self._sincronizar_seq(ahora)
            filas = [f"STATE {c} {led['modo']} {led['brillo']} {led['on']} {led['off']} {led['periodo']}"
                     for c, led in self.leds.items()]
            if self.seq.activa:
                filas.append(f"STATE SEQ {self.seq.nombre} {self.seq.vel} {'PAUSA' if self.seq.pausada else 'RUN'}")
            else:
                filas.append("STATE SEQ OFF")
            return filas + ["OK STATUS"]
        return ["ERR comando"]

    def _mat(self, tok):
        """La matriz 8x8 del simulador no se ve: solo contesta como la placa y recuerda el ajuste."""
        if len(tok) == 2 and tok[1] in ("ON", "OFF"):
            self.mat_activa = tok[1] == "ON"
        elif len(tok) == 3 and tok[1] == "BRILLO":
            v = self._num(tok[2])
            if v is None or not 0 <= v <= 15:
                return ["ERR brillo 0-15"]
            self.mat_brillo = v
        elif len(tok) == 3 and tok[1] == "GIRO":
            v = self._num(tok[2])
            if v is None or not 0 <= v <= 3:
                return ["ERR giro 0-3"]
            self.mat_giro = v
        else:
            return ["ERR uso MAT ON | OFF | BRILLO 0-15 | GIRO 0-3"]
        return ["OK MAT"]

    def _lcd(self, tok):
        """Pantalla LCD simulada en la dirección 0x27: contesta como la placa."""
        if len(tok) == 1:
            return ["OK LCD 27"]
        if len(tok) == 3 and tok[1] == "MAPA":
            v = self._num(tok[2])
            if v is None or not 1 <= v <= 2:
                return ["ERR mapa 1-2"]
            self.lcd_mapa = v
            return [f"OK LCD MAPA {v}"]
        return ["ERR comando"]

    def _buzz(self, tok):
        """La bocina del simulador no suena: solo contesta como la placa y cuenta las alarmas."""
        if len(tok) == 2 and tok[1] in ("ON", "OFF"):
            self.sonido = tok[1] == "ON"
            if tok[1] == "OFF":
                self._cortar_musica()
        elif len(tok) == 2 and tok[1] == "ALARMA":
            self.alarmas_sonadas += 1 if self.sonido else 0
        elif len(tok) == 3 and tok[1] == "TIPO" and tok[2] in ("ACTIVA", "PASIVA"):
            self._cortar_musica()
            self.bocina_activa = tok[2] == "ACTIVA"
        elif len(tok) == 3 and tok[1] == "VOL":
            v = self._num(tok[2])
            if v is None or not 1 <= v <= 5:
                return ["ERR volumen 1-5"]
            self.volumen = v
        elif len(tok) == 3 and tok[1] == "MUSICA":
            if tok[2] not in ("ESTRELLITA", "CUMPLE", "NAVIDAD", "PARAR"):
                return ["ERR musica ESTRELLITA | CUMPLE | NAVIDAD | PARAR"]
            self._cortar_musica()
            if tok[2] != "PARAR":                   # la música manda: corta la animación y el semáforo térmico
                self.termo_activo = False
                self.zona = -1
                self.seq.detener()
                self._apagar_todos()
                self.melodia = tok[2]
        elif len(tok) == 4 and tok[1] == "TONO":
            hz, ms = self._num(tok[2]), self._num(tok[3])
            if hz is None or ms is None or not 100 <= hz <= 5000 or not 20 <= ms <= 2000:
                return ["ERR tono 100-5000 Hz, 20-2000 ms"]
        else:
            return ["ERR uso BUZZ ON | OFF | ALARMA | TONO hz ms | TIPO ACTIVA|PASIVA"]
        return ["OK BUZZ"]

    def _led(self, tok, ahora):
        if len(tok) < 3:
            return ["ERR faltan argumentos"]
        if tok[1] not in self.leds:
            return ["ERR led " + " ".join(COLORES)]
        led, modo, n = self.leds[tok[1]], tok[2], len(tok)
        brillo_err = ["ERR brillo 0-255"]
        if modo == "OFF":
            if n != 3:
                return ["ERR argumentos"]
            self._cancelar_termo()
            led["modo"] = "OFF"
        elif modo == "ON":
            if n != 4:
                return ["ERR uso LED c ON brillo"]
            a = self._num(tok[3])
            if a is None or not 0 <= a <= 255:
                return brillo_err
            self._cancelar_termo()
            led.update(modo="ON", brillo=a)
        elif modo == "BLINK":
            if n != 6:
                return ["ERR uso LED c BLINK brillo on off"]
            a, b, c = (self._num(x) for x in tok[3:6])
            if a is None or not 0 <= a <= 255:
                return brillo_err
            if b is None or c is None or not (20 <= b <= 60000 and 20 <= c <= 60000):
                return ["ERR tiempo 20-60000 ms"]
            self._cancelar_termo()
            led.update(modo="BLINK", brillo=a, on=b, off=c, t0=ahora, fase=True)
        elif modo == "FADE":
            if n != 5:
                return ["ERR uso LED c FADE brillo periodo"]
            a, b = self._num(tok[3]), self._num(tok[4])
            if a is None or not 0 <= a <= 255:
                return brillo_err
            if b is None or not 200 <= b <= 60000:
                return ["ERR periodo 200-60000 ms"]
            self._cancelar_termo()
            led.update(modo="FADE", brillo=a, periodo=b, t0=ahora)
        else:
            return ["ERR modo"]
        return [f"OK LED {tok[1]}"]

    def _orden_seq(self, tok, ahora):
        uso = "ERR uso SEQ nombre [vel] | OFF | PAUSA | SEGUIR"
        if not 2 <= len(tok) <= 3:
            return [uso]
        accion = tok[1]
        if accion == "OFF":
            self._cortar_musica()
            if self.seq.activa:
                self.seq.detener()
                self._apagar_todos()
            return ["OK SEQ"]
        if accion in ("PAUSA", "SEGUIR"):
            if not self.seq.activa:
                return ["ERR sin secuencia"]
            (self.seq.pausar if accion == "PAUSA" else self.seq.seguir)(ahora)
            return ["OK SEQ"]
        if accion not in SECUENCIAS:
            return ["ERR secuencia " + " ".join(SECUENCIAS)]
        vel = 100
        if len(tok) == 3:
            vel = self._num(tok[2])
            if vel is None or not VEL_MIN <= vel <= VEL_MAX:
                return ["ERR velocidad 25-400"]
        self._cortar_musica()
        self.termo_activo = False
        self.zona = -1
        self.seq.iniciar(accion, vel, ahora)
        self._sincronizar_seq(ahora)
        return ["OK SEQ"]

    def _sincronizar_seq(self, ahora: int):
        """Si hay una secuencia, los LEDs toman el paso que toca ahora."""
        b = self.seq.brillos(ahora)
        if b is not None:
            for c, v in b.items():
                self.leds[c].update(modo="ON" if v else "OFF", brillo=v)

    def brillo_actual(self, color: str) -> int:
        """PWM (0-255) que tendría ese pin ahora; útil para dibujar LEDs virtuales."""
        self._sincronizar_seq(self.ms())
        led, ahora = self.leds[color], self.ms()
        if led["modo"] == "OFF":
            return 0
        if led["modo"] == "ON":
            return led["brillo"]
        if led["modo"] == "BLINK":
            ciclo = led["on"] + led["off"]
            return led["brillo"] if (ahora - led["t0"]) % ciclo < led["on"] else 0
        pos = (ahora - led["t0"]) % led["periodo"]
        mitad = led["periodo"] / 2
        x = pos if pos < mitad else led["periodo"] - pos
        return int(led["brillo"] * (x / mitad) ** 2 + 0.5)

    def _evaluar_termo(self, t: float, ahora: int):
        nueva = zona_termo(t, self.zona, *self.termo)
        if nueva != self.zona:
            self.zona = nueva
            self._apagar_todos()
            for c, cfg in leds_de_zona(nueva).items():            # igual que aplicarZona() del sketch
                if cfg.modo == "ON":
                    self.leds[c].update(modo="ON", brillo=cfg.brillo)
                elif cfg.modo == "BLINK":
                    self.leds[c].update(modo="BLINK", brillo=cfg.brillo, on=cfg.on_ms, off=cfg.off_ms,
                                        t0=ahora, fase=True)

    def lectura(self, ahora: int) -> tuple[int, int]:
        """Temperatura y humedad simuladas (el DHT11 mide en enteros)."""
        s = ahora / 1000
        return round(25 + 5 * math.sin(s / 25)), round(55 + 10 * math.cos(s / 40))

    def tick(self, ahora: int | None = None) -> list[str]:
        """Lo que el sketch hace en leerSensor(): devuelve las líneas DATA que tocan."""
        ahora = self.ms() if ahora is None else ahora
        self._sincronizar_seq(ahora)
        if ahora - self._ultimo_dht < self.periodo_dht:
            return []
        self._ultimo_dht = ahora
        t, h = self.lectura(ahora)
        if self.termo_activo:
            self._evaluar_termo(t, ahora)
        return [f"DATA T={t:.1f} H={h:.1f}"]

    def _bucle(self):
        while not self._stop.is_set():
            with self._lock:
                for linea in self.tick():
                    self._salida.put((linea + "\n").encode())
            time.sleep(0.05)
