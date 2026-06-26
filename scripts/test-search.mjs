const q = "курс доллара беларусь";
const html = await (
  await fetch(`https://lite.duckduckgo.com/lite/?q=${encodeURIComponent(q)}`, {
    headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)" },
  })
).text();

const snippets = [...html.matchAll(/<td class="result-snippet"[^>]*>([\s\S]*?)<\/td>/gi)];
console.log("snippets", snippets.length);
for (const [i, m] of snippets.slice(0, 3).entries()) {
  console.log(i + 1, m[1].replace(/<[^>]+>/g, "").trim().slice(0, 200));
}

const wikiUrl =
  "https://ru.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=" +
  encodeURIComponent(q) +
  "&prop=extracts|info&inprop=url&exintro=1&explaintext=1&exsentences=4&format=json&gsrlimit=3";
const wiki = await (await fetch(wikiUrl, { headers: { "User-Agent": "Bot/1.0" } })).json();
for (const p of Object.values(wiki.query?.pages ?? {})) {
  console.log("WIKI:", p.title, p.extract?.slice(0, 150));
}