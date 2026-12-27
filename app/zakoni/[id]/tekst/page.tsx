import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { LawToc } from "@/components/LawToc";
import { AmendmentCard } from "@/components/Viz";
import { CardPopover } from "@/components/CardPopover";
import { amendmentById, assemblyById, laws } from "@/lib/data";
import { buildToc, lawIdsWithText, loadLawText } from "@/lib/law-text";
import { renderLawBody } from "@/lib/law-text-html";

export function generateStaticParams() {
  return lawIdsWithText.map((id) => ({ id }));
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const law = laws.find((l) => l.id === id);
  if (!law) return {};
  const title = `${law.name} — пълен текст с промените`;
  const description = `Действащият текст на „${law.name}“ с оцветени разпоредби, променени с гласуваните изменения.`;
  return {
    title,
    description,
    alternates: { canonical: `/zakoni/${law.id}/tekst` },
    openGraph: { type: "article", url: `/zakoni/${law.id}/tekst`, title, description },
  };
}

const bg = (iso: string) =>
  new Date(iso + "T00:00:00").toLocaleDateString("bg-BG", { day: "numeric", month: "long", year: "numeric" });

export default async function LawTextPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const law = laws.find((l) => l.id === id);
  const text = loadLawText(id);
  if (!law || !text) notFound();

  const shown = text.tracked.filter((t) => t.blocks.length > 0);
  const labels = new Map(text.tracked.map((t) => [t.id, `${t.dv.replace("ДВ, бр. ", "ДВ ")}: ${t.shortTitle}`]));
  const toc = buildToc(text.blocks);

  return (
    <div className="pb-10">
      <p className="pt-6 text-sm text-zinc-500 dark:text-zinc-400">
        <Link href="/" className="hover:underline">Начало</Link>
        {" · "}
        <Link href="/zakoni" className="hover:underline">Закони</Link>
        {" · "}
        <Link href={`/zakoni/${law.id}`} className="hover:underline">{law.name}</Link>
      </p>
      <p className="mt-4 text-[11px] font-semibold uppercase tracking-wide text-zinc-400 dark:text-zinc-500">
        Пълен текст{text.asOf ? ` · действаща редакция към ${text.asOf.dv}` : ""}
      </p>
      <h1 className="mt-1 break-words text-3xl font-black tracking-tight sm:text-4xl">{law.name}</h1>
      <p className="mt-2 max-w-2xl lg:max-w-none text-zinc-600 dark:text-zinc-400">
        {shown.length === 1
          ? "Оцветени са разпоредбите, променени с изменението, което следим — с връзка към гласуването."
          : `Оцветени са разпоредбите, променени с ${shown.length}-те изменения, които следим — с връзка към гласуването за всяко.`}
      </p>

      <div className="mt-4 max-w-2xl lg:max-w-none rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">
        <p className="font-bold">Откъде е текстът</p>
        <p className="mt-1">
          Консолидирана редакция. Източник:{" "}
          <a href={text.source.url} target="_blank" rel="noreferrer" className="underline">
            {text.source.name}
          </a>{" "}
          (изтеглена на {bg(text.source.savedAt)}). Правно обвързващ е само текстът, обнародван в
          Държавен вестник. Оцветяването е по разпоредба (член, алинея, точка) според
          бележките „(Изм. – ДВ, бр. …)“ в текста, не по отделни думи. Ако по-късно изменение е
          заменило разпоредбата, тя носи бележката на по-новото изменение.
        </p>
      </div>

      {text.tracked.length > 0 && (
        <details className="mt-4 max-w-2xl lg:max-w-none rounded-xl border border-zinc-200 px-4 py-2 text-sm dark:border-zinc-700">
          <summary className="cursor-pointer font-semibold">
            Изменения ({shown.length}
            {shown.length !== text.tracked.length ? ` от ${text.tracked.length}` : ""})
          </summary>
          <ul className="mt-2 space-y-3 pb-2 lg:grid lg:grid-cols-2 lg:gap-x-8 lg:gap-y-3 lg:space-y-0">
            {text.tracked.map((t) => (
              <li key={t.id}>
                <Link
                  href={`/promeni/${t.id}`}
                  className="font-medium text-zinc-800 hover:text-accent hover:underline dark:text-zinc-200 dark:hover:text-accentlight"
                >
                  {labels.get(t.id)} →
                </Link>
                {t.blocks.length > 0 ? (
                  <p className="mt-1 flex flex-wrap gap-x-2 gap-y-1 text-xs">
                    {t.blocks.map((bl) => (
                      <a
                        key={bl.id}
                        href={`#${bl.id}`}
                        title={bl.group}
                        className="rounded bg-amber-50 px-1.5 py-0.5 text-amber-900 hover:underline dark:bg-amber-950 dark:text-amber-200"
                      >
                        {bl.label}
                      </a>
                    ))}
                  </p>
                ) : (
                  <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                    {t.original
                      ? "Първоначалната редакция на закона — всички разпоредби без бележка за изменение са от нея."
                      : "Няма бележка в действащия текст — не е обнародвано, отменено е или е заменено от по-ново изменение."}
                  </p>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}

      <div className="mt-6 lg:grid lg:grid-cols-[16rem_minmax(0,1fr)] lg:gap-8">
        <aside className="lg:sticky lg:top-[4.5rem] lg:max-h-[calc(100vh-5.5rem)] lg:self-start lg:overflow-y-auto lg:overflow-x-hidden lg:overscroll-contain lg:pb-6 lg:pr-1">
          <LawToc toc={toc} />
        </aside>
        <div
          data-text-col
          className="min-w-0"
          // готов HTML (lib/law-text-html.ts) — ~18 000 елемента без хидратация
          dangerouslySetInnerHTML={{ __html: renderLawBody(text.title, text.blocks, labels) }}
        />
      </div>

      {/* по една карта на изменение (не при всеки бадж) — показва я CardPopover */}
      <CardPopover>
        {shown.map((t) => {
          const a = amendmentById(t.id);
          return a ? (
            <div key={t.id} data-card-id={t.id}>
              <AmendmentCard a={a} assembly={assemblyById(a.assemblyId)} className="shadow-lg" />
            </div>
          ) : null;
        })}
      </CardPopover>
    </div>
  );
}
