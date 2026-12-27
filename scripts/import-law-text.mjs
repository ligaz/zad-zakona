/**
 * Импорт на консолидиран текст на закон от Министерството на правосъдието.
 *
 * Източник: https://justice.government.bg/home/normdoc/<docId> — консолидирана
 * редакция с бележки „(Изм. – ДВ, бр. N от ГГГГ г.)“ към всяка разпоредба.
 * robots.txt на сайта разрешава достъпа. Министерството публикува само част от
 * законите; за останалите сайтът връща 500 → за тях няма пълен текст. Правно
 * обвързващ е само текстът в Държавен вестник (виж docs/data-pipeline.md).
 *
 * Употреба:
 *   curl -fsL -o page.html https://justice.government.bg/home/normdoc/<docId>
 *   node scripts/import-law-text.mjs <lawId> <docId> --file page.html
 *   (curl, а не fetch: сървърът не праща междинния TLS сертификат и Node отказва
 *   връзката; НЕ изключвай проверката на сертификата)
 *
 * Изход: data/texts/<lawId>.json
 *   { lawId, title, source: { name, url, savedAt }, asOf: { dv, date } | null,
 *     original: { dv, date } | null, blocks: [{ kind, id, title?, paras: string[] }] }
 * kind: part (част) | portion (дял) | heading (глава) | section (раздел) | article (член) |
 *       edicts (група §§: допълнителни/преходни/заключителни) | edict (§)
 *
 * Бележките НЕ се парсват тук — правят се при build (lib/law-text.ts), за да
 * се връзват с актуалния amendments.json без повторен импорт.
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";

const [lawId, docId] = process.argv.slice(2);
const fileIdx = process.argv.indexOf("--file");
const file = fileIdx > 0 ? process.argv[fileIdx + 1] : null;
if (!lawId || !/^-?\d+$/.test(docId ?? "") || !file) {
  console.error("Употреба: node scripts/import-law-text.mjs <lawId> <docId> --file <page.html>");
  process.exit(2);
}

const laws = JSON.parse(readFileSync("data/laws.json", "utf8"));
if (!laws.some((l) => l.id === lawId)) {
  console.error(`Няма закон „${lawId}“ в data/laws.json`);
  process.exit(2);
}

const url = `https://justice.government.bg/home/normdoc/${docId}`;
const html = readFileSync(file, "utf8");

const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", bdquo: "„", ldquo: "“", rdquo: "”", ndash: "–", mdash: "—", sect: "§" };
const decode = (s) =>
  s
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n) => ENT[n.toLowerCase()] ?? m);

/** HTML фрагмент → чист текст (без препратки/бутони, <br> → нов ред). */
const text = (s) =>
  decode(
    s
      .replace(/<!--[\s\S]*?-->/g, "")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/t[dh]>/gi, " | ")
      .replace(/<\/tr>/gi, "\n")
      .replace(/<[^>]+>/g, "")
      .replace(/\/?span>/g, "") // счупени тагове в изходния HTML („Чл. 23а./span>.“)
  )
    .replace(/[ \t ]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{2,}/g, "\n")
    .trim();

const KINDS = {
  Part: "part",
  Portion: "portion",
  Heading: "heading",
  Section: "section",
  UnderSection: "section", // „Подраздел“
  Article: "article",
  FinalEdicts: "edicts",
  TransitionalFinalEdicts: "edicts",
  AdditionalEdicts: "edicts",
  TransitionalEdicts: "edicts",
  FinalEdictsArticle: "edict",
};

// Заглавие на документа
const titleM = html.match(/class="TitleDocument"[^>]*>\s*<p class="Title">([\s\S]*?)<\/p>/);
const title = titleM ? text(titleM[1]) : null;

// „Актуален към“ — последният активен елемент в историята на редакциите
const hist = html.match(/class="HistoryOfDocument"[\s\S]*?<\/div>/);
let asOf = null;
let original = null; // първото обнародване („Обн. ДВ. бр. 19 от 5 Март 2014г.“)
if (hist) {
  const items = [...text(hist[0].replace(/\\"/g, '"')).matchAll(/(?:изм|доп|обн)\.?\s*ДВ\.?\s*бр\.\s*(\d+)\s*от\s*(\d{1,2}\s+\S+\s+\d{4})/gi)];
  const first = items[0];
  if (first) original = { dv: `ДВ, бр. ${first[1]}/${first[2].match(/\d{4}/)[0]}`, date: first[2] };
  const last = items.at(-1);
  if (last) {
    const y = last[2].match(/\d{4}/)[0];
    asOf = { dv: `ДВ, бр. ${last[1]}/${y}`, date: last[2] };
  }
}

// Блокове: <div class="X" id="i_N" … xmlns=""> … до бутоните/следващия блок
// ВСИЧКИ блокове на документа са граници (иначе непознат блок — напр. „Part“ или
// „PreHistory“ с „Проект: …“ — се залепва към предишния); пазим само познатите.
const SKIP = new Set(["HistoryOfDocument", "PreHistory", "TitleDocument"]);
const blockRe = /<div class="(\w+)" id="([^"]+)"[^>]*xmlns="">/g;
const starts = [...html.matchAll(blockRe)];
const unknown = new Set(starts.map((m) => m[1]).filter((c) => !KINDS[c] && !SKIP.has(c)));
if (unknown.size) console.warn(`⚠ непознати блокове (пропуснати): ${[...unknown].join(", ")}`);
const blocks = [];
for (let i = 0; i < starts.length; i++) {
  const m = starts[i];
  if (!KINDS[m[1]]) continue;
  const from = m.index + m[0].length;
  const to = i + 1 < starts.length ? starts[i + 1].index : html.length;
  let body = html.slice(from, to);
  const cut = body.search(/<div id="buttons_/);
  if (cut >= 0) body = body.slice(0, cut);
  body = body
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<script[\s\S]*?<\/script>/gi, "");

  let kind = KINDS[m[1]];
  const t = body.match(/<p class="Title">([\s\S]*?)<\/p>/);
  const blockTitle = t ? text(t[1]) : undefined;
  if (t) body = body.replace(t[0], "");
  // НК: „ОБЩА ЧАСТ“ / „ОСОБЕНА ЧАСТ“ са маркирани като Heading, но са части
  if (kind === "heading" && /^(обща|особена) част$/i.test(blockTitle ?? "")) kind = "part";
  // НК: „Допълнителна/Особена разпоредба“ в края на глава също са Heading → група §§
  if (kind === "heading" && /^(допълнителн|особен|преходн|заключителн)\S*\s+разпоредб/i.test(blockTitle ?? "")) {
    kind = "edicts";
  }

  const paras = [];
  // Таблици — като един параграф с редове
  body = body.replace(/<table[\s\S]*?<\/table>/gi, (tbl) => {
    paras.push(text(tbl));
    return "";
  });
  for (const d of body.matchAll(/<div>([\s\S]*?)<\/div>/g)) {
    const p = text(d[1]);
    if (p) paras.push(p);
  }
  if (!blockTitle && paras.length === 0) continue;
  // Справки на източника — не са част от текста на закона: свързани актове от ЕС;
  // „Проект: 354-01-96/…“ (препратка към законопроекта преди текста на ИК)
  if (blockTitle?.startsWith("Релевантни актове")) continue;
  if (!blockTitle && paras.length === 1 && /^(Проект:|Таблица за съответствие)/.test(paras[0])) continue;
  blocks.push({ kind, id: m[2], ...(blockTitle ? { title: blockTitle } : {}), paras });
}

const out = {
  lawId,
  title,
  source: {
    name: "Министерство на правосъдието",
    url,
    savedAt: new Date().toISOString().slice(0, 10),
  },
  asOf,
  original,
  blocks,
};

mkdirSync("data/texts", { recursive: true });
const dest = `data/texts/${lawId}.json`;
writeFileSync(dest, JSON.stringify(out) + "\n");
const counts = blocks.reduce((a, b) => ((a[b.kind] = (a[b.kind] ?? 0) + 1), a), {});
console.log(`${dest}: ${title} · ${JSON.stringify(counts)} · към ${asOf?.dv ?? "?"}`);
