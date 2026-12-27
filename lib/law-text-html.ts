/**
 * Пълният текст на закон и съдържанието му като ГОТОВ HTML низ (само за сървъра).
 *
 * Защо не JSX: ~18 500 елемента на закон. Като React дърво те се хидратират на
 * клиента и се дублират в RSC payload-а (JSON на всеки елемент) — dev режимът
 * блокираше Chrome за минути, production страницата беше 4–5 MB. Като низ през
 * dangerouslySetInnerHTML React не ги обхожда, а payload-ът носи един низ.
 * (react-dom/server/renderToStaticMarkup е забранен в server components на Next.)
 *
 * Стиловете са кратки класове `lt-*` / `toc-*` в app/globals.css (@apply) — дългите
 * Tailwind низове, повторени хиляди пъти, бяха ~600 KB от страницата.
 */
import type { EditRef, TextBlock, TextPara, TocItem, TocNode } from "./law-text";

const esc = (s: string) =>
  s.replace(/[&<>"]/g, (c) => (c === "&" ? "&amp;" : c === "<" ? "&lt;" : c === ">" ? "&gt;" : "&quot;"));

const cls = (...c: (string | false | undefined)[]) => {
  const v = c.filter(Boolean).join(" ");
  return v ? ` class="${v}"` : "";
};

/** Курираните изменения, към които сочат бележките (без повторения). */
const trackedIds = (refs: EditRef[]) => [
  ...new Set(refs.map((r) => r.amendmentId).filter((x): x is string => !!x)),
];

/* ---------------------------- текст ---------------------------- */

/** Параграф. `boxed=false` — оцветяването идва от обграждащата група. */
function para(p: TextPara, extra = "", boxed = true): string {
  const hl = boxed && trackedIds(p.refs).length > 0;
  const inner = p.segments
    .map((s) => (s.note ? `<span${cls(s.amendmentId ? "lt-nt" : "lt-n")}>${esc(s.text)}</span>` : esc(s.text)))
    .join("");
  return `<p${cls("lt-p", hl && "lt-hl", extra)}>${inner}</p>`;
}

const INDENT = ["", "ml-4", "ml-8", ""];

/**
 * Разпоредбите на члена като дърво: група = глава (алинея/точка/буква) + всичко
 * под нея до следващата глава на същото или по-горно ниво. Глава с бележка за
 * курирано изменение → цялата група в една кутия; вътрешните редове се оцветяват
 * отделно само ако носят друго изменение.
 */
function paraTree(paras: TextPara[], inside: string[]): string {
  const groups: TextPara[][] = [];
  const top = Math.min(...paras.map((p) => Math.min(p.level ?? 3, 2)));
  for (const p of paras) {
    if (!groups.length || (p.level ?? 3) <= top) groups.push([p]);
    else groups[groups.length - 1].push(p);
  }
  return groups
    .map(([head, ...rest]) => {
      const own = trackedIds(head.refs);
      const fresh = own.some((id) => !inside.includes(id));
      const body =
        para(head, INDENT[head.level ?? 3], false) + (rest.length ? paraTree(rest, [...inside, ...own]) : "");
      return `<div${cls("lt-g", fresh && "lt-hl lt-gh")}>${body}</div>`;
    })
    .join("");
}

function badges(b: TextBlock, labels: Map<string, string>): string {
  if (!b.amendmentIds.length) return "";
  const all = [...b.blockRefs, ...(b.title?.refs ?? []), ...b.paras.flatMap((p) => p.refs)];
  const items = b.amendmentIds.map((id) => {
    const ops = [...new Set(all.filter((r) => r.amendmentId === id).map((r) => r.op))];
    // data-card → CardPopover показва картата на изменението при hover/фокус
    return `<a href="/promeni/${esc(id)}" data-card="${esc(id)}" class="lt-badge">${esc(ops.join(", "))} · ${esc(labels.get(id) ?? id)} →</a>`;
  });
  return `<div class="lt-badges">${items.join("")}</div>`;
}

const TITLE_CLS: Record<string, string> = { part: "lt-tp", portion: "lt-tp", heading: "lt-th", edicts: "lt-th", section: "lt-ts" };

function block(b: TextBlock, labels: Map<string, string>): string {
  if (b.kind in TITLE_CLS) {
    return `<div id="${b.id}" class="lt-h">${b.title ? para(b.title, TITLE_CLS[b.kind]) : ""}${b.paras
      .map((p) => para(p, "mt-1 text-sm"))
      .join("")}</div>`;
  }
  const whole = trackedIds(b.blockRefs);
  return (
    `<article id="${b.id}" class="lt-a"><div${cls(whole.length > 0 && "lt-hl lt-wh")}>` +
    (b.title ? para(b.title, "text-sm font-bold") : "") +
    `<div class="lt-body">${b.paras.length ? paraTree(b.paras, whole) : ""}</div></div>` +
    badges(b, labels) +
    `</article>`
  );
}

export function renderLawBody(title: string | null, blocks: TextBlock[], labels: Map<string, string>): string {
  return (title ? `<p class="lt-doc">${esc(title)}</p>` : "") + blocks.map((b) => block(b, labels)).join("");
}

/* -------------------------- съдържание -------------------------- */

const DOT = `<span class="toc-dot" aria-label="променен"></span>`;

const tocItem = (it: TocItem) =>
  `<li><a href="#${it.id}"${cls("toc-a", it.changed && "toc-ch")}>${it.changed ? DOT : `<span class="toc-sp"></span>`}<span><span class="font-medium">${esc(it.label)}</span>${it.title ? ` – ${esc(it.title)}` : ""}</span></a></li>`;

function tocNode(n: TocNode, depth: number): string {
  return (
    `<li><details class="toc-d"><summary${cls("toc-s", depth === 0 ? "toc-s0" : "toc-s1")}>` +
    `<span class="toc-chev">›</span>` +
    `<span class="flex-1">${esc(n.title)}${n.dv ? `<span class="toc-dv"> · ${esc(n.dv)}</span>` : ""}</span>` +
    (n.changed > 0 ? `<span class="toc-cnt">${n.changed}</span>` : "") +
    `</summary><ul class="toc-ul"><li><a href="#${n.id}" class="toc-top">↳ към началото</a></li>` +
    n.children.map((c) => tocNode(c, depth + 1)).join("") +
    n.items.map(tocItem).join("") +
    `</ul></details></li>`
  );
}

/** Само дървото (<ul>); обвивката с бутона за мобилно е в components/LawToc.tsx. */
export function renderToc(toc: TocNode[]): string {
  return `<ul class="space-y-0.5">${toc.map((n) => tocNode(n, 0)).join("")}</ul>`;
}

export const tocChangedCount = (toc: TocNode[]) => toc.reduce((s, n) => s + n.changed, 0);
