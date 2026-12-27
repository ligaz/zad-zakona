/**
 * Пълен (консолидиран) текст на закон + връзка на бележките „(Изм. – ДВ, бр. N
 * от ГГГГ г.)“ към курираните изменения. САМО ЗА СЪРВЪРА (чете data/texts/ с fs
 * при build) — клиентски страници не го импортират.
 *
 * Гранулярност: разпоредба (член / алинея / точка / §). Бележките на източника
 * казват КОЯ разпоредба е пипната от кой брой на ДВ, не кои думи — затова не
 * оцветяваме отделни думи (би било измислено).
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { amendments } from "./data";
import type { Amendment } from "./types";

export type BlockKind = "part" | "portion" | "heading" | "section" | "article" | "edicts" | "edict";

export interface LawTextFile {
  lawId: string;
  title: string | null;
  source: { name: string; url: string; savedAt: string };
  asOf: { dv: string; date: string } | null;
  /** първото обнародване на закона — изменение с този брой = първоначалната редакция */
  original?: { dv: string; date: string } | null;
  blocks: { kind: BlockKind; id: string; title?: string; paras: string[] }[];
}

/** Една бележка към разпоредба: какво е станало и в кой брой на ДВ. */
export interface EditRef {
  op: string; // „нов“, „изм.“, „доп.“, „отм.“, „загл. изм.“, „предишна ал. 2“…
  key: string; // "28/2020"
  effective?: string; // "13.03.2020"
  amendmentId?: string; // курираното изменение на ТОЗИ закон с този брой
}

/** Сегмент от текст: обикновен текст или бележка в скоби (сива, по-дребна). */
export type Segment = { note: boolean; text: string; /** бележката сочи курирано изменение */ amendmentId?: string };

export interface TextPara {
  segments: Segment[];
  refs: EditRef[];
  /**
   * Ниво в структурата на члена: 0 = „Чл. N.“/алинея „(1)“, 1 = точка „1.“,
   * 2 = буква „а)“, 3 = продължение. Страницата групира по него: алинея с
   * бележка + точките ѝ = една оцветена кутия (точките нямат собствена бележка).
   */
  level?: number;
}

export interface TextBlock {
  kind: BlockKind;
  id: string;
  title?: TextPara;
  /** Бележки за целия член/§ (веднага след „Чл. N.“, напр. „(Нов – ДВ…)“) */
  blockRefs: EditRef[];
  paras: TextPara[];
  /** Всички курирани изменения, пипнали блока */
  amendmentIds: string[];
  /** Кратък етикет за навигация: „чл. 120б“, „§ 46 ПЗР“ (липсва за глави/раздели) */
  label?: string;
  /** За § — пълното заглавие на групата („Преходни и заключителни разпоредби КЪМ …“) */
  group?: string;
}

export interface TrackedAmendment {
  id: string;
  key: string;
  dv: string;
  shortTitle: string;
  dateAdopted: string;
  /** това е първоначалното приемане (бележки няма — всичко без бележка е от него) */
  original?: boolean;
  /** блоковете (членове/§) с бележка за този брой на ДВ — за списъка с котви */
  blocks: { id: string; label: string; group?: string }[];
}

const TEXT_DIR = path.join(process.cwd(), "data", "texts");

/** Закони с наличен пълен текст (за generateStaticParams и линка от /zakoni/[id]). */
export const lawIdsWithText: string[] = existsSync(TEXT_DIR)
  ? readdirSync(TEXT_DIR)
      .filter((f) => f.endsWith(".json"))
      .map((f) => f.slice(0, -5))
  : [];

export const hasLawText = (lawId: string) => lawIdsWithText.includes(lawId);

const dvKey = (a: Amendment) => {
  const m = a.dv.match(/(\d{1,3})\/(\d{4})/);
  return m ? `${Number(m[1])}/${m[2]}` : null;
};

/** Бележка в скоби, която сочи брой на ДВ (позволява едно ниво вложени скоби). */
const NOTE_RE = /\((?:[^()]|\([^()]*\))*?ДВ,\s*бр\.(?:[^()]|\([^()]*\))*?\)/gi;
/** Една операция в бележката: „изм. - ДВ, бр. 25 от 2001 г., в сила от 31.03.2001 г.“ */
const REF_RE =
  /([^,()]*?)\s*[-–]\s*ДВ,\s*бр\.\s*(\d+)\s*от\s*(\d{4})\s*г\.?(?:,\s*в сила от\s*(\d{1,2}\.\d{1,2}\.\d{4}))?/gi;

function parseRefs(note: string, byKey: Map<string, string>): EditRef[] {
  const out: EditRef[] = [];
  for (const m of note.slice(1, -1).matchAll(REF_RE)) {
    const key = `${Number(m[2])}/${m[3]}`;
    out.push({
      op: m[1].trim().toLowerCase().replace(/\s+/g, " ") || "изм.",
      key,
      ...(m[4] ? { effective: m[4] } : {}),
      ...(byKey.has(key) ? { amendmentId: byKey.get(key) } : {}),
    });
  }
  return out;
}

function parsePara(text: string, byKey: Map<string, string>): TextPara {
  const segments: Segment[] = [];
  const refs: EditRef[] = [];
  let last = 0;
  for (const m of text.matchAll(NOTE_RE)) {
    if (m.index > last) segments.push({ note: false, text: text.slice(last, m.index) });
    const r = parseRefs(m[0], byKey);
    const tracked = r.find((x) => x.amendmentId)?.amendmentId;
    segments.push({ note: true, text: m[0], ...(tracked ? { amendmentId: tracked } : {}) });
    refs.push(...r);
    last = m.index + m[0].length;
  }
  if (last < text.length) segments.push({ note: false, text: text.slice(last) });
  return { segments, refs };
}

/**
 * Бележките веднага след етикета („Чл. 120б. (Нов – ДВ…) (1) (Доп. – ДВ…) …“)
 * важат за целия член; тези след „(1)“ — само за алинеята.
 */
function splitBlockRefs(first: TextPara): { blockRefs: EditRef[]; para: TextPara } {
  const segs = first.segments;
  if (segs.length < 2 || segs[0].note || !/^(Чл\.\s*\S+\.|§\s*\S+\.)\s*$/.test(segs[0].text)) {
    return { blockRefs: [], para: first };
  }
  const blockRefs: EditRef[] = [];
  let i = 1;
  // само поредни бележки (разделени с интервали) веднага след етикета
  while (i < segs.length && segs[i].note) {
    blockRefs.push(...parseRefs(segs[i].text, new Map()));
    i++;
    if (i < segs.length && !segs[i].note && segs[i].text.trim() === "") i++;
    else break;
  }
  // refs на алинеята = всички минус тези на члена (същия ред)
  const rest = first.refs.slice(blockRefs.length);
  const withIds = first.refs.slice(0, blockRefs.length);
  return { blockRefs: withIds, para: { segments: segs, refs: rest } };
}

const ALINEA_RE = /^(\(\d+[а-я]?\)|Чл\.\s*\S+\.|§\s*\S+\.)/;
const POINT_RE = /^\d+[а-я]?\.\s/;
const LETTER_RE = /^[а-я]\)\s/;

function setLevels(paras: TextPara[]) {
  for (const p of paras) {
    const head = (p.segments[0]?.note ? "" : (p.segments[0]?.text ?? "")).trimStart();
    p.level = ALINEA_RE.test(head) ? 0 : POINT_RE.test(head) ? 1 : LETTER_RE.test(head) ? 2 : 3;
  }
}

/** „Преходни и заключителни разпоредби“ → „ПЗР“ и т.н. */
function groupAbbr(title: string) {
  const t = title.split("\n")[0].toLowerCase();
  if (t.startsWith("допълнителни")) return "ДР";
  if (t.startsWith("преходни и заключителни")) return "ПЗР";
  if (t.startsWith("преходни")) return "ПР";
  if (t.startsWith("заключителни")) return "ЗР";
  return "";
}

/** Етикет по първия ред, който започва с „Чл. N.“ / „§ N.“ (понякога има бележка преди него). */
function blockLabel(paras: string[], group: string) {
  for (const p of paras) {
    const ap = p.match(/^Приложение\s*№\s*(\S+)/);
    if (ap) return `прил. ${ap[1]}`;
    const m = p.match(/^(Чл\.\s*\S+?|§\s*\S+?)\./);
    if (!m) continue;
    const base = m[1].replace(/^Чл\./, "чл.").replace(/\s+/g, " ");
    const abbr = base.startsWith("§") ? groupAbbr(group) : "";
    return abbr ? `${base} ${abbr}` : base;
  }
  return undefined;
}

const cache = new Map<string, ReturnType<typeof parseLawText>>();

/** Зарежда и парсва текста веднъж на процес (ползва се и от /promeni/[id]). */
export function loadLawText(lawId: string) {
  if (!cache.has(lawId)) cache.set(lawId, parseLawText(lawId));
  return cache.get(lawId)!;
}

function parseLawText(lawId: string) {
  const file = path.join(TEXT_DIR, `${lawId}.json`);
  if (!existsSync(file)) return null;
  const raw = JSON.parse(readFileSync(file, "utf8")) as LawTextFile;

  const own = amendments.filter((a) => a.lawId === lawId);
  const byKey = new Map<string, string>();
  for (const a of own) {
    const k = dvKey(a);
    if (k && !byKey.has(k)) byKey.set(k, a.id);
  }

  let group = ""; // текущата група §§ (ДР/ПЗР…) — за етикета „§ 1 ДР“
  const blocks: TextBlock[] = raw.blocks.map((b) => {
    const paras = b.paras.map((p) => parsePara(p, byKey));
    let blockRefs: EditRef[] = [];
    if (paras.length && (b.kind === "article" || b.kind === "edict")) {
      const s = splitBlockRefs(paras[0]);
      blockRefs = s.blockRefs;
      paras[0] = s.para;
    }
    setLevels(paras);
    const title = b.title ? parsePara(b.title, byKey) : undefined;
    const ids = new Set<string>();
    for (const r of [...blockRefs, ...(title?.refs ?? []), ...paras.flatMap((p) => p.refs)]) {
      if (r.amendmentId) ids.add(r.amendmentId);
    }
    if (b.kind === "edicts") group = b.title ?? "";
    const label =
      b.kind === "part" || b.kind === "portion" || b.kind === "heading" || b.kind === "section"
        ? // „Глава седемнадесета.“ / „Раздел I.“ — за главите с изменено заглавие
          b.title?.split("\n")[0].replace(/\.\s*$/, "").replace(/^\p{Lu}/u, (c) => c.toLowerCase())
        : blockLabel(b.paras, b.kind === "edict" ? group : "");
    return {
      kind: b.kind,
      id: b.id,
      title,
      blockRefs,
      paras,
      amendmentIds: [...ids],
      ...(label ? { label } : {}),
      ...(b.kind === "edict" && group ? { group: group.replace(/\n/g, " ") } : {}),
    };
  });

  const tracked: TrackedAmendment[] = own
    .map((a) => ({
      id: a.id,
      key: dvKey(a) ?? "",
      dv: a.dv,
      shortTitle: a.shortTitle,
      dateAdopted: a.dateAdopted,
      ...(raw.original && dvKey(a) === raw.original.dv.replace(/^ДВ, бр\. /, "").replace(/^0+/, "")
        ? { original: true }
        : {}),
      blocks: blocks
        .filter((b) => b.amendmentIds.includes(a.id))
        .map((b) => ({ id: b.id, label: b.label ?? b.id, ...(b.group ? { group: b.group } : {}) })),
    }))
    .sort((x, y) => y.dateAdopted.localeCompare(x.dateAdopted));

  return { ...raw, blocks, tracked };
}

/* ---------- Съдържание (лявата колона на /zakoni/[id]/tekst) ---------- */

export interface TocItem {
  id: string;
  label: string; // „чл. 120б“ / „§ 1“
  title?: string; // заглавието на члена без бележките
  changed: boolean;
}
export interface TocNode {
  id: string;
  title: string; // „Глава първа. Общи положения“
  /** За групите към изменителни закони: „ДВ 21/1990“ (от „(Обн. – ДВ, бр. 21 от 1990 г.)“) */
  dv?: string;
  items: TocItem[];
  children: TocNode[];
  changed: number; // брой променени членове вътре (рекурсивно)
}

const plain = (p?: TextPara) =>
  (p?.segments ?? [])
    .filter((s) => !s.note)
    .map((s) => s.text)
    .join("")
    .replace(/\s*\n\s*/g, ". ")
    .replace(/\s+/g, " ")
    .replace(/\.\s*\./g, ".")
    .trim();

/** „Глава първа. ОБЩИ ПОЛОЖЕНИЯ“ → „Глава първа. Общи положения“ (само изцяло главни изречения) */
const sentenceCase = (s: string) =>
  s
    .split(/(?<=\.)\s+/)
    .map((part) =>
      part === part.toUpperCase() && /\p{Lu}{3}/u.test(part) ? part.charAt(0) + part.slice(1).toLowerCase() : part
    )
    .join(" ");

/** „Закон ЗА ИЗМЕНЕНИЕ НА КОДЕКСА НА ТРУДА“ → „Закон за изменение на Кодекса на труда“ */
const lawName = (s: string) =>
  sentenceCase(s)
    .replace(/(?<=\s)\p{Lu}[\p{Lu}\s,"-]{2,}/gu, (m) => m.toLowerCase())
    // имената на кодексите и законите в текста се пишат с главна буква
    // „на данъчно-осигурителния процесуален кодекс“ → „на Данъчно-осигурителния процесуален кодекс“
    .replace(/(?<=\sна\s)(\p{Ll}[\p{Ll}-]+)(?=(?:\s\p{Ll}+)?\sкодекс)/gu, (w) => w.charAt(0).toUpperCase() + w.slice(1))
    .replace(/(?<=\s)закона за /g, "Закона за ")
    .replace(/(?<=\s)кодекса за /g, "Кодекса за ")
    .replace(/кодекса на труда/gi, "Кодекса на труда")
    .replace(/република българия/g, "Република България")
    .replace(/европейския съюз/g, "Европейския съюз")
    .replace(/(\d)\s*Г\./g, "$1 г.");

/**
 * Части → дялове (КСО) → глави → раздели → членове. §§ на изменителните закони („… КЪМ ЗАКОНА ЗА …“,
 * десетки групи) се събират под един общ възел, за да не затрупват списъка.
 */
export function buildToc(blocks: TextBlock[]): TocNode[] {
  const roots: TocNode[] = [];
  const amending: TocNode = { id: "toc-amending", title: "Разпоредби към изменителни закони", items: [], children: [], changed: 0 };
  let part: TocNode | null = null;
  let portion: TocNode | null = null; // дял — между част и глава
  let chapter: TocNode | null = null;
  let section: TocNode | null = null;
  let inAmending = false;
  // §§ преди последната глава/част са вътре в главата (НК: „Особена разпоредба“
  // в края на глава); след нея — разпоредбите на закона (ДР/ПЗР) на най-горно ниво.
  const lastHeading = blocks.findLastIndex((b) => b.kind === "heading" || b.kind === "part");
  const node = (b: TextBlock, title: string): TocNode => ({ id: b.id, title, items: [], children: [], changed: 0 });

  blocks.forEach((b, i) => {
    if (b.kind === "part") {
      part = node(b, sentenceCase(plain(b.title)));
      roots.push(part);
      portion = chapter = section = null;
      inAmending = false;
    } else if (b.kind === "portion") {
      portion = node(b, sentenceCase(plain(b.title)));
      ((part as TocNode | null)?.children ?? roots).push(portion);
      chapter = section = null;
      inAmending = false;
    } else if (b.kind === "heading") {
      chapter = node(b, sentenceCase(plain(b.title)));
      (((portion ?? part) as TocNode | null)?.children ?? roots).push(chapter);
      section = null;
      inAmending = false;
    } else if (b.kind === "edicts") {
      const raw = plain(b.title);
      // „Заключителни разпоредби. КЪМ ЗАКОНА ЗА …“ / „… . Към Наказателно-процесуалния кодекс“ /
      // „… . Закона за бюджета на …“ — разпоредби на изменителен акт, не на този закон
      const m = raw.match(/^[^.]*разпоредб[^.]*\.\s*(?:КЪМ\s+)?(.+)$/i);
      const toAmending = !!m && /^(закона?|\S*\s*кодекс|\S+ия\s|\S+ния\s)/i.test(m[1]) || /\.\s*КЪМ\s/i.test(raw);
      const name = m ? m[1].replace(/^ЗАКОНА\s+/i, "Закон ").replace(/^закона\s+/, "Закон ") : raw;
      const n = node(b, toAmending ? lawName(name.charAt(0).toUpperCase() + name.slice(1)) : sentenceCase(raw));
      if (toAmending) amending.children.push(n);
      else if (i < lastHeading && chapter) (chapter as TocNode).children.push(n);
      else {
        roots.push(n);
        part = portion = null;
      }
      if (!toAmending && i < lastHeading) {
        section = n; // §§ отиват под групата, главата остава текуща
      } else {
        chapter = n;
        section = null;
      }
      inAmending = toAmending;
    } else if (b.kind === "section") {
      section = node(b, sentenceCase(plain(b.title)));
      (((chapter ?? portion ?? part) as TocNode | null)?.children ?? roots).push(section);
    } else {
      const item: TocItem = {
        id: b.id,
        label: (b.label ?? "").replace(/\s+(ДР|ПЗР|ПР|ЗР)$/, "") || "—",
        ...(b.title ? { title: plain(b.title) } : {}),
        changed: b.amendmentIds.length > 0,
      };
      const parent = (section ?? chapter ?? portion ?? part) as TocNode | null;
      if (parent) parent.items.push(item);
      const ch = chapter as TocNode | null;
      if (inAmending && ch && !ch.dv) {
        const head = b.paras[0]?.segments.map((x) => x.text).join("") ?? "";
        const m = head.match(/обн\.\s*[-–]\s*ДВ,\s*бр\.\s*(\d+)\s*от\s*(\d{4})/i);
        if (m) ch.dv = `ДВ ${m[1]}/${m[2]}`;
      }
    }
  });
  if (amending.children.length) {
    amending.id = amending.children[0].id; // няма собствен блок — „към началото“ води към първата група
    roots.push(amending);
  }

  const count = (n: TocNode): number =>
    (n.changed = n.items.filter((i) => i.changed).length + n.children.reduce((s, c) => s + count(c), 0));
  roots.forEach(count);
  return roots;
}
