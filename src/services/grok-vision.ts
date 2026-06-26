import fs from "node:fs";
import path from "node:path";
import { config } from "../config.js";
import * as grokCli from "./grok-cli.js";

const IKEA_VISION_PROMPT =
  "Это фото товара или ценника IKEA. " +
  "Извлеки артикул (8 цифр) и/или название товара. " +
  "Ответь ТОЛЬКО в формате: АРТИКУЛ: 12345678 | НАЗВАНИЕ: BILLY\n" +
  "Если артикула нет — напиши только НАЗВАНИЕ. " +
  "Если это не товар IKEA — ответь: НЕТ ДАННЫХ";

function useSubscriptionVision(): boolean {
  return (
    config.grokBackend === "subscription" ||
    (config.grokBackend === "auto" && !config.grokApiKey && grokCli.hasSubscriptionAuth())
  );
}

async function analyzeViaApi(imageB64: string): Promise<string> {
  if (!config.grokApiKey) {
    throw new Error("GROK_API_KEY не настроен для анализа фото");
  }

  const model = config.grokVisionModel;
  const resp = await fetch(config.grokApiUrl, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.grokApiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      messages: [
        {
          role: "user",
          content: [
            {
              type: "image_url",
              image_url: {
                url: `data:image/jpeg;base64,${imageB64}`,
                detail: "high",
              },
            },
            { type: "text", text: IKEA_VISION_PROMPT },
          ],
        },
      ],
      temperature: 0.2,
      max_tokens: 200,
    }),
  });

  if (!resp.ok) {
    const err = await resp.text();
    throw new Error(`Grok vision: ${err.slice(0, 300)}`);
  }

  const data = (await resp.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const text = data.choices?.[0]?.message?.content?.trim();
  if (!text) throw new Error("Grok vision вернул пустой ответ");
  return text;
}

/** Анализ фото IKEA — через Grok (подписка CLI или API). */
export async function analyzeIkeaPhotoGrok(imageB64: string): Promise<string> {
  if (useSubscriptionVision()) {
    const tmpPath = path.join(
      config.projectDir,
      "data",
      `photo-${Date.now()}.jpg`
    );
    fs.writeFileSync(tmpPath, Buffer.from(imageB64, "base64"));
    try {
      return await grokCli.analyzeImageViaSubscription(tmpPath, IKEA_VISION_PROMPT);
    } finally {
      fs.unlinkSync(tmpPath);
    }
  }

  return analyzeViaApi(imageB64);
}