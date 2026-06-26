const TRAILING_LINK_LINE =
  /^(?:🔗\s*)?(?:https?:\/\/\S+|\[[^\]]+\]\(https?:\/\/[^)]+\))(?:\s*[,;])?$/i;

const SOURCE_LINE = /^(?:источник[и]?|url|ссылка[и]?|source[s]?)[:\s]/i;

export function stripUrlsFromText(text: string): string {
  return text
    .replace(/🔗\s*https?:\/\/\S+/gi, "")
    .replace(/\bhttps?:\/\/\S+/gi, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function sanitizeAssistantReply(text: string, options: { keepLinks?: boolean } = {}): string {
  if (options.keepLinks || /ikea\.com\/pl/i.test(text)) {
    return text
      .replace(/\n{3,}/g, "\n\n")
      .replace(/\n(?:📚\s*Запомнил[^\n]*)$/i, "")
      .trim();
  }

  let lines = text.trim().split("\n");

  while (lines.length > 0) {
    const last = lines[lines.length - 1].trim();
    if (!last) {
      lines.pop();
      continue;
    }
    if (TRAILING_LINK_LINE.test(last) || SOURCE_LINE.test(last)) {
      lines.pop();
      continue;
    }
    if (/^📚\s*запомнил/i.test(last)) break;
    break;
  }

  let out = lines.join("\n").trim();

  out = out.replace(/\n{2,}(?:Источники|Источник|URL|Ссылки)[:\s][^\n]+$/gi, "");
  out = out.replace(/\n(?:🔗\s*)?https?:\/\/\S+\s*$/gi, "");
  out = out.replace(/\n\[[^\]]+\]\(https?:\/\/[^)]+\)\s*$/gi, "");

  return out.trim();
}

export const NO_LINK_PREVIEW = { link_preview_options: { is_disabled: true } } as const;