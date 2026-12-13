import { desktop } from "@pupitre/desktop-api/client";
import { cn } from "@pupitre/ui";
import { onSettled, Show, type ParentComponent } from "solid-js";
import { CaptionButtons } from "./caption-buttons";

/**
 * What the title bar gives up as it narrows, most disposable first. The windows mark those parts
 * with data-bar-part; the document name and the menu bar stay, the name truncating and the menu
 * clipping only when there is nothing left to hide.
 */
const GIVE_WAY = ["count"];

/**
 * The window title bar. It is draggable as a whole and leaves room for the native caption buttons
 * or traffic lights (see .app-title-bar in app.css); the main window on Windows and Linux gets
 * caption buttons drawn here instead. Its height is the titleBar token, built from the constant the
 * main process gives the native buttons and the traffic lights.
 */
export const TitleBar: ParentComponent<{
  class?: string;
  folded?: boolean;
  /** Floats over the top edge with GPU `translate` so folding never reflows the document below. */
  floating?: boolean;
}> = (props) => {
  const side = desktop.initialState.captionSide;
  // macOS keeps its traffic lights in the native bar, on the left, as the drawn buttons can
  const layoutSide = side ?? (desktop.platform === "darwin" ? "left" : undefined);
  let bar: HTMLElement | undefined;

  /** Whether the title grid's side cells hold more than their columns can show. */
  const crowded = (): boolean => {
    if (!bar) return false;
    if (bar.scrollWidth > bar.clientWidth) return true;
    const grid = bar.querySelector("[data-title-grid]");
    if (!(grid instanceof HTMLElement)) return false;
    return [grid.firstElementChild, grid.lastElementChild].some(
      (cell) => cell instanceof HTMLElement && cell.scrollWidth > cell.clientWidth,
    );
  };

  /**
   * Hides the parts that no longer fit, in GIVE_WAY order, and gives them back when they do. It
   * unhides everything first, so the answer does not depend on what is hidden now; the observer
   * sees one settled layout, since the width is the same at the end as at the start of a pass.
   */
  const fit = () => {
    if (!bar) return;
    const hidden: string[] = [];
    bar.removeAttribute("data-compact");
    for (const part of GIVE_WAY) {
      if (!crowded()) break;
      hidden.push(part);
      bar.setAttribute("data-compact", hidden.join(" "));
    }
  };

  onSettled(() => {
    if (!bar) return;
    fit();
    // The bar resizes with the window, its parts with their text: a language change widens the menus
    const observer = new ResizeObserver(fit);
    observer.observe(bar);
    for (const child of bar.children) observer.observe(child);
    // A side cell keeps its column's width, so the parts inside it are what grows
    const grid = bar.querySelector("[data-title-grid]");
    if (grid !== null) {
      for (const cell of grid.children) {
        observer.observe(cell);
        for (const child of cell.children) observer.observe(child);
      }
    }
    return () => observer.disconnect();
  });

  return (
    <header
      ref={(element) => (bar = element)}
      // The caption buttons stay on the window's physical side in every language, so the bar keeps one order; its texts follow their own script
      dir="ltr"
      data-caption-buttons={side}
      data-caption-side={layoutSide}
      data-folded={props.folded ? "" : undefined}
      inert={props.folded}
      class={cn(
        // The horizontal padding comes from .app-title-bar, which leaves room for the caption buttons
        "app-title-bar flex h-title-bar w-full shrink-0 items-center gap-2 overflow-hidden bg-surface-0 text-xs duration-sheet ease-out-expo select-none print:hidden",
        props.floating
          ? "absolute inset-x-0 top-0 z-30 border-b-hairline border-border/30 transition-[translate,opacity] data-folded:pointer-events-none data-folded:-translate-y-full data-folded:opacity-0"
          : "transition-[height] data-folded:h-0",
        props.class,
      )}
    >
      <Show when={side === "left"}>
        <CaptionButtons side="left" />
      </Show>
      {props.children}
      <Show when={side === "right"}>
        <CaptionButtons side="right" />
      </Show>
    </header>
  );
};
