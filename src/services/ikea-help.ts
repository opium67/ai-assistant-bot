export function looksLikeIkeaPriceQuery(text: string): boolean {
  const t = text.toLowerCase();
  if (!/ikea|икеа|ikea\.com/i.test(t) && !/артикул|наличи|в\s+наличии/i.test(t)) {
    return false;
  }
  return /цен|стоим|стоит|сколько|наличи|артикул|каталог|есть\s+ли/i.test(t);
}

export function extractIkeaUrl(text: string): string | null {
  const match = text.match(/https?:\/\/(?:www\.)?ikea\.com\/[^\s]+/i);
  return match?.[0] ?? null;
}

export function extractIkeaArticle(text: string): string | null {
  const patterns = [
    /артикул[:\s#]*(\d{3}[.\s]?\d{3}[.\s]?\d{2})/i,
    /\b(\d{3}\.\d{3}\.\d{2})\b/,
    /ikea\.com\/[^\s]*\/(\d{3}\.\d{3}\.\d{2})/i,
  ];

  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match?.[1]) return match[1].replace(/\s/g, ".");
  }

  return null;
}

export function formatIkeaHelpReply(text: string): string {
  const url = extractIkeaUrl(text);
  const article = extractIkeaArticle(text);

  const lines = [
    "🛋 IKEA — Grandis Group привозит из Польши (ikea.com/pl) в Беларусь.",
    "",
    "Точную цену и наличие в реальном времени я не вижу — это считает менеджер при расчёте.",
    "",
  ];

  if (url) {
    lines.push(`📎 Ссылка: ${url}`);
    lines.push("Передай её менеджеру — посчитают товар + доставку в Беларусь.");
  } else if (article) {
    lines.push(`📦 Артикул: ${article}`);
    lines.push(
      `Проверь на ikea.com/pl или пришли ссылку — менеджер сделает расчёт.`
    );
  } else {
    lines.push("Пришли ссылку с ikea.com/pl или артикул (например 123.456.78) — помогу с текстом для клиента и передам на расчёт.");
  }

  lines.push("", "Могу сразу: описание для поста, ответ клиенту, КП-черновик, FAQ.");
  return lines.join("\n");
}