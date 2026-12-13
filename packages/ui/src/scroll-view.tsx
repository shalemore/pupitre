import { debounce } from "@pupitre/utils";
import { Dynamic, type JSX } from "@solidjs/web";
import { cn } from "cn";
import { createSignal, omit, onSettled, Show, type ValidComponent } from "solid-js";
import { useScrollViewPreferences } from "./scroll-view-preferences";

const IDLE_MS = 1200;
/** Space kept free at both ends of the track, so the thumb clears rounded corners. */
const TRACK_INSET = 8;
const MIN_THUMB = 24;

export interface ScrollViewProps extends Omit<
  JSX.HTMLAttributes<HTMLDivElement>,
  "onScroll" | "class"
> {
  /** The element to render, for lists and landmarks that must keep their own tag. */
  as?: ValidComponent | keyof JSX.IntrinsicElements;
  class?: string | undefined;
}

interface ThumbLayout {
  /** Height of the scroll port; the overlay box spans it. */
  port: number;
  height: number;
  /** Scrollable distance (`scrollHeight - clientHeight`). */
  range: number;
  /** Track travel distance (`track - height`). */
  travel: number;
}

interface ScrollerPadding {
  inlineStart: number;
  inlineEnd: number;
  blockStart: number;
}

const NO_LAYOUT: ThumbLayout = { port: 0, height: 0, range: 0, travel: 0 };
const NO_PADDING: ScrollerPadding = { inlineStart: 0, inlineEnd: 0, blockStart: 0 };

function parseCssPx(value: string): number {
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function measurePadding(element: HTMLDivElement): ScrollerPadding {
  const style = getComputedStyle(element);
  return {
    inlineStart: parseCssPx(style.paddingInlineStart),
    inlineEnd: parseCssPx(style.paddingInlineEnd),
    blockStart: parseCssPx(style.paddingBlockStart),
  };
}

function measureLayout(element: HTMLDivElement): ThumbLayout {
  const { scrollHeight, clientHeight } = element;
  const range = scrollHeight - clientHeight;
  const track = clientHeight - 2 * TRACK_INSET;
  if (range <= 0 || track < MIN_THUMB) return NO_LAYOUT;

  const height = Math.max(MIN_THUMB, (track * clientHeight) / scrollHeight);
  return { port: clientHeight, height, range, travel: track - height };
}

function sameLayout(a: ThumbLayout, b: ThumbLayout): boolean {
  return a.port === b.port && a.height === b.height && a.range === b.range;
}

function samePadding(a: ScrollerPadding, b: ScrollerPadding): boolean {
  return (
    a.inlineStart === b.inlineStart && a.inlineEnd === b.inlineEnd && a.blockStart === b.blockStart
  );
}

function computeThumbTop(scrollTop: number, layout: ThumbLayout): number {
  if (layout.range <= 0) return TRACK_INSET;
  return TRACK_INSET + (layout.travel * scrollTop) / layout.range;
}

/** The edges that content is hidden behind, as `data-overflow` for the `__SCROLL_FADE__` overlays in components.css. */
function hiddenEdges(scrollTop: number, layout: ThumbLayout): string {
  const edges: string[] = [];
  if (scrollTop > 1) edges.push("top");
  if (scrollTop < layout.range - 1) edges.push("bottom");
  return edges.join(" ");
}

/**
 * A vertically scrolling container with its own overlay scrollbar. Every scrollable area uses it,
 * so the scrollbar setting (auto-hide, always show, always hide) applies everywhere. The native
 * scrollbar cannot fade, so it is hidden and replaced by a thumb whose opacity transitions like
 * any other element, which also makes it follow the animation setting. Content fades out
 * towards an edge while there is more to scroll past it.
 */
export function ScrollView(props: ScrollViewProps) {
  const rest = omit(props, "as", "class", "children", "ref");
  const component = () => props.as ?? "div";
  const [layout, setLayout] = createSignal(NO_LAYOUT);
  const [padding, setPadding] = createSignal(NO_PADDING);
  const [thumbTop, setThumbTop] = createSignal(TRACK_INSET);
  const [overflow, setOverflow] = createSignal("");
  const [scrolling, setScrolling] = createSignal(false);
  const [hovering, setHovering] = createSignal(false);
  const [dragging, setDragging] = createSignal(false);
  const preferences = useScrollViewPreferences();
  let element: HTMLDivElement | undefined;
  let trackElement: HTMLDivElement | undefined;
  let dragStart = { pointerY: 0, scrollTop: 0 };
  let scrollFrame: number | undefined;
  let pendingStyleRefresh = false;

  const updateLayout = (refreshStyle: boolean) => {
    if (!element) return;
    if (refreshStyle) {
      const nextPadding = measurePadding(element);
      setPadding((prev) => (samePadding(prev, nextPadding) ? prev : nextPadding));
    }
    const next = measureLayout(element);
    setLayout((prev) => (sameLayout(prev, next) ? prev : next));
    const scrollTop = element.scrollTop;
    setThumbTop(computeThumbTop(scrollTop, next));
    setOverflow(hiddenEdges(scrollTop, next));
  };

  const scheduleUpdate = (refreshStyle = false) => {
    if (refreshStyle) pendingStyleRefresh = true;
    if (scrollFrame !== undefined) return;
    scrollFrame = requestAnimationFrame(() => {
      scrollFrame = undefined;
      const shouldRefreshStyle = pendingStyleRefresh;
      pendingStyleRefresh = false;
      updateLayout(shouldRefreshStyle);
    });
  };
  const stopScrolling = debounce(() => setScrolling(false), IDLE_MS);

  const visible = () => {
    const { scrollbar } = preferences();
    return (
      scrollbar === "always" || (scrolling() && scrollbar === "auto") || dragging() || hovering()
    );
  };

  /** Scroll distance per pixel the thumb moves. */
  const scrollRatio = () => {
    const current = layout();
    return current.travel > 0 ? current.range / current.travel : 0;
  };

  onSettled(() => {
    if (!element) return;
    // Content growing or shrinking changes the thumb without any scroll event; coalesce via rAF
    // and avoid getComputedStyle during sidebar/content resize animations (padding only changes
    // on initial mount or viewport breakpoint changes).
    const resize = new ResizeObserver(() => scheduleUpdate(false));
    const onWindowResize = () => scheduleUpdate(true);
    window.addEventListener("resize", onWindowResize, { passive: true });
    const observeChildren = () => {
      resize.disconnect();
      if (!element) return;
      resize.observe(element);
      for (const child of element.children) resize.observe(child);
      updateLayout(true);
    };
    const mutation = new MutationObserver(observeChildren);
    mutation.observe(element, { childList: true });
    observeChildren();
    return () => {
      if (scrollFrame !== undefined) cancelAnimationFrame(scrollFrame);
      scrollFrame = undefined;
      stopScrolling.clear();
      window.removeEventListener("resize", onWindowResize);
      resize.disconnect();
      mutation.disconnect();
    };
  });

  return (
    <Dynamic
      component={component()}
      ref={(node: HTMLDivElement) => {
        element = node;
        if (typeof props.ref === "function") props.ref(node);
      }}
      data-slot="scroll-view"
      data-overflow={overflow() || undefined}
      data-scroll-view
      class={cn(
        "scrollbar-none overflow-y-auto will-change-scroll",
        preferences().fade && "__SCROLL_FADE__",
        props.class,
      )}
      onScroll={() => {
        scheduleUpdate();
        setScrolling(true);
        stopScrolling();
      }}
      {...rest}
    >
      {/* Zero height and sticky: follows the scroll port without taking part in layout. Must stay first so sticky reaches the top of the port */}
      <div
        aria-hidden="true"
        class="sticky top-0 z-10 h-0 print:hidden"
        style={{
          "margin-inline-start": `-${padding().inlineStart}px`,
          "margin-inline-end": `-${padding().inlineEnd}px`,
        }}
      >
        <Show when={layout().port > 0}>
          {/* One port-sized overlay box holds both edge fades and the scrollbar track */}
          <div
            class="pointer-events-none absolute inset-x-0"
            style={{ top: `${-padding().blockStart}px`, height: `${layout().port}px` }}
          >
            <Show when={preferences().fade}>
              <div data-slot="scroll-fade-top" class="absolute inset-x-0 top-0 h-6" />
              <div data-slot="scroll-fade-bottom" class="absolute inset-x-0 bottom-0 h-6" />
            </Show>
            <Show when={preferences().scrollbar !== "never" && layout().height > 0}>
              <div
                ref={(node) => (trackElement = node)}
                class="pointer-events-auto absolute inset-y-0 inset-e-0 w-3"
                onPointerEnter={() => setHovering(true)}
                onPointerLeave={() => setHovering(false)}
                onPointerDown={(event) => {
                  if (!element || !trackElement || event.target !== trackElement) return;
                  const offset =
                    event.clientY - trackElement.getBoundingClientRect().top - TRACK_INSET;
                  element.scrollTop = (offset - layout().height / 2) * scrollRatio();
                }}
              >
                <div
                  data-slot="scroll-thumb"
                  class={cn(
                    "absolute inset-e-0.5 w-(--ui-scrollbar-thickness) rounded-full bg-border transition-opacity duration-sheet ease-out-expo hover:bg-border-strong",
                    visible() ? "opacity-100" : "opacity-0",
                  )}
                  style={{
                    top: "0px",
                    transform: `translate3d(0, ${thumbTop()}px, 0)`,
                    height: `${layout().height}px`,
                  }}
                  onPointerDown={(event) => {
                    if (!element) return;
                    event.currentTarget.setPointerCapture(event.pointerId);
                    dragStart = { pointerY: event.clientY, scrollTop: element.scrollTop };
                    setDragging(true);
                  }}
                  onPointerMove={(event) => {
                    if (!dragging() || !element) return;
                    element.scrollTop =
                      dragStart.scrollTop + (event.clientY - dragStart.pointerY) * scrollRatio();
                  }}
                  onPointerUp={() => setDragging(false)}
                  onPointerCancel={() => setDragging(false)}
                />
              </div>
            </Show>
          </div>
        </Show>
      </div>
      {props.children}
    </Dynamic>
  );
}
