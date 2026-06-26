# Отчёт о проделанной работе — ai-assistant-bot

**Дата архива:** 26 июня 2026, 13:32  
**Проект:** `C:\Users\User\Desktop\ai-assistant-bot`  
**Бот в Telegram:** @nupomogi_bot («Ai Alex»)  
**Статус на момент архива:** процесс RUNNING, PID 25908, heartbeat healthy

---

## 1. Краткое резюме

За время совместной работы проект превратился из разрозненных Python/Node заготовок в **единый Node.js/TypeScript Telegram-бот** для Grandis Group: голосовые команды, задачи с дедлайнами, напоминания (в т.ч. повторяющиеся), IKEA-поиск по реальному API Польши, watchlist цен, Excel-экспорт, умный чат на Grok, STT на Groq Whisper, автозапуск и watchdog на Windows.

Python-бот (`bot/`) **снят с эксплуатации** — все функции перенесены в `src/`.

---

## 2. Хронология работ (по этапам)

### Этап 1 — Старт и диагностика
- Исправлена маршрутизация сессии **калькулятора** в умный чат (меню вело не туда).
- Проведён обзор архитектуры репозитория `grandis_group-main` для понимания бизнес-логики.

### Этап 2 — Объединение Grandis + ai-assistant-bot
Слияние возможностей в один Node-бот:
- Голосовые сообщения (Groq Whisper → разбор → действия).
- Фото IKEA (Grok Vision + поиск на ikea.com/pl).
- Watchlist цен IKEA PL.
- Задачи с датами выполнения, inline-кнопки в списке задач.
- Excel/CSV экспорт статистики.
- Повторяющиеся напоминания.
- Индикатор «думаю» в Telegram при долгих запросах.

### Этап 3 — AI-стек и инфраструктура
- **Grok** — основной мозг (`GROK_BACKEND=subscription`, вход через `grok login`).
- **Groq** — только распознавание голоса (Whisper), не чат.
- Пул моделей Grok (`GROK_MODELS`) и ротация ключей Groq (`GROQ_API_KEYS`).
- Запасные провайдеры при лимитах Grok (`GROK_OVERFLOW=gemini,openrouter`).
- Убрано мигание синей иконки консоли: watchdog через **тихий VBS**, интервал **15 минут** (`WATCHDOG_INTERVAL_MIN=15`).
- PM2 + PowerShell-скрипты автозапуска (`AI-Assistant-Bot-Start`, `AI-Assistant-Bot-Watchdog`).

### Этап 4 — Голосовые команды (итерации)
| Проблема | Решение |
|----------|---------|
| Удаление только по номеру | Поддержка словесных чисел («три» → 3) |
| «удали задачу купить молоко» не работало | Удаление/выполнение по тексту + fuzzy-match |
| «удали напоминание оплатить комуналку» | Удаление напоминания по тексту, толерантность к опечаткам STT |
| Один голосовой вопрос → **два одинаковых ответа** | Исправлен двойной send в `media.ts` |
| «29 долларов» + перевод в одной фразе | Локальный `convert` + `translate` через `extractTranslatePortion` |
| Смешение валюты и чата | `tryParseCurrencyImplicit` до отправки в Grok |

### Этап 5 — IKEA
- Переход с DuckDuckGo на **прямой API** `sik.search.blue.cdtapps.com` (ikea.com/pl).
- Реальные цены в **PLN**, ссылки на товары.
- Файлы: `ikea-site-api.ts`, `ikea-pl-search.ts`, `ikea-prefetch.ts`.

### Этап 6 — Пакет функций (пункты 1, 2, 9–16 из списка)
- Мульти-действия в одной голосовой фразе.
- Подтверждение удаления (задачи/напоминания/заметки).
- `/status` — здоровье Grok/Groq.
- `/broadcast` — рассылка владельца в группу.
- Курсы NBRB с кэшем и batch-fallback.
- Voice debug log (`data/voice-debug.log` — создаётся при голосовых).
- Делегирование задач коллегам по имени.

### Этап 7 — Миграция с Python
- Скрипты `python:*` помечены DEPRECATED.
- `scripts/LEGACY_PYTHON.md` — указание использовать `npm run start`.
- Последние записи в `bot.log` от 26.06 — ошибка старого Python (`AttributeError: IKEA`); актуальный бот — Node.

---

## 3. Текущая архитектура

```
Telegram (grammy)
    │
    ├── handlers/
    │   ├── commands.ts      — /start, /help, /tasks, /status, IKEA, watchlist…
    │   ├── media.ts         — голос и фото
    │   ├── messages.ts      — текстовые сообщения, smart chat
    │   ├── menu.ts          — кнопочное меню
    │   ├── task-inline.ts   — inline-кнопки задач
    │   ├── voice-confirm.ts — подтверждение удалений
    │   └── broadcast.ts     — /broadcast для владельца
    │
    ├── services/
    │   ├── grok.ts, grok-cli.ts     — чат (подписка/API)
    │   ├── groq-stt.ts              — Whisper STT, 3 модели
    │   ├── voice-intent.ts          — JSON-парсер намерений
    │   ├── command-parse.ts         — regex + эвристики
    │   ├── smart-assistant.ts       — умный чат + веб
    │   ├── tasks, reminders, notes    — CRUD + *ByTarget
    │   ├── ikea-pl-search.ts          — поиск IKEA PL
    │   ├── currency.ts                — NBRB API
    │   ├── watchlist.ts               — отслеживание цен
    │   ├── recurring-reminders.ts     — повторяющиеся
    │   └── stats-export.ts            — Excel/CSV
    │
    └── data/assistant.db (SQLite)
```

### Cron-задачи (node-cron)
- Напоминания по расписанию.
- Повторяющиеся напоминания.
- Утренний брифинг (будни).
- Дедлайны задач.
- Watchlist — проверка цен IKEA.
- Обновление устаревших web-фактов.

---

## 4. Реализованные возможности

### Задачи
- Добавление текстом и голосом, с дедлайном («сегодня», «завтра», `ДД.ММ.ГГГГ`).
- Список, выполнение (`/done`, «готово купить молоко»), удаление по номеру или тексту.
- Inline-кнопки в списке.
- Уведомления о приближающихся дедлайнах.

### Напоминания
- Разовые: `/remind 18:00 встреча`, голос «напомни завтра в 10 оплатить счёт».
- Повторяющиеся (cron в БД).
- Удаление по номеру или по тексту (fuzzy).
- Подтверждение перед удалением.

### Заметки
- Добавление, список, удаление по номеру/тексту/«последняя».

### Голос
- STT: Groq Whisper (`whisper-large-v3`, ротация моделей и ключей).
- Парсинг: локальные regex + Grok JSON-массив действий.
- Несколько действий в одной фразе.
- Логирование пайплайна в `data/voice-debug.log`.

### IKEA / Grandis
- Поиск товаров IKEA PL с ценами.
- Фото → Grok Vision → артикул/описание → поиск.
- Watchlist: `/watch BILLY`, `/watchlist`.
- Статистика `/stats`, поиск `/find`, экспорт `/export`.

### Умный чат
- Grok subscription + опционально веб-поиск.
- Погода, курсы, перевод, калькулятор.
- Режимы обучения (`/learn`, `/mode`).
- Память диалога (история в SQLite).

### Администрирование
- `/status` — Grok/Groq health.
- `/broadcast текст` — только OWNER_ID.
- Watchdog + heartbeat (`data/heartbeat.json`).
- `npm run win:repair` — перезапуск и починка.

---

## 5. Исправленные баги (полный список)

1. Калькулятор открывал не ту сессию чата.
2. Голосовое удаление задач только по цифре, не по слову «три».
3. Удаление задачи/напоминания по названию не находило запись.
4. Опечатки STT: «наоминание», «комуналку» — добавлен fuzzy-match.
5. IKEA искал через DDG без реальных PLN — заменён на API ikea.com/pl.
6. Дублирование ответа на голосовой вопрос (погода ×2).
7. Смешение конвертации валют и перевода в одной голосовой фразе.
8. Падения fetch курсов NBRB — кэш + batch API.
9. Мигание консоли каждые ~2 мин — тихий VBS, интервал 15 мин.
10. Python-бот падал на кнопке IKEA (`AttributeError`) — заменён Node-ботом.

---

## 6. Ключевые файлы (созданные/изменённые)

| Область | Файлы |
|---------|-------|
| Голос | `src/services/voice-intent.ts`, `command-parse.ts`, `voice-context.ts`, `voice-debug.ts`, `voice-pending.ts` |
| Обработчики | `src/handlers/media.ts`, `voice-confirm.ts`, `broadcast.ts`, `commands.ts` |
| IKEA | `src/services/ikea-site-api.ts`, `ikea-pl-search.ts`, `ikea-prefetch.ts` |
| Валюта | `src/services/currency.ts`, `currency-converter.ts` |
| Задачи/напоминания | `src/services/tasks.ts`, `reminders.ts`, `notes.ts` |
| Fuzzy | `src/utils/fuzzy-text.ts`, `parse-id-token.ts` |
| AI | `src/services/grok.ts`, `groq-stt.ts`, `model-pool.ts`, `ai-health.ts` |
| Инфра | `scripts/watchdog.ps1`, `watchdog-launch.vbs`, `repair-bot.ps1`, `ecosystem.config.cjs` |
| БД | `src/db/database.ts`, `data/assistant.db` |

---

## 7. Конфигурация (.env)

```env
TELEGRAM_BOT_TOKEN=...
GROK_BACKEND=subscription          # grok login, без xai-ключа
GROQ_API_KEY=...                   # только голос
GROQ_API_KEYS=...                  # опционально, ротация
GROK_MODELS=grok-3-mini,grok-3
GROK_OVERFLOW=gemini,openrouter
WATCHDOG_INTERVAL_MIN=15
TZ=Europe/Moscow
OWNER_ID=...                       # для /broadcast
GROUP_TRIGGER_WORDS=бот,помощь,задача,алекс
FAST_AI=0                          # по умолчанию всё через Grok
```

---

## 8. Команды бота

| Команда | Назначение |
|---------|------------|
| `/start`, `/menu`, `/help` | Старт и справка |
| `/tasks`, `/addtask`, `/done`, `/deltask` | Задачи |
| `/remind`, `/reminders`, `/cancelreminder` | Напоминания |
| `/watch`, `/watchlist` | IKEA watchlist |
| `/stats`, `/find`, `/export` | Статистика и выгрузка |
| `/status`, `/ai` | Состояние AI |
| `/broadcast` | Рассылка (владелец) |
| `/learn`, `/knowledge`, `/mode` | Обучение и режимы |

---

## 9. Голосовые фразы (проверенные сценарии)

- «удали задачу 3» / «удали задачу три» / «удали задачу купить молоко»
- «удали напоминание оплатить комуналку»
- «сколько будет 29 долларов»
- «переведи на английский: текст и сколько 29 долларов»
- «поставь задачу молоко и какая погода завтра»
- «покажи мои задачи» / «покажи напоминания»
- «готово купить молоко»
- «найди BILLY в IKEA»

---

## 10. Архив логов (этот снимок)

**Папка:** `data/archive/2026-06-26-1332/`  
**ZIP:** `data/archive/logs-archive-2026-06-26-1332.zip`

| Файл | Размер | Описание |
|------|--------|----------|
| `watchdog.log` | ~12 KB | Проверки и перезапуски watchdog |
| `bot.log` | ~10 KB | Основной лог (в т.ч. старый Python) |
| `bot-crash.log` | ~550 KB | История падений/ошибок |
| `bot-err.log` | 0 | Пустой на момент архива |
| `bot-stdout.log` | 328 B | Stdout Node-процесса |
| `bot-stderr.log` | 0 | Пустой |
| `group-debug.log` | ~15 KB | Отладка групповых сообщений |
| `heartbeat.json` | 45 B | PID и timestamp heartbeat |
| `assistant.db.snapshot` | 240 KB | Копия SQLite БД |

**Не включено в архив (живые файлы):** `bot.pid`, `bot.lock`, `assistant.db-wal/shm` — блокировки активного процесса.

**Создаётся при использовании голоса:** `data/voice-debug.log` (на момент архива отсутствовал).

---

## 11. Как управлять ботом

```powershell
cd C:\Users\User\Desktop\ai-assistant-bot

npm run win:status    # краткий статус
npm run win:report    # полный отчёт
npm run win:logs      # логи watchdog
npm run win:repair    # починка + перезапуск
npm run win:start     # запуск
npm run win:stop      # остановка
npm run typecheck     # проверка TypeScript
```

Автозадачи Windows: `AI-Assistant-Bot-Start`, `AI-Assistant-Bot-Watchdog` — состояние **Ready**.

---

## 12. Что обсуждалось, но не реализовано

- Голосовая рассылка админу (есть только `/broadcast` командой).
- Перенос напоминания голосом («перенеси на завтра»).
- TTS — озвучка ответов.
- Автотесты голосовых фраз.
- IKEA: черновик КП для клиента, карточки клиентов.
- Приоритет B из раннего плана — частично закрыт через `/broadcast`.

---

## 13. История сессии с ассистентом

Полный транскрипт диалога (6378 записей) сохранён системой Grok:

```
C:\Users\User\.grok\sessions\C%3A%5CUsers%5CUser%5CDesktop%5Cai-assistant-bot\019f028b-afcd-75b0-a4f1-d0ad44a8da51\updates.jsonl
```

---

## 14. Состояние на 26.06.2026 13:33

| Параметр | Значение |
|----------|----------|
| Процесс | RUNNING, pid=25908 |
| Heartbeat | healthy, age ~9s |
| Grok | subscription, auth OK |
| Groq | настроен (голос) |
| БД | assistant.db, 240 KB |
| Typecheck | проходил успешно |

---

*Отчёт сформирован автоматически по итогам всей совместной работы над проектом ai-assistant-bot.*