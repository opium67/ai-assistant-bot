const WORD_TO_NUM: Record<string, number> = {
  один: 1,
  одна: 1,
  одну: 1,
  одно: 1,
  первый: 1,
  первую: 1,
  первое: 1,
  первой: 1,
  два: 2,
  две: 2,
  второй: 2,
  вторую: 2,
  второе: 2,
  три: 3,
  третий: 3,
  третью: 3,
  третье: 3,
  четыре: 4,
  четвертый: 4,
  четвёртый: 4,
  четвертую: 4,
  четвёртую: 4,
  пять: 5,
  пятый: 5,
  пятую: 5,
  шесть: 6,
  шестой: 6,
  шестую: 6,
  семь: 7,
  седьмой: 7,
  седьмую: 7,
  восемь: 8,
  восьмой: 8,
  восьмую: 8,
  девять: 9,
  девятый: 9,
  девятую: 9,
  десять: 10,
  десятый: 10,
  десятую: 10,
};

/** Цифра или русское числительное → номер (1–10). */
export function parseIdToken(raw: string | number | null | undefined): number | null {
  if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) return Math.floor(raw);
  if (typeof raw !== "string") return null;

  const t = raw.trim().toLowerCase().replace(/[.,!?]+$/g, "");
  if (/^\d+$/.test(t)) {
    const n = Number(t);
    return n > 0 ? n : null;
  }

  return WORD_TO_NUM[t] ?? null;
}

export const ID_TOKEN_PATTERN = "(\\d+|[а-яё]+)";