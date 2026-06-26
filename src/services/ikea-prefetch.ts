import { fetchIkeaPlSearch, ikeaSearchToWebResult } from "./ikea-pl-search.js";
import { formatIkeaSiteBlock } from "./ikea-site-api.js";
import { searchWeb } from "./web-search.js";
import { formatWebContext } from "./web-search.js";

const IKEA_PROMO_KW = [
  "акци",
  "скидк",
  "распродаж",
  "предложени",
  "новинк",
  "sale",
  "promocj",
  "discount",
  "offer",
];
const IKEA_KW = ["икеа", "ikea"];
const PRODUCT_RE = /\b[A-ZÄÅÖ]{3,}\b/;

export interface IkeaPrefetchIntent {
  kind: "ikea" | "web";
  query: string;
}

export function detectIkeaPrefetchIntent(text: string): IkeaPrefetchIntent | null {
  const t = text.toLowerCase();
  const hasIkea = IKEA_KW.some((k) => t.includes(k));

  if (hasIkea && IKEA_PROMO_KW.some((k) => t.includes(k))) {
    return { kind: "web", query: `IKEA Polska ${text} promocje aktualne` };
  }

  if (hasIkea) {
    return { kind: "ikea", query: text };
  }

  if (/\b\d{8}\b/.test(text)) {
    return { kind: "ikea", query: text };
  }

  const caps = text.match(PRODUCT_RE);
  if (caps && text.split(/\s+/).length <= 3) {
    return { kind: "ikea", query: text };
  }

  return null;
}

export async function prefetchIkeaContext(text: string): Promise<string | null> {
  const intent = detectIkeaPrefetchIntent(text);
  if (!intent) return null;

  try {
    if (intent.kind === "ikea") {
      const search = await fetchIkeaPlSearch(intent.query);
      if (!search.site && !search.web) return null;
      const siteBlock = search.site ? `${formatIkeaSiteBlock(search.site)}\n\n` : "";
      const web = ikeaSearchToWebResult(search);
      const webBlock = web ? formatWebContext(web) : "";
      return `\n\n[Автопоиск IKEA «${intent.query}»]:\n${siteBlock}${webBlock}`.trim();
    }

    const search = await searchWeb(intent.query);
    if (!search) return null;
    return `\n\n[Автопоиск в интернете «${intent.query}»]:\n${formatWebContext(search)}`;
  } catch {
    return null;
  }
}