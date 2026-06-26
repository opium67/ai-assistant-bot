const CALC_PREFIX =
  /^(?:посчитай|вычисли|сколько\s+будет|посчитать|калькулятор|calc|=\s*)(.+)$/i;

export function tryParseCalculation(text: string): string | null {
  const trimmed = text.trim();

  const prefixed = trimmed.match(CALC_PREFIX);
  if (prefixed?.[1]) {
    const expr = prefixed[1].trim();
    if (expr.length > 0) return expr;
  }

  if (
    /^[\d\s+\-*/().,%₽$€]+$/.test(trimmed) &&
    /[\d][\s]*[+\-*/][\s]*[\d]/.test(trimmed)
  ) {
    return trimmed;
  }

  const inline = trimmed.match(
    /^(?:сколько\s+)?(?:это\s+)?([\d\s.,+\-*/()%]+)\s*\??$/i
  );
  if (inline?.[1] && /[+\-*/]/.test(inline[1])) {
    return inline[1].trim();
  }

  return null;
}

function normalizeExpression(raw: string): string {
  return raw
    .replace(/₽|€|\$/g, "")
    .replace(
      /(\d+(?:\.\d+)?)\s*\+\s*(\d+(?:\.\d+)?)\s*%/g,
      "($1+$1*$2/100)"
    )
    .replace(
      /(\d+(?:\.\d+)?)\s*\-\s*(\d+(?:\.\d+)?)\s*%/g,
      "($1-$1*$2/100)"
    )
    .replace(/(\d+(?:\.\d+)?)\s*%/g, "($1/100)")
    .replace(/,/g, ".")
    .replace(/\s+/g, "");
}

function isSafeExpression(expr: string): boolean {
  if (!expr || expr.length > 120) return false;
  if (!/^[\d+\-*/().]+$/.test(expr)) return false;
  if (/[+\-*/]{2,}/.test(expr)) return false;
  return true;
}

export function calculateExpression(raw: string): {
  ok: true;
  result: number;
  formatted: string;
} | {
  ok: false;
  error: string;
} {
  const normalized = normalizeExpression(raw);
  if (!isSafeExpression(normalized)) {
    return { ok: false, error: "Не понял выражение. Пример: посчитай 1200 * 1.2 + 50" };
  }

  try {
    const result = Function(`"use strict"; return (${normalized})`)() as unknown;
    if (typeof result !== "number" || !Number.isFinite(result)) {
      return { ok: false, error: "Результат не число" };
    }

    const formatted = Number.isInteger(result)
      ? String(result)
      : result.toFixed(6).replace(/\.?0+$/, "");

    return { ok: true, result, formatted };
  } catch {
    return { ok: false, error: "Ошибка в формуле. Проверь скобки и знаки." };
  }
}

export function formatCalculationReply(expression: string, formatted: string): string {
  return `🧮 ${expression} = ${formatted}`;
}