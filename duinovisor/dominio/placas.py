"""Placas Arduino con las que funciona DuinoVisor: cómo compilarlas y cómo reconocerlas por USB.

Es dominio puro (sin puerto serie ni archivos): solo datos y reglas. Los LED van en los pines 3, 5 y 6 de
`placa.py` porque tienen PWM en las dos placas (en la 101 solo tienen PWM los pines 3, 5, 6 y 9).
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Optional


@dataclass(frozen=True)
class Placa:
    id: str
    nombre: str
    fqbn: str                 # identificador de arduino-cli: fabricante:arquitectura:placa[:opciones]
    nucleo: str               # paquete de placas que arduino-cli debe tener instalado
    pistas: tuple             # trozos (en minúsculas) de la descripción USB que delatan esta placa


PLACAS = (
    Placa("mega", "Mega 2560 (Elegoo)", "arduino:avr:mega:cpu=atmega2560", "arduino:avr", ("mega", "2560")),
    Placa("101", "Arduino 101", "arduino:arc32:arduino_101", "arduino:arc32", ("arduino 101", "genuino 101")),
)
PLACA_POR_DEFECTO = "mega"


def placa_por_id(id_: str) -> Placa:
    """La placa con ese id; si no existe (preferencias antiguas o rotas), la de por defecto."""
    for p in PLACAS:
        if p.id == id_:
            return p
    return placa_por_id(PLACA_POR_DEFECTO)


def adivinar_placa(descripcion: str) -> Optional[str]:
    """Id de la placa que parece ser según la descripción USB del puerto, o None si no se reconoce.

    Un clon con chip CH340 suele llamarse solo «USB-SERIAL CH340»: ahí no hay pista y se elige a mano.
    """
    texto = (descripcion or "").lower()
    for p in PLACAS:
        if any(pista in texto for pista in p.pistas):
            return p.id
    return None
