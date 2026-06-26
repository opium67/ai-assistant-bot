export type TranslateTarget = "ru" | "pl" | "en";

const TARGET_LABELS: Record<TranslateTarget, string> = {
  ru: "русский",
  pl: "польский",
  en: "английский",
};

const TARGET_PREFIXES: Array<{ target: TranslateTarget; pattern: RegExp }> = [
  {
    target: "en",
    pattern:
      /^(?:переведи|translate|przetłumacz|tłumacz)?\s*(?:на\s+)?(?:английск(?:ий|ого|ую)|po\s+angielsku|to\s+english|in\s+english)\s*[:-—]?\s*/i,
  },
  {
    target: "pl",
    pattern:
      /^(?:переведи|translate|przetłumacz|tłumacz)?\s*(?:на\s+)?(?:польск(?:ий|ого|ую)|po\s+polsku|na\s+polski)\s*[:-—]?\s*/i,
  },
  {
    target: "ru",
    pattern:
      /^(?:переведи|translate|przetłumacz|tłumacz)?\s*(?:на\s+)?(?:русск(?:ий|ого|ую)|po\s+rosyjsku)\s*[:-—]?\s*/i,
  },
];

const GENERIC_PREFIX = /^(?:переведи|translate|przetłumacz|tłumacz)\s*[:-—]?\s*/i;

export interface TranslateRequest {
  text: string;
  target: TranslateTarget;
  targetLabel: string;
}

export function parseTranslateRequest(raw: string): TranslateRequest {
  const trimmed = raw.trim();
  let target: TranslateTarget = "ru";
  let body = trimmed;

  for (const { target: t, pattern } of TARGET_PREFIXES) {
    if (pattern.test(body)) {
      target = t;
      body = body.replace(pattern, "").trim();
      break;
    }
  }

  if (body === trimmed) {
    body = trimmed.replace(GENERIC_PREFIX, "").trim() || trimmed;
  }

  return {
    text: body,
    target,
    targetLabel: TARGET_LABELS[target],
  };
}

export function buildTranslatePrompt(request: TranslateRequest): string {
  return (
    `Переведи текст на ${request.targetLabel} язык. ` +
    `Дай только перевод, без пояснений и кавычек:\n\n${request.text}`
  );
}

export function formatTranslateReply(
  request: TranslateRequest,
  translation: string
): string {
  return `🌐 Перевод (${request.targetLabel}):\n\n${translation.trim()}`;
}