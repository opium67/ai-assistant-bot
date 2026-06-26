from __future__ import annotations

import re


def try_parse_calculation(text: str) -> str | None:
    trimmed = text.strip()
    prefixed = re.match(
        r"^(?:посчитай|вычисли|сколько\s+будет|посчитать|калькулятор|calc|=\s*)(.+)$",
        trimmed,
        re.I,
    )
    if prefixed:
        expr = prefixed.group(1).strip()
        return expr or None
    if re.match(r"^[\d\s+\-*/().,%₽$€]+$", trimmed) and re.search(r"\d[\s]*[+\-*/][\s]*\d", trimmed):
        return trimmed
    return None


def _normalize(expr: str) -> str:
    expr = re.sub(r"[₽€$]", "", expr)
    expr = re.sub(r"(\d+(?:\.\d+)?)\s*\+\s*(\d+(?:\.\d+)?)\s*%", r"(\1+\1*\2/100)", expr)
    expr = re.sub(r"(\d+(?:\.\d+)?)\s*%\s*", r"(\1/100)", expr)
    return expr.replace(",", ".").replace(" ", "")


def calculate_expression(raw: str) -> tuple[bool, str]:
    normalized = _normalize(raw)
    if not normalized or len(normalized) > 120:
        return False, "Не понял выражение."
    if not re.fullmatch(r"[\d+\-*/().]+", normalized):
        return False, "Недопустимые символы в формуле."
    try:
        result = eval(normalized, {"__builtins__": {}}, {})  # noqa: S307
        if not isinstance(result, (int, float)):
            return False, "Результат не число."
        formatted = str(int(result)) if float(result).is_integer() else f"{result:.6f}".rstrip("0").rstrip(".")
        return True, f"🧮 {raw} = {formatted}"
    except Exception:
        return False, "Ошибка в формуле."