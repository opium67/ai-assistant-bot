export type MediaKind = "voice" | "photo" | "video" | "document" | "sticker" | "audio";

const REPLIES: Record<MediaKind, string> = {
  voice:
    "🎙 Голосовые пока не слушаю — напиши текстом или кратко перескажи, что нужно.",
  audio:
    "🎵 Аудио пока не обрабатываю — опиши задачу текстом.",
  photo:
    "📷 Фото пока не разбираю — опиши что на картинке или пришли ссылку/артикул текстом.",
  video:
    "🎬 Видео пока не смотрю — напиши суть текстом.",
  document:
    "📎 Файлы пока не читаю — скопируй нужный текст сюда или опиши задачу.",
  sticker:
    "😄 Вижу стикер! Если нужна помощь — напиши текстом.",
};

export function mediaUnsupportedReply(kind: MediaKind): string {
  return REPLIES[kind];
}