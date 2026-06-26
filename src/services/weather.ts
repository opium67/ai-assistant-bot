import type { SearchHit } from "./web-search.js";

const USER_AGENT = "GrandisGroupBot/1.0 (Telegram assistant)";
const DEFAULT_CITY = "Minsk";

const CITY_ALIASES: Record<string, string> = {
  минск: "Minsk",
  минске: "Minsk",
  беларус: "Minsk",
  беларуси: "Minsk",
  рб: "Minsk",
  варшав: "Warsaw",
  варшаве: "Warsaw",
  польш: "Warsaw",
  польше: "Warsaw",
  москв: "Moscow",
  москве: "Moscow",
  киев: "Kyiv",
  киеве: "Kyiv",
  гомел: "Gomel",
  гомеле: "Gomel",
  брест: "Brest",
  бресте: "Brest",
  витебск: "Vitebsk",
  витебске: "Vitebsk",
  могилев: "Mogilev",
  могилеве: "Mogilev",
  могилёв: "Mogilev",
  могилёве: "Mogilev",
};

const CITY_LABELS: Record<string, string> = {
  Minsk: "Минск",
  Warsaw: "Варшава",
  Moscow: "Москва",
  Kyiv: "Киев",
  Gomel: "Гомель",
  Brest: "Брест",
  Vitebsk: "Витебск",
  Mogilev: "Могилёв",
};

export interface WeatherData {
  city: string;
  cityLabel: string;
  tempC: number;
  feelsLikeC: number;
  description: string;
  humidity: number;
  windKmph: number;
  todayHigh?: number;
  todayLow?: number;
  tomorrowHigh?: number;
  tomorrowLow?: number;
  tomorrowDesc?: string;
  updatedAt: string;
}

export function looksLikeWeatherQuery(text: string): boolean {
  return /погод|температур|градус|°|дожд|снег|ветер|осадк|прогноз|мороз|жарко|холодно|тепло\s+сегодня|сколько\s+градус/i.test(
    text
  );
}

export function parseWeatherLocation(text: string): string {
  const lower = text.toLowerCase();

  for (const [alias, city] of Object.entries(CITY_ALIASES)) {
    if (lower.includes(alias)) return city;
  }

  const inCity = lower.match(/(?:в|во?)\s+([а-яё][а-яё-]{2,})/i);
  if (inCity?.[1]) {
    const word = inCity[1].toLowerCase();
    for (const [alias, city] of Object.entries(CITY_ALIASES)) {
      if (word.startsWith(alias) || alias.startsWith(word)) return city;
    }
    const latin = inCity[1].replace(/[^a-zA-Z]/g, "");
    if (latin.length >= 3) {
      return latin.charAt(0).toUpperCase() + latin.slice(1).toLowerCase();
    }
  }

  return DEFAULT_CITY;
}

interface WttrResponse {
  current_condition?: Array<{
    temp_C?: string;
    FeelsLikeC?: string;
    weatherDesc?: Array<{ value?: string }>;
    humidity?: string;
    windspeedKmph?: string;
  }>;
  weather?: Array<{
    date?: string;
    maxtempC?: string;
    mintempC?: string;
    hourly?: Array<{
      weatherDesc?: Array<{ value?: string }>;
    }>;
  }>;
  nearest_area?: Array<{
    areaName?: Array<{ value?: string }>;
  }>;
}

async function fetchWeatherOnce(city: string): Promise<WeatherData | null> {
  try {
    const url = `https://wttr.in/${encodeURIComponent(city)}?lang=ru&format=j1`;
    const res = await fetch(url, {
      headers: { "User-Agent": USER_AGENT },
      signal: AbortSignal.timeout(12_000),
    });

    if (!res.ok) return null;

    const data = (await res.json()) as WttrResponse;
    const cur = data.current_condition?.[0];
    if (!cur?.temp_C) return null;

    const resolvedCity =
      data.nearest_area?.[0]?.areaName?.[0]?.value ?? city;
    const today = data.weather?.[0];
    const tomorrow = data.weather?.[1];
    const noonToday = today?.hourly?.[4]?.weatherDesc?.[0]?.value;
    const noonTomorrow = tomorrow?.hourly?.[4]?.weatherDesc?.[0]?.value;

    return {
      city: resolvedCity,
      cityLabel: CITY_LABELS[resolvedCity] ?? resolvedCity,
      tempC: Number(cur.temp_C),
      feelsLikeC: Number(cur.FeelsLikeC ?? cur.temp_C),
      description: cur.weatherDesc?.[0]?.value ?? noonToday ?? "—",
      humidity: Number(cur.humidity ?? 0),
      windKmph: Number(cur.windspeedKmph ?? 0),
      todayHigh: today?.maxtempC ? Number(today.maxtempC) : undefined,
      todayLow: today?.mintempC ? Number(today.mintempC) : undefined,
      tomorrowHigh: tomorrow?.maxtempC ? Number(tomorrow.maxtempC) : undefined,
      tomorrowLow: tomorrow?.mintempC ? Number(tomorrow.mintempC) : undefined,
      tomorrowDesc: noonTomorrow,
      updatedAt: new Date().toISOString(),
    };
  } catch (error) {
    console.error(`fetchWeatherOnce(${city}) failed:`, error);
    return null;
  }
}

export async function fetchWeather(city: string): Promise<WeatherData | null> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const data = await fetchWeatherOnce(city);
    if (data) return data;
    if (attempt === 0) await new Promise((r) => setTimeout(r, 800));
  }
  return null;
}

function weatherEmoji(desc: string, temp: number): string {
  const d = desc.toLowerCase();
  if (/снег|метел/.test(d)) return "❄️";
  if (/дожд|ливн|морос/.test(d)) return "🌧";
  if (/гроз/.test(d)) return "⛈";
  if (/туман|дымк/.test(d)) return "🌫";
  if (/ясн|солнеч|сухо/.test(d)) return "☀️";
  if (/облач|пасмур/.test(d)) return "☁️";
  if (temp >= 25) return "🌤";
  if (temp <= 0) return "🥶";
  return "🌡";
}

export function formatWeatherReply(data: WeatherData): string {
  const icon = weatherEmoji(data.description, data.tempC);
  const lines = [
    `${icon} Погода в ${data.cityLabel} (сейчас):`,
    "",
    `🌡 ${data.tempC}°C (ощущается ${data.feelsLikeC}°C)`,
    `☁️ ${data.description}`,
    `💨 Ветер ${data.windKmph} км/ч`,
    `💧 Влажность ${data.humidity}%`,
  ];

  if (data.todayHigh !== undefined && data.todayLow !== undefined) {
    lines.push(`📅 Сегодня: ${data.todayLow}°…${data.todayHigh}°C`);
  }

  if (
    data.tomorrowHigh !== undefined &&
    data.tomorrowLow !== undefined &&
    data.tomorrowDesc
  ) {
    lines.push(
      `📅 Завтра: ${data.tomorrowLow}°…${data.tomorrowHigh}°C, ${data.tomorrowDesc}`
    );
  }

  return lines.join("\n");
}

export function weatherToSearchHit(data: WeatherData): SearchHit {
  return {
    title: `Погода: ${data.cityLabel}`,
    snippet: `${data.tempC}°C, ${data.description}. Ветер ${data.windKmph} км/ч, влажность ${data.humidity}%.`,
    url: `https://wttr.in/${encodeURIComponent(data.city)}`,
    source: "wttr.in",
  };
}

export function weatherToWebContext(data: WeatherData): string {
  return `[wttr.in] ${data.cityLabel}\n${formatWeatherReply(data)}`;
}

export async function resolveWeatherFromQuery(
  query: string
): Promise<WeatherData | null> {
  if (!looksLikeWeatherQuery(query)) return null;
  const city = parseWeatherLocation(query);
  return fetchWeather(city);
}