"""Compilar y subir el sketch a la placa con arduino-cli.

La app no trae compilador propio: llama a `arduino-cli` (programa gratuito de Arduino) y va entregando lo
que imprime. Armar los comandos es una función pura, para probarla sin placa.
"""
from __future__ import annotations

import os
import shutil
import subprocess
import sys
from pathlib import Path
from typing import Callable, Iterable, Optional

from duinovisor.dominio.placas import Placa

LIBRERIAS = ["DHT sensor library"]            # arduino-cli instala también Adafruit Unified Sensor
URL_CLI = "https://arduino.github.io/arduino-cli/latest/installation/"
CARPETA_SKETCH = Path(__file__).resolve().parents[2] / "firmware" / "control_leds"


def buscar_cli(extra: Iterable[str] = ()) -> Optional[str]:
    """Ruta de arduino-cli, o None si no está instalado."""
    ruta = shutil.which("arduino-cli")
    if ruta:
        return ruta
    candidatos = list(extra) + [str(CARPETA_SKETCH.parents[1] / "arduino-cli.exe"),
                                str(CARPETA_SKETCH.parents[1] / "arduino-cli")]
    local = os.environ.get("LOCALAPPDATA")
    if local:      # el Arduino IDE 2.x trae su propio arduino-cli
        candidatos.append(str(Path(local) / "Programs" / "Arduino IDE" / "resources" / "app" / "lib" /
                              "backend" / "resources" / "arduino-cli.exe"))
    for c in candidatos:
        if Path(c).is_file():
            return c
    return None


def armar_comandos(cli: str, sketch: Path, puerto: str, placa: Placa) -> list:
    """Lista de (descripción, comando) que se ejecutan en orden: preparar, compilar y subir."""
    return [
        (f"Preparando las placas {placa.nucleo}", [cli, "core", "install", placa.nucleo]),
        ("Instalando librerías", [cli, "lib", "install", *LIBRERIAS]),
        (f"Compilando para {placa.nombre}", [cli, "compile", "--fqbn", placa.fqbn, str(sketch)]),
        (f"Subiendo a {puerto}", [cli, "upload", "-p", puerto, "--fqbn", placa.fqbn, str(sketch)]),
    ]


class Proceso:
    """Ejecuta comandos en serie y entrega cada línea de salida a `salida`. Se puede cancelar."""

    def __init__(self):
        self._proc: Optional[subprocess.Popen] = None
        self._cancelado = False

    def cancelar(self):
        self._cancelado = True
        p = self._proc
        if p is not None and p.poll() is None:
            try:
                p.kill()
            except OSError:
                pass

    def ejecutar(self, pasos: list, salida: Callable[[str], None]) -> bool:
        """True si todos los pasos terminaron bien. Se detiene en el primer fallo."""
        flags = getattr(subprocess, "CREATE_NO_WINDOW", 0) if sys.platform == "win32" else 0
        for descripcion, cmd in pasos:
            if self._cancelado:
                salida("Cancelado.")
                return False
            salida(f"── {descripcion}")
            try:
                self._proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True,
                                              encoding="utf-8", errors="replace", creationflags=flags)
            except OSError as e:
                salida(f"No se pudo ejecutar {cmd[0]}: {e}")
                return False
            for linea in self._proc.stdout:
                linea = linea.rstrip()
                if linea:
                    salida(linea)
            codigo = self._proc.wait()
            if self._cancelado:
                salida("Cancelado.")
                return False
            if codigo != 0:
                salida(f"✗ Falló ({descripcion.lower()}), código {codigo}.")
                return False
        salida("✓ Listo: el sketch está en la placa.")
        return True
