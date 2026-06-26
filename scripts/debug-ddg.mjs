const q = "курс доллара";
const html = await (
  await fetch(`https://lite.duckduckgo.com/lite/?q=${encodeURIComponent(q)}`, {
    headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)" },
  })
).text();

const linkRegex =
  /<a[^>]*class=['"]result-link['"][^>]*href=['"]([^'"]+)['"][^>]*>([\s\S]*?)<\/a>/gi;
const snippetRegex =
  /<td[^>]*class=['"]result-snippet['"][^>]*>([\s\S]*?)<\/td>/gi;

const links = [...html.matchAll(linkRegex)];
const snippets = [...html.matchAll(snippetRegex)];

console.log("links", links.length, "snippets", snippets.length);

const idx = html.indexOf("result-snippet");
console.log("sample HTML:\n", html.slice(Math.max(0, idx - 800), idx + 400));

for (let i = 0; i < Math.min(3, snippets.length); i++) {
  const snippet = snippets[i][1].replace(/<[^>]+>/g, " ").trim();
  console.log(`\n${i + 1}. ${snippet.slice(0, 200)}`);
}