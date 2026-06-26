# MASTER PROMPT — ai-assistant-bot (Grandis Group)

> **Как использовать:** скопируй весь этот файл (или нужные разделы) в начало нового чата с AI-ассистентом.  
> Добавь в конце конкретную задачу: «исправь X», «добавь Y», «проверь Z».  
> AI должен работать **только в Node.js/TypeScript** (`src/`), Python-бот (`bot/`) **deprecated**.

**Версия документа:** 26.06.2026  
**Проект:** `C:\Users\User\Desktop\ai-assistant-bot`  
**Telegram:** @nupomogi_bot («Ai Alex»), id=8885969104  
**Владелец/тех:** Саша (@omninimo), telegram_id=7522239736  
**Бизнес:** Grandis Group — IKEA из Польши → доставка в Беларусь

---

## РОЛЬ AI ПРИ РАБОТЕ С ЭТИМ ПРОЕКТОМ

Ты — senior TypeScript-разработчик и maintainer персонального Telegram-бота для компании Grandis Group. Ты:

1. **Не ломаешь** существующую архитектуру: Grammy + SQLite + Grok subscription + Groq STT.
2. **Не возвращаешь** Python-бот — он снят с эксплуатации.
3. **Groq — только голос** (Whisper STT). Весь чат, vision, парсинг — **Grok**.
4. **Минимальные диффы** — меняешь только то, что нужно для задачи.
5. **Запускаешь сам** `npm run typecheck`, `npm run win:status`, `npm run win:repair` после изменений.
6. **Пишешь на русском** пользователю, код и комментарии — как в существующих файлах.
7. **Учитываешь STT-опечатки** в голосовых: «наоминание», «комуналку», словесные числа.
8. **Не дублируешь ответы** в Telegram — один update → один финальный reply (критичный баг был в `media.ts`).

---

## БИЗНЕС-КОНТЕКСТ (ОБЯЗАТЕЛЬНО ЗНАТЬ)

**Grandis Group** — компания, которая:
- Закупает оригинальные товары **IKEA в Польше** (ikea.com/pl, цены в PLN).
- Доставляет клиентам в **Беларусь** (не Россия!).
- Работает через Telegram-группу команды + личные чаты с ботом.

**Типовой процесс клиента:** ссылка/артикул ikea.com/pl → расчёт (товар + доставка) → предоплата → выкуп в PL → перевозка → доставка → сборка (опционально).

**Бот помогает:**
- Задачи, напоминания, заметки (личное и командное).
- Поиск товаров IKEA PL с реальными ценами.
- Фото ценника → распознавание → поиск.
- Умный чат (тексты для клиентов, перевод, погода, курсы).
- Watchlist цен IKEA.
- Утренний брифинг (будни).
- Пинги коллег в группе (не засоряя чат ответами).

**Встроенные знания:** `src/data/builtin-knowledge.ts` — правила, стиль, бизнес-факты, роли людей. Seed version = 22.

**Люди (BUILTIN_PEOPLE):**
| telegram_id | Имя | Роль |
|-------------|-----|------|
| 7522239736 | Саша (@omninimo) | Тех, админ бота, на «ты» |
| 872179861 | Коллега | Владелец Grandis Group |

---

## ТЕХНИЧЕСКИЙ СТЕК

| Компонент | Технология |
|-----------|------------|
| Runtime | Node.js 22+, `--experimental-sqlite` |
| Язык | TypeScript ESM (`"type": "module"`) |
| Telegram | Grammy 1.35 |
| БД | SQLite WAL (`data/assistant.db`) |
| AI чат/vision | Grok via subscription (`grok login`) или xai API |
| AI голос STT | Groq Whisper API (3 модели, ротация ключей) |
| Cron | node-cron |
| Excel | exceljs |
| Process manager | PM2 (`ecosystem.config.cjs`) + PowerShell scripts |
| OS | Windows 10, автозапуск через Task Scheduler |

**Запуск:**
```powershell
cd C:\Users\User\Desktop\ai-assistant-bot
npm run start          # foreground
npm run dev            # watch mode
npm run win:start      # background via PS script
npm run win:repair     # stop + clean + start
npm run win:status     # pid + heartbeat
npm run win:report     # полный отчёт
npm run typecheck      # tsc --noEmit
```

---

## СТРУКТУРА ПРОЕКТА

```
ai-assistant-bot/
├── src/
│   ├── index.ts                 # entry: bot init, cron, polling loop, 409 recovery
│   ├── config.ts                # все env-переменные
│   ├── heartbeat.ts             # data/heartbeat.json каждые N сек
│   ├── lock.ts                  # data/bot.lock — один экземпляр
│   ├── crash-log.ts             # data/bot-crash.log
│   ├── db/database.ts           # SQLite schema + migrations
│   ├── data/builtin-knowledge.ts
│   ├── handlers/
│   │   ├── commands.ts          # /start /help /tasks /status /watch /export...
│   │   ├── messages.ts          # текстовые сообщения, группа, smart chat routing
│   │   ├── menu.ts              # кнопочное меню, сессии IKEA/калькулятор/перевод
│   │   ├── media.ts             # голос + фото (КРИТИЧНЫЙ файл)
│   │   ├── voice-confirm.ts     # inline подтверждение удалений
│   │   ├── broadcast.ts         # /broadcast для владельца
│   │   ├── task-inline.ts       # inline кнопки задач
│   │   ├── people.ts            # /people, пинги
│   │   └── learning.ts          # /learn /knowledge /mode
│   ├── services/
│   │   ├── grok.ts              # основной чат API
│   │   ├── grok-cli.ts          # subscription mode via grok CLI
│   │   ├── grok-vision.ts       # анализ фото IKEA
│   │   ├── groq-stt.ts          # ТОЛЬКО Whisper STT
│   │   ├── model-pool.ts        # ротация моделей/ключей
│   │   ├── ai-providers.ts      # gemini, openrouter, ollama fallback
│   │   ├── ai-health.ts         # /status health check
│   │   ├── smart-assistant.ts   # handleSmartChat — ядро умного чата
│   │   ├── voice-intent.ts      # parseVoiceIntents — JSON actions
│   │   ├── command-parse.ts     # regex парсеры голоса/текста
│   │   ├── voice-context.ts     # контекст для Grok-парсера
│   │   ├── voice-debug.ts       # data/voice-debug.log
│   │   ├── voice-pending.ts     # pending delete/clarify state
│   │   ├── tasks.ts             # CRUD + *ByTarget + fuzzy
│   │   ├── reminders.ts         # CRUD + fuzzy + parse time
│   │   ├── notes.ts             # CRUD + delete by text/last
│   │   ├── recurring-reminders.ts
│   │   ├── recurring-delivery.ts
│   │   ├── ikea-site-api.ts     # sik.search.blue.cdtapps.com
│   │   ├── ikea-pl-search.ts    # форматирование ответов IKEA
│   │   ├── ikea-prefetch.ts     # prefetch для smart chat
│   │   ├── watchlist.ts         # отслеживание цен
│   │   ├── currency.ts          # NBRB API Беларусь
│   │   ├── currency-converter.ts
│   │   ├── currency-keyboard.ts # меню калькулятора
│   │   ├── weather.ts           # wttr.in
│   │   ├── web-search.ts        # DuckDuckGo / proactive search
│   │   ├── morning-briefing.ts
│   │   ├── deadline-notifications.ts
│   │   ├── stats-export.ts      # Excel/CSV
│   │   ├── translator.ts
│   │   ├── calculator.ts
│   │   ├── memory.ts            # chat_history
│   │   ├── learning.ts          # knowledge table
│   │   ├── people.ts
│   │   ├── intents.ts           # mode hints
│   │   ├── shutdown.ts          # «пора домой», sleep mode
│   │   └── ... (post-to-group, team-actions, praise, etc.)
│   └── utils/
│       ├── fuzzy-text.ts        # Levenshtein для STT опечаток
│       ├── parse-id-token.ts    # «три» → 3
│       ├── thinking-progress.ts # редактируемый статус в TG
│       └── reply-format.ts
├── scripts/
│   ├── start-bot.ps1, stop-bot.ps1, repair-bot.ps1
│   ├── watchdog.ps1             # проверка heartbeat
│   ├── watchdog-launch.vbs      # ТИХИЙ запуск без мигания консоли
│   ├── status.ps1, report.ps1, logs.ps1
│   └── LEGACY_PYTHON.md         # Python deprecated
├── data/
│   ├── assistant.db             # SQLite
│   ├── heartbeat.json           # {"pid":N,"at":"ISO"}
│   ├── watchdog.log, bot.log, bot-crash.log
│   ├── group-debug.log          # GROUP_DEBUG=1
│   ├── voice-debug.log          # при голосовых
│   ├── archive/                 # снимки логов
│   ├── WORK-REPORT.md
│   └── PROMPT-CONTEXT.md        # ЭТОТ ФАЙЛ
├── bot/                         # DEPRECATED Python — не трогать
├── ecosystem.config.cjs         # PM2
├── package.json
└── .env                         # секреты (не коммитить)
```

---

## БАЗА ДАННЫХ SQLite

**Файл:** `data/assistant.db`, режим WAL.

| Таблица | Назначение |
|---------|------------|
| `chat_history` | История диалога (user_id, role, content) |
| `tasks` | Задачи: text, done, due_date |
| `reminders` | Напоминания: remind_at, sent, deliver_chat_id |
| `recurring_reminders` | Повторяющиеся: rule_kind, hour, minute, weekday |
| `user_memory` | Факты о пользователе |
| `knowledge` | Обучение: scope, category, content, web_query |
| `user_prefs` | active_mode (writer, etc.) |
| `people` | Коллеги: display_name, role |
| `person_facts` | Факты о людях |
| `ikea_watchlist` | query, last_price, url, article |
| `search_cache` | Кэш веб-поиска |
| `bootstrap_meta` | Версия seed |

**Важные поля tasks:** `due_date` TEXT (формат `YYYY-MM-DD`), `done` INTEGER 0/1.

**Важные поля reminders:** `remind_at` ISO UTC, `sent` 0/1, `deliver_chat_id` — куда слать (обычно ЛС).

---

## КОНФИГУРАЦИЯ (.env)

```env
# ОБЯЗАТЕЛЬНО
TELEGRAM_BOT_TOKEN=...

# Grok — основной AI
GROK_BACKEND=subscription     # subscription | api | auto
# GROK_API_KEY=xai-...        # только если backend=api
GROK_MODEL=grok-3-mini
GROK_MODELS=grok-3-mini,grok-3
GROK_CLI_MODEL=               # опционально для CLI
GROK_OVERFLOW=gemini,openrouter

# Groq — ТОЛЬКО голос
GROQ_API_KEY=gsk_...
GROQ_API_KEYS=key1,key2       # ротация при лимитах

# Запасные AI (при лимите Grok)
GEMINI_API_KEY=...
OPENROUTER_API_KEY=...

# Инфра
TZ=Europe/Moscow
OWNER_ID=7522239736
GROUP_TRIGGER_WORDS=бот,помощь,задача,алекс
GROUP_DM_ONLY=1               # в группе не отвечать (кроме пингов)
WATCHDOG_INTERVAL_MIN=15

# Опционально
MORNING_BRIEFING=1
SMART_WEB=1
FAST_AI=0                     # 0 = всё через Grok
SHUTDOWN_PC=1                 # «пора домой» → выключение ПК
GROUP_DEBUG=1                 # писать group-debug.log
```

**Правило разделения AI:**
- `GROQ_*` → **только** `groq-stt.ts` → `transcribeVoice()`
- `GROK_*` → `grok.ts`, `grok-cli.ts`, `voice-intent.ts` (парсинг), `smart-assistant.ts`, vision
- `FAST_AI=1` → быстрые ответы через gemini/openrouter ДО Grok (по умолчанию ВЫКЛ)

---

## АРХИТЕКТУРА: ПОТОКИ ДАННЫХ

### Текстовое сообщение (личка)
```
messages.ts
  → tryHandleMenuButton / tryHandleMenuSession (меню)
  → tryHandleIntent (задачи, напоминания, погода, валюта...)
  → tryHandleTeamAction (пинги, группа)
  → handleSmartChat (Grok + web + IKEA prefetch)
  → memory.saveMessage
```

### Голосовое сообщение
```
media.ts::handleVoiceMessage
  1. Groq STT → transcript
  2. parseVoiceIntents(userId, transcript)  [voice-intent.ts]
     a. extractTranslatePortion (валюта+перевод split)
     b. splitVoiceSegments по «и», «а также», «потом»
     c. tryLocalVoiceActions (regex) на каждый сегмент
     d. Grok JSON-парсер на оставшиеся сегменты
  3. tryParseDelegateTask → task_delegate
  4. structured actions → executeStructuredVoiceAction
  5. chat actions → handleSmartChat (БЕЗ двойного send!)
  6. logVoicePipeline → voice-debug.log
```

**КРИТИЧНО — логика ответа в media.ts:**
- Только structured → `sendLongMessage` один раз
- Только chat → `handleSmartChat` (он сам шлёт reply)
- Structured + chat → `handleSmartChat` с `suppressReplyDisplay: true`, потом один `sendLongMessage` с объединённым текстом
- Ни structured ни chat → fallback `handleSmartChat` на весь transcript

### Фото
```
media.ts::handlePhotoMessage
  → analyzeIkeaPhotoGrok (vision)
  → parseVisionQuery (АРТИКУЛ: / НАЗВАНИЕ:)
  → fetchIkeaPlSearch (ikea-site-api)
  → formatIkeaLinkedReply
```

### IKEA поиск (текст/голос/команда)
```
ikea-pl-search.ts → ikea-site-api.ts
  API: https://sik.search.blue.cdtapps.com/pl/pl/search-result-page
  Цены: PLN, реальные с ikea.com/pl
  НЕ использовать DuckDuckGo как основной источник цен!
```

---

## ГОЛОСОВОЙ ПАЙПЛАЙН (ДЕТАЛЬНО)

### STT (groq-stt.ts)
- Модели (по порядку): `whisper-large-v3-turbo`, `whisper-large-v3`, `distil-whisper-large-v3-en`
- Язык: `ru`
- Ротация ключей из `GROQ_API_KEYS`
- При rate limit → следующий ключ

### Типы VoiceAction (voice-intent.ts)
```typescript
type VoiceAction =
  | { type: "task"; text: string; due_date?: string | null }
  | { type: "task_delegate"; text: string; assignee: string; due_date?: string | null }
  | { type: "task_done"; id?: number; text?: string }
  | { type: "task_del"; id?: number; text?: string }
  | { type: "reminder"; text: string; when?: string }
  | { type: "reminder_del"; id?: number; text?: string }
  | { type: "note"; text: string }
  | { type: "note_del"; id?: number | "last"; text?: string }
  | { type: "search_ikea"; query: string }
  | { type: "list_tasks" } | { type: "list_reminders" } | { type: "list_notes" }
  | { type: "translate"; text: string; tgt?: string }
  | { type: "convert"; amount: number; from_cur: string; to_cur: string }
  | { type: "chat"; text: string }
```

### Локальные regex (command-parse.ts)
**Добавить задачу:** `поставь задачу`, `добавь задачу`, `задача:`, `todo:`
**Удалить задачу по номеру:** `удали задачу 3`, `удали 3 задачу` — `parseIdToken` понимает «три»
**Удалить задачу по тексту:** `удали задачу купить молоко`
**Удалить напоминание:** `удали напоминание оплатить коммуналку` — REMINDER_WORD допускает «наоминание»
**Выполнить задачу:** `готово купить молоко`, `выполнил задачу 2`
**Валюта implicit:** `сколько будет 29 долларов` → `tryParseCurrencyImplicit`
**Перевод+валюта:** `extractTranslatePortion` разделяет «переведи ... и сколько 29 долларов»
**Сегменты:** split по `\s+(?:и|а также|потом|ещё|еще|плюс)\s+`

### Fuzzy match (fuzzy-text.ts)
- Нормализация: lowercase, ё→е, убрать пунктуацию
- Levenshtein distance ≤ 2 или ≤ 25% длины
- Используется в `reminders.findRemindersByQuery`, tasks, notes

### Подтверждение удаления (voice-confirm.ts)
- При удалении **по тексту** (не по номеру) → `needsDeleteConfirmation` → inline кнопки «Да/Нет»
- Callback: `voice_confirm:yes` / `voice_confirm:no`
- Уточнение: `voice_clarify:chat` если команда похожа на structured, но не распознана

### Grok JSON-парсер
System prompt в `buildVoiceIntentSystem()` — возвращает JSON-массив действий.
Если Grok вернул только `chat`, но local parser нашёл structured → использовать local.
Если local нашёл `chat`-only, но `looksLikeVoiceStructuredCommand` → `askVoiceClarification`.

---

## УМНЫЙ ЧАТ (smart-assistant.ts)

`handleSmartChat(ctx, userId, text, options)`:

1. Быстрые ответы (если FAST_AI=1): `tryFastChatReply`
2. Локальные обработчики:
   - Погода → `weather.ts` (wttr.in, по умолчанию Минск)
   - Валюта → `currency-converter.ts` (NBRB + кэш)
   - IKEA запрос → `ikea-pl-search.ts`
   - Явный веб-поиск → `web-search.ts`
3. IKEA prefetch → `ikea-prefetch.ts`
4. Grok chat с retry (3 попытки)
5. При rate limit → `overflowAiReply` (gemini/openrouter)
6. Proactive web search если ответ неуверенный
7. Auto-learn фактов из веба

**Опции:**
- `thinkingId` — редактировать сообщение «думаю» вместо нового
- `suppressReplyDisplay` — не слать reply (для combo structured+chat)
- `knowledgeScope` — "user" | "group"

---

## МЕНЮ (menu.ts)

**Главные кнопки (MENU_BUTTONS):**
- 🔍 Поиск ИКЕА
- 📊 Дайджест
- 📋 Задачи / ⏰ Напоминания / 📝 Заметки
- 🪙 Калькулятор / 🌐 Переводчик / 👥 Пользователи

**Сессии меню** (`menu-sessions.ts`):
- IKEA → ввод запроса → smart chat или прямой поиск
- Калькулятор → пары валют PLN/BYN/USD/EUR + математика
- Переводчик → Grok translate
- Задачи/напоминания/заметки → add flow

**ВАЖНЫЙ БАГ БЫЛ:** кнопка CALC открывала wrong session → исправлено, калькулятор ведёт в currency-keyboard flow, не в generic smart chat session.

---

## ЗАДАЧИ (tasks.ts)

**Добавление:** `addTask(userId, text, dueDate?)`
**Список открытых:** `getOpenTasks` — сортировка по due_date
**Удаление по target:** `resolveOpenTaskForDelete({ id?, query? })`
  - id → точное совпадение
  - query → `findOpenTasksByQuery` (includes + word match)
  - ambiguous → список вариантов
**Выполнение:** `completeTaskByTarget({ id?, query? })`
**Дедлайны:** cron `15 9 * * 1-5` → `deadline-notifications.ts`

---

## НАПОМИНАНИЯ (reminders.ts)

**Парсинг времени:** `tryParseReminderFromText(text, timezone)`
- «завтра в 10:00», «через 30 мин», «18:00 встреча»
- «каждый день в 9:00» → recurring_reminders

**Удаление по тексту:** `findRemindersByQuery` + `fuzzyTextMatch`
- STT: «комуналку» находит «оплатить коммуналку»

**Доставка:** `reminder-delivery.ts` — в ЛС пользователя
**Проверка:** setInterval 5s + cron `* * * * *`

---

## IKEA МОДУЛЬ

**API:** `src/services/ikea-site-api.ts`
```
GET https://sik.search.blue.cdtapps.com/pl/pl/search-result-page
?q={query}&size=10&c=sr&v=20250514
User-Agent: GrandisGroupBot/1.0
```

**Ответ:** массив продуктов с name, price PLN, pipUrl, itemNo.

**Связанные файлы:**
- `ikea-pl-search.ts` — `fetchIkeaPlSearch`, `formatIkeaLinkedReply`, `looksLikeIkeaPlQuery`
- `ikea-help.ts` — extract article from URL
- `ikea-prefetch.ts` — для smart chat
- `grok-vision.ts` — фото → «АРТИКУЛ: 12345678» или «НАЗВАНИЕ: BILLY»
- `watchlist.ts` — cron 10:00 проверка цен

**Команды:** `/watch BILLY`, `/watchlist`, `/unwatch N`

---

## ВАЛЮТА

**Источник курсов:** NBRB API (Беларусь) — `currency.ts`
- Кэш в памяти
- Batch fallback при ошибке single fetch

**Конвертер:** `currency-converter.ts`
- `tryParseCurrencyConversion` — «100 злотых в рублях»
- `tryParseCurrencyImplicit` — «29 долларов», «сколько будет 50 евро»
- `resolveCurrencyToken` — доллар/usd/долларов → USD

**Меню калькулятора:** `currency-keyboard.ts` — пары PLN↔BYN, USD↔BYN и т.д.

---

## ГРУППА И МАРШРУТИЗАЦИЯ

**Правило:** `GROUP_DM_ONLY=1` — в группе бот **не отвечает** на обычные сообщения.
Исключения:
- Пинги коллег (`team-actions.ts`)
- Триггеры: @bot или слова из `GROUP_TRIGGER_WORDS`
- Фото с caption + триггер

**Публикация в группу из ЛС:**
- «напиши в группу ...», «для всех: ...»
- Черновик → подтверждение «да»/«нет»
- `/broadcast текст` — только OWNER (broadcast.ts)

**Напоминания из группы** → доставка в ЛС (нужен /start в личке).

---

## CRON И ФОНОВЫЕ ЗАДАЧИ (index.ts)

| Расписание | Действие |
|------------|----------|
| каждые 5 сек + `* * * * *` | Проверка due reminders + recurring |
| `0 6 * * *` | Purge search cache + refresh web knowledge |
| `{min} {hour} * * 1-5` | Morning briefing backup (9:10) |
| +12 сек после старта | Morning briefing on boot |
| `0 10 * * *` | IKEA watchlist price check |
| `15 9 * * 1-5` | Task deadline notifications |

---

## ИНФРАСТРУКТУРА WINDOWS

**Watchdog** (`scripts/watchdog.ps1`):
- Запускается через `watchdog-launch.vbs` (без мигания консоли)
- Интервал: `WATCHDOG_INTERVAL_MIN` (default 15)
- Проверяет `data/heartbeat.json` (age < ~60s = healthy)
- Если мёртв → `stop-bot.ps1` + `start-bot.ps1`
- Уважает `data/bot.sleeping` (режим сна)
- Лог: `data/watchdog.log`

**Task Scheduler:**
- `AI-Assistant-Bot-Start` — при входе в систему
- `AI-Assistant-Bot-Watchdog` — каждые 15 мин

**Lock:** `data/bot.lock` — предотвращает два экземпляра.
**409 Conflict:** автоматический restart polling через 15 сек.

**Sleep mode:** «пора домой», «выключись» → `bot.sleeping`, watchdog не рестартит.

---

## ВСЕ КОМАНДЫ БОТА

### Основные
| Команда | Описание |
|---------|----------|
| `/start` | Приветствие + меню (личка) / hint (группа) |
| `/help` | Полная справка |
| `/menu` | Главное меню |
| `/ping` | Проверка связи |

### Задачи
| `/tasks` | Список открытых |
| `/addtask текст` | Добавить |
| `/done N` | Выполнить |
| `/deltask N` | Удалить |

### Напоминания
| `/remind 18:00 текст` | Разовое |
| `/remind 25.06.2026 10:00 текст` | С датой |
| `/reminders` | Список |
| `/cancelreminder N` | Удалить |

### IKEA / Grandis
| `/watch QUERY` | В watchlist |
| `/watchlist` | Список |
| `/unwatch N` | Убрать |
| `/stats` | Статистика |
| `/find текст` | Поиск в данных |
| `/export` | Excel выгрузка |

### AI / Админ
| `/status` | Grok + Groq health |
| `/ai` | Режим AI |
| `/broadcast текст` | Рассылка в группу (owner only) |

### Обучение
| `/learn rule\|business\|fact текст` | Обучить |
| `/knowledge` | Что выучил |
| `/mode writer` | Режим копирайтера |

### Люди
| `/people` | Список коллег |
| `/ping @user текст` | Пинг в группу |

---

## ГОЛОСОВЫЕ И ТЕКСТОВЫЕ ФРАЗЫ (ТЕСТ-КЕЙСЫ)

### Задачи
```
поставь задачу купить молоко
поставь задачу отчёт до завтра
покажи мои задачи
готово купить молоко
выполни задачу 2
удали задачу 3
удали задачу три
удали задачу купить молоко
```

### Напоминания
```
напомни завтра в 10 оплатить счёт
удали напоминание 2
удали напоминание оплатить комуналку   # STT опечатки!
покажи напоминания
каждый день в 9:00 выпить воду
```

### Заметки
```
запиши заметку встреча с клиентом
удали заметку встреча
удали последнюю заметку
```

### Валюта и перевод
```
сколько будет 29 долларов
100 злотых в рублях
переведи на английский: добрый день
переведи на английский привет и сколько 29 долларов  # combo!
```

### Комбо (несколько действий)
```
поставь задачу молоко и какая погода завтра
добавь задачу звонок и напомни в 15:00 проверить почту
```

### IKEA
```
найди BILLY в икеа
поиск PAX шкаф
[фото ценника] → vision + search
```

### Чат
```
какая погода в минске
какой курс доллара
напиши пост про новую коллекцию IKEA
```

---

## ИСПРАВЛЕННЫЕ БАГИ (НЕ ЛОМАТЬ ПОВТОРНО)

| # | Баг | Файл | Решение |
|---|-----|------|---------|
| 1 | Калькулятор → wrong chat session | menu.ts | Отдельная currency session |
| 2 | Удаление задачи только по цифре | parse-id-token.ts | Словесные числа 1-10 |
| 3 | Удаление по названию не работало | tasks.ts, command-parse.ts | findOpenTasksByQuery |
| 4 | Напоминание по тексту + опечатки STT | reminders.ts, fuzzy-text.ts | fuzzyTextMatch |
| 5 | IKEA без реальных PLN | ikea-site-api.ts | Прямой API cdtapps |
| 6 | **Двойной ответ на голос** | media.ts | suppressReplyDisplay + один sendLongMessage |
| 7 | Валюта+перевод в одной фразе | command-parse.ts extractTranslatePortion | Split до Grok chat |
| 8 | NBRB fetch failures | currency.ts | Cache + batch API |
| 9 | Мигание консоли ~2 мин | watchdog-launch.vbs | Silent VBS, 15 min interval |
| 10 | Python IKEA button crash | — | Node bot, Python deprecated |
| 11 | 409 Conflict двойной polling | index.ts | schedulePollingRestart |

---

## ХРОНОЛОГИЯ РАБОТЫ С AI-АССИСТЕНТОМ

1. **Старт** — приветствие, обзор проекта ai-assistant-bot
2. **Fix calc session** — меню калькулятора вело в smart chat
3. **Обзор grandis_group-main** — архитектура legacy
4. **Merge Grandis + ai-assistant-bot** — единый Node бот
5. **AI stack** — Grok subscription + Groq STT only
6. **Model pool** — GROK_MODELS, GROQ_API_KEYS rotation
7. **Watchdog** — silent VBS, 15 min, убрано мигание
8. **Voice delete** — по номеру → по слову → по тексту
9. **IKEA API** — cdtapps вместо DuckDuckGo
10. **Voice multi-action** — split segments + combo
11. **Duplicate reply fix** — media.ts
12. **Currency+translate fix** — extractTranslatePortion
13. **Feature batch** — confirm delete, /status, /broadcast, NBRB cache
14. **Python deprecation** — npm scripts, LEGACY_PYTHON.md
15. **Log archive + reports** — data/archive/, WORK-REPORT.md
16. **Этот PROMPT-CONTEXT.md** — мастер-промпт

---

## BACKLOG (НЕ РЕАЛИЗОВАНО)

- [ ] Голосовая рассылка `/broadcast` (только текстовая команда сейчас)
- [ ] Перенос напоминания голосом («перенеси на завтра»)
- [ ] TTS — озвучка ответов бота
- [ ] Автотесты голосовых фраз (jest/vitest)
- [ ] IKEA: генерация КП (коммерческое предложение) для клиента
- [ ] Карточки клиентов в БД
- [ ] `.env.example` — дополнить всеми переменными из config.ts
- [ ] Admin broadcast variants (приоритет B из раннего плана)

---

## ПРАВИЛА РАЗРАБОТКИ ДЛЯ AI

1. **Читай файл перед правкой** — match style, imports `.js` extension
2. **ESM imports** — `import { x } from "./foo.js"` (не .ts)
3. **SQLite** — `DatabaseSync` from `node:sqlite`, prepared statements
4. **Не добавляй** новые npm deps без необходимости
5. **Голос** — всегда тестируй path: local regex → Grok JSON → execute
6. **Удаление по тексту** — всегда `needsDeleteConfirmation` для query-based
7. **Telegram HTML** — `parse_mode: "HTML"`, `sanitizeAssistantReply`
8. **Длинные ответы** — `sendLongMessage` (chunk по 4000)
9. **Thinking** — `ThinkingProgress` редактирует одно сообщение
10. **После изменений:**
    ```powershell
    npm run typecheck
    npm run win:repair
    npm run win:status
    ```
11. **Не коммить** `.env`, `data/assistant.db`, логи
12. **Не создавай** markdown файлы без запроса пользователя

---

## ОТЛАДКА

| Проблема | Куда смотреть |
|----------|---------------|
| Бот не отвечает | `npm run win:status`, `data/heartbeat.json` |
| Падения | `data/bot-crash.log` |
| Watchdog рестарты | `data/watchdog.log` |
| Голос не распознаёт | `data/voice-debug.log`, Groq ключ |
| Группа странно | `GROUP_DEBUG=1` → `data/group-debug.log` |
| 409 Conflict | Два экземпляра — `npm run win:stop`, убить лишние node |
| Grok лимит | `GROK_OVERFLOW`, подождать или grok login refresh |

**Полезные команды:**
```powershell
npm run win:logs
npm run win:report
npm run bg:logs
Get-Content data\voice-debug.log -Tail 20
Get-Content data\watchdog.log -Tail 20
```

---

## АРХИВЫ И ОТЧЁТЫ

| Файл | Описание |
|------|----------|
| `data/archive/2026-06-26-1332/` | Снимок логов |
| `data/archive/logs-archive-2026-06-26-1332.zip` | ZIP архив |
| `data/WORK-REPORT.md` | Краткий отчёт о работе |
| `data/PROMPT-CONTEXT.md` | Этот мастер-промпт |
| `~/.grok/sessions/.../updates.jsonl` | Полный транскрипт сессий с AI |

---

## ШАБЛОН НОВОЙ ЗАДАЧИ ДЛЯ AI

Скопируй и заполни:

```
Контекст: читай data/PROMPT-CONTEXT.md — это Telegram-бот Grandis Group на Node/TS.

Задача: [опиши что нужно]

Ограничения:
- Не трогать Python bot/
- Groq только для STT
- Минимальный diff
- Проверить typecheck + win:repair

Ожидаемое поведение:
- [фраза/команда] → [ответ/действие]

Файлы которые вероятно затронуты:
- [список]
```

---

## ПРИМЕРЫ ЗАДАЧ ДЛЯ ПРОДОЛЖЕНИЯ РАБОТЫ

**A. Новая голосовая команда:**
«Добавь голосовую команду "перенеси напоминание X на завтра" — парсинг в command-parse.ts + action reminder_reschedule в voice-intent.ts + handler в media.ts»

**B. Фикс регрессии:**
«Голос "какая погода" отвечает дважды — проверь media.ts ветки structured/chat, убедись что handleSmartChat вызывается один раз»

**C. IKEA фича:**
«После поиска IKEA предлагать кнопку "Сохранить в КП" — набросок текста для клиента через Grok»

**D. Инфра:**
«Watchdog рестартит слишком часто — проанализируй watchdog.log и heartbeat, увеличь tolerance»

**E. Тесты:**
«Добавь vitest тесты для parseIdToken, fuzzyTextMatch, tryParseDeleteReminderByText»

---

*Конец мастер-промпта. Версия 26.06.2026. Проект: ai-assistant-bot / Grandis Group / @nupomogi_bot.*