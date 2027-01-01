"""Money at the API boundary: exact decimal strings, never JSON floats.

JSON has no decimal type. A number written by the server becomes an IEEE-754
double in the browser, so ``0.1 + 0.2`` is not ``0.3`` and summing a ledger
drifts by cents. Money therefore crosses the API as a decimal string; the
client parses it into integer minor units for arithmetic. Server-side values
stay ``Decimal`` end to end.
"""
from decimal import Decimal

CENTS = Decimal("0.01")


def money_str(value: object) -> str:
    """Quantize a money value to cents and render it as a decimal string."""
    if value is None or value == "":
        return "0.00"
    return str(Decimal(str(value)).quantize(CENTS))
