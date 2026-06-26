export function looksLikeDateTimeQuery(text: string): boolean {
  const t = text.trim().toLowerCase();
  return (
    /^(?:какое|какой)\s+(?:сегодня\s+)?(?:число|день|месяц|год|время)/i.test(t) ||
    /^(?:который|сколько)\s+(?:сейчас\s+)?(?:час|время)/i.test(t) ||
    /^(?:какой|какая)\s+(?:сегодня\s+)?(?:день\s+недели|дата)/i.test(t) ||
    /^(?:сегодня\s+)?(?:какое\s+)?число\??$/i.test(t) ||
    /^(?:сейчас\s+)?(?:какое\s+)?время\??$/i.test(t) ||
    /^какой\s+сегодня\s+день\??$/i.test(t) ||
    /^дата\s+сегодня\??$/i.test(t)
  );
}

export function formatDateTimeReply(timezone: string): string {
  const now = new Date();
  const parts = new Intl.DateTimeFormat("ru-RU", {
    timeZone: timezone,
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(now);

  const get = (type: string) =>
    parts.find((p) => p.type === type)?.value ?? "";

  const weekday = get("weekday");
  const day = get("day");
  const month = get("month");
  const year = get("year");
  const hour = get("hour");
  const minute = get("minute");

  return [
    `📅 Сейчас ${weekday}, ${day} ${month} ${year}`,
    `🕐 Время: ${hour}:${minute} (${timezone})`,
  ].join("\n");
}