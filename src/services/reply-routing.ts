export type ExplicitReplyRoute = "group" | "private" | null;

export interface ParsedMessageRouting {
  route: ExplicitReplyRoute;
  broadcast: boolean;
  content: string;
  postToGroup: boolean;
}

const GROUP_MARK =
  "(?:напиши|пиши|скажи|отправь|передай|сообщи|опубликуй|выложи|пошли|публикуй|сделай|сформируй|составь)";

const GROUP_PLACE = "(?:в\\s+)?(?:групп[уе]|чат|команд[уе])";

/** Инструкция «пиши в группу» — вырезаем из текста */
const INSTRUCTION_CHUNK = new RegExp(
  `(?:^|[\\n.!?]\\s*)(?:(?:@?бот[,]?\\s+)?(?:(?:ну\\s+)?(?:потом|сейчас|туда)\\s+)?${GROUP_MARK}\\s+${GROUP_PLACE}(?:\\s+что)?\\s*[:,——-]?\\s*)`,
  "gi"
);

const PRIVATE_PREFIX = [
  /^(?:ответь|отвечай|скажи|напиши|пиши)\s+(?:только\s+)?(?:в\s+)?(?:лс|личк[уе]|личные|личку|dm)\s*[,:—-]?\s*/i,
  /^(?:только\s+)?(?:в\s+)?(?:лс|личк[уе]|личные|личку)\s*[,:—-]?\s*/i,
];

const BROADCAST_PATTERNS: RegExp[] = [
  /^(?:скажи|напиши|пиши|передай|объявлени[ея]|сообщи)\s+(?:всем|для\s+всех)/i,
  /^для\s+всех(?:\s+в\s+группе)?\s*[,:]/i,
  /^всем\s+в\s+группе\s*[,:]/i,
  /^объявлени[ея]\s*[,:]/i,
];

const BROADCAST_STRIP: RegExp[] = [
  /^(?:скажи|напиши|пиши|передай|сообщи)\s+(?:всем|для\s+всех(?:\s+в\s+группе)?)\s*[,:—-]?\s*/i,
  /^объявлени[ея]\s*[,:—-]?\s*/i,
  /^для\s+всех(?:\s+в\s+группе)?\s*[,:—-]?\s*/i,
  /^всем\s+в\s+группе\s*[,:—-]?\s*/i,
];

export function looksLikePostToGroupRequest(text: string): boolean {
  const t = text.trim().toLowerCase();
  return (
    new RegExp(`${GROUP_MARK}\\s+${GROUP_PLACE}`, "i").test(t) ||
    new RegExp(`${GROUP_PLACE}\\s*[,:]`, "i").test(t) ||
    /(?:^|\s)для\s+всех/i.test(t) ||
    new RegExp(`.+\\s+${GROUP_MARK}\\s+${GROUP_PLACE}\\s*$`, "i").test(t)
  );
}

export function sanitizeGroupPostContent(text: string): string {
  let s = text.trim();

  s = s.replace(INSTRUCTION_CHUNK, " ");
  s = s.replace(
    /(?:^|\s)(?:@?бот[,]?\s+)?(?:(?:потом|сейчас)\s+)?(?:напиши|пиши|скажи|отправь)\s+(?:в\s+)?(?:групп[уе]|чат)\s*/gi,
    " "
  );
  s = s.replace(/\s+(?:потом\s+)?(?:напиши|пиши|скажи|отправь)\s+(?:в\s+)?(?:групп[уе]|чат)\s*$/gi, "");
  s = s.replace(/^(?:в\s+)?(?:групп[уе]|чат)\s*[,:—-]\s*/i, "");
  s = s.replace(/\s+/g, " ").trim();

  return s;
}

function extractGroupPostContent(text: string): string | null {
  if (!looksLikePostToGroupRequest(text)) return null;

  const trimmed = text.trim();

  const prefixMatch = trimmed.match(
    new RegExp(
      `^(?:(?:@?бот[,]?\\s+)?(?:(?:потом|сейчас|туда)\\s+)?${GROUP_MARK}\\s+${GROUP_PLACE}(?:\\s+что)?\\s*[:,——-]?\\s*)(.+)$`,
      "i"
    )
  );
  if (prefixMatch?.[1]?.trim()) {
    return sanitizeGroupPostContent(prefixMatch[1]);
  }

  const suffixMatch = trimmed.match(
    new RegExp(`^(.+?)\\s+(?:(?:потом|сейчас)\\s+)?${GROUP_MARK}\\s+${GROUP_PLACE}\\s*$`, "i")
  );
  if (suffixMatch?.[1]?.trim()) {
    return sanitizeGroupPostContent(suffixMatch[1]);
  }

  const colonMatch = trimmed.match(/^(?:в\s+)?(?:групп[уе]|чат)\s*[,:—-]\s*(.+)$/i);
  if (colonMatch?.[1]?.trim()) {
    return sanitizeGroupPostContent(colonMatch[1]);
  }

  const cleaned = sanitizeGroupPostContent(trimmed);
  if (cleaned.length >= 2 && cleaned.toLowerCase() !== trimmed.toLowerCase()) {
    return cleaned;
  }

  if (cleaned.length >= 2 && !new RegExp(`^${GROUP_MARK}`, "i").test(cleaned)) {
    return cleaned;
  }

  return null;
}

export function looksLikeBroadcastIntent(text: string): boolean {
  const t = text.trim();
  return BROADCAST_PATTERNS.some((p) => p.test(t));
}

function stripBroadcastPrefix(text: string): string {
  let result = text.trim();
  for (const pattern of BROADCAST_STRIP) {
    result = result.replace(pattern, "");
  }
  return sanitizeGroupPostContent(result);
}

export function parseMessageRouting(text: string): ParsedMessageRouting {
  const trimmed = text.trim();

  for (const pattern of PRIVATE_PREFIX) {
    const match = trimmed.match(pattern);
    if (match) {
      const content = trimmed.slice(match[0].length).trim() || trimmed;
      return {
        route: "private",
        broadcast: false,
        content,
        postToGroup: false,
      };
    }
  }

  const broadcast = looksLikeBroadcastIntent(trimmed);
  if (broadcast) {
    const content = stripBroadcastPrefix(trimmed) || trimmed;
    return {
      route: "group",
      broadcast: true,
      content,
      postToGroup: true,
    };
  }

  const groupContent = extractGroupPostContent(trimmed);
  if (groupContent !== null && groupContent.length >= 1) {
    return {
      route: "group",
      broadcast: false,
      content: groupContent,
      postToGroup: true,
    };
  }

  return {
    route: null,
    broadcast: false,
    content: trimmed,
    postToGroup: false,
  };
}

export function parseExplicitReplyRoute(text: string): {
  route: ExplicitReplyRoute;
  cleanText: string;
} {
  const parsed = parseMessageRouting(text);
  return { route: parsed.route, cleanText: parsed.content };
}

export function looksLikePostToGroupOnly(text: string): boolean {
  const t = text.trim().toLowerCase();
  return /^(?:@?бот[,]?\s+)?(?:(?:потом|сейчас)\s+)?(?:напиши|пиши|скажи|отправь)\s+(?:в\s+)?(?:групп[уе]|чат)\s*[!.?]*$/i.test(
    t
  );
}

export function postToGroupHelpReply(): string {
  return (
    "📢 Как отправить в группу из лички:\n\n" +
    "• пиши в группу завтра созвон в 10\n" +
    "• завтра созвон — пиши в группу\n" +
    "• в группу: всем доброе утро\n" +
    "• для всех: не забываем отчёт\n" +
    "• напиши в группу пост про новинки IKEA\n\n" +
    "Просто опиши суть — бот сформулирует черновик и спросит подтверждение.\n" +
    "Ответь: да (отправить), нет (отменить) или исправь: ..."
  );
}

export type ResolvedReplyTarget = "group" | "private" | "dm_default";

export function resolveReplyTarget(
  explicitRoute: ExplicitReplyRoute,
  broadcast: boolean,
  postToGroup: boolean,
  inGroup: boolean,
  defaultDmOnly: boolean
): ResolvedReplyTarget {
  // «Пиши в группу» из лички — ответы и подтверждение только в лс; в группу уходит лишь после «да»
  if (postToGroup && !inGroup) return "private";
  if (broadcast || postToGroup || explicitRoute === "group") return "group";
  if (explicitRoute === "private") return "private";
  if (inGroup && defaultDmOnly) return "dm_default";
  if (inGroup) return "group";
  return "private";
}