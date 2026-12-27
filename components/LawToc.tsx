import type { TocNode } from "@/lib/law-text";
import { renderToc, tocChangedCount } from "@/lib/law-text-html";

/**
 * Съдържание на закон: на lg+ — лява колона, която стои на място при скрол
 * (собствен скрол); на мобилно — бутон „Съдържание“, който разгъва същото
 * дърво (CSS-only чрез peer checkbox — без клиентски JS).
 * Главите са <details>; жълта точка = член, променен с курирано изменение.
 * Самото дърво (~1000 линка) е готов HTML от lib/law-text-html.ts — не React
 * елементи, за да не се хидратира и да не се дублира в RSC payload-а.
 */
export function LawToc({ toc }: { toc: TocNode[] }) {
  const changed = tocChangedCount(toc);
  return (
    <div className="text-[13px] leading-snug">
      <input id="toc-toggle" type="checkbox" className="peer sr-only" />
      <label
        htmlFor="toc-toggle"
        className="flex cursor-pointer items-center justify-between rounded-xl border border-zinc-200 px-4 py-2 text-sm font-semibold dark:border-zinc-700 lg:hidden"
      >
        <span>Съдържание</span>
        <span className="text-xs font-normal text-zinc-500 dark:text-zinc-400">покажи / скрий</span>
      </label>
      <nav
        aria-label="Съдържание на закона"
        className="mt-2 hidden rounded-xl border border-zinc-200 p-2 peer-checked:block dark:border-zinc-700 lg:mt-0 lg:block lg:rounded-none lg:border-0 lg:p-0"
      >
        <p className="hidden px-1.5 pb-2 text-[11px] font-semibold uppercase tracking-wide text-zinc-400 dark:text-zinc-500 lg:block">
          Съдържание
        </p>
        {changed > 0 && (
          <p className="flex gap-1.5 px-1.5 pb-2 text-xs text-zinc-500 dark:text-zinc-400">
            <span className="toc-dot" /> {changed} променени разпоредби
          </p>
        )}
        <div dangerouslySetInnerHTML={{ __html: renderToc(toc) }} />
      </nav>
    </div>
  );
}
