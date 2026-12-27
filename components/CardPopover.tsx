"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

/**
 * Каре с картата на изменение при hover/фокус върху бадж с `data-card="<id>"`
 * (пълният текст на закона). Картите се рендерират на сървъра ВЕДНЪЖ на изменение
 * (children: <div data-card-id="<id>">…</div>) — не при всеки бадж, иначе ИК
 * носи 329 копия на 6 карти (×2 заради RSC payload). Тук само позиционираме.
 *
 * - мишка: показва след 150 ms; остава, докато курсорът е върху баджа или карето;
 * - клавиатура: при фокус на баджа; Escape затваря;
 * - докосване: нищо — баджът е обикновен линк към изменението.
 */
const SHOW_DELAY = 150;
const HIDE_DELAY = 120;
const MAX_W = 672; // 42rem

type Pos = { id: string; top: number; left: number; width: number };

export function CardPopover({ children }: { children: ReactNode }) {
  const [pos, setPos] = useState<Pos | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const clear = () => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
    };
    const show = (badge: HTMLElement) => {
      const id = badge.dataset.card!;
      const r = badge.getBoundingClientRect();
      // карето започва от лявия край на реда с баджове и не надхвърля колоната
      const row = (badge.parentElement ?? badge).getBoundingClientRect();
      const col = (badge.closest("article, [data-text-col]") ?? badge.parentElement ?? badge).getBoundingClientRect();
      setPos({
        id,
        top: r.bottom + window.scrollY + 8,
        left: row.left + window.scrollX,
        width: Math.min(MAX_W, col.right - row.left),
      });
    };
    const badgeOf = (t: EventTarget | null) =>
      t instanceof Element ? (t.closest("[data-card]") as HTMLElement | null) : null;
    const inBox = (t: EventTarget | null) => t instanceof Node && !!box.current?.contains(t);

    const onOver = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      const b = badgeOf(e.target);
      if (b) {
        clear();
        timer.current = setTimeout(() => show(b), SHOW_DELAY);
      } else if (inBox(e.target)) {
        clear();
      }
    };
    const onOut = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      if (!badgeOf(e.target) && !inBox(e.target)) return;
      if (badgeOf(e.relatedTarget) || inBox(e.relatedTarget)) return;
      clear();
      timer.current = setTimeout(() => setPos(null), HIDE_DELAY);
    };
    const onFocusIn = (e: FocusEvent) => {
      const b = badgeOf(e.target);
      if (b) {
        clear();
        show(b);
      }
    };
    const onFocusOut = (e: FocusEvent) => {
      if (badgeOf(e.relatedTarget) || inBox(e.relatedTarget)) return;
      if (badgeOf(e.target) || inBox(e.target)) setPos(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPos(null);
    };

    document.addEventListener("pointerover", onOver);
    document.addEventListener("pointerout", onOut);
    document.addEventListener("focusin", onFocusIn);
    document.addEventListener("focusout", onFocusOut);
    document.addEventListener("keydown", onKey);
    return () => {
      clear();
      document.removeEventListener("pointerover", onOver);
      document.removeEventListener("pointerout", onOut);
      document.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("focusout", onFocusOut);
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  return (
    <div
      ref={box}
      role="tooltip"
      hidden={!pos}
      className="absolute z-20"
      style={pos ? { top: pos.top, left: pos.left, width: pos.width } : undefined}
    >
      {/* показва се само картата на текущия бадж */}
      {pos && <style>{`[data-card-id]:not([data-card-id="${pos.id}"]){display:none}`}</style>}
      {children}
    </div>
  );
}
