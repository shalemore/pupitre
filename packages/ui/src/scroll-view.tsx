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
  /** Height of the scroll port; the track spans it. */
  port: number;
  height: number;
  /** Scrollable distance (`scrollHeight - clientHeight`). */
  range: number;
  /** Track travel distance (`track - height`). */
  travel: number;
  /** Inline-end padding of the scroller; the overlay reaches back over it to the scroller's edge. */
  padding: number;
  /** Block-start padding; the sticky child starts after it and is pulled back over it. */
  paddingBlockStart: number;
}

const NO_LAYOUT: ThumbLayout = {
  port: 0,
  height: 0,
  range: 0,
  travel: 0,
  padding: 0,
  paddingBlockStart: 0,
};

function parseCssPx(value: string): number {
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function measureLayout(
  element: HTMLDivElement,
  padding: number,
  paddingBlockStart: number,
): ThumbLayout {
  const { scrollHeight, clientHeight } = element;
  const range = scrollHeight - clientHeight;
  const track = clientHeight - 2 * TRACK_INSET;
  if (range <= 0 || track < MIN_THUMB) {
    return { port: 0, height: 0, range: 0, travel: 0, padding, paddingBlockStart };
  }

  const height = Math.max(MIN_THUMB, (track * clientHeight) / scrollHeight);
  return {
    port: clientHeight,
    height,
    range,
    travel: track - height,
    padding,
    paddingBlockStart,
  };
}

function sameLayout(a: ThumbLayout, b: ThumbLayout): boolean {
  return (
    a.port === b.port &&
    a.height === b.height &&
    a.range === b.range &&
    a.travel === b.travel &&
    a.padding === b.padding &&
    a.paddingBlockStart === b.paddingBlockStart
  );
}

function computeThumbTop(scrollTop: number, layout: ThumbLayout): number {
  if (layout.range <= 0) return TRACK_INSET;
  return TRACK_INSET + (layout.travel * scrollTop) / layout.range;
}

/** The edges that content is hidden behind, as `data-overflow` for the `scroll-fade` mask in app.css. */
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
  const [thumbTop, setThumbTop] = createSignal(TRACK_INSET);
  const [overflow, setOverflow] = createSignal("");
  const [scrolling, setScrolling] = createSignal(false);
  const [hovering, setHovering] = createSignal(false);
  const [dragging, setDragging] = createSignal(false);
  const preferences = useScrollViewPreferences();
  let element: HTMLDivElement | undefined;
  let trackElement: HTMLDivElement | undefined;
  let dragStart = { pointerY: 0, scrollTop: 0 };
  let padding = { inlineEnd: 0, blockStart: 0 };
  let scrollFrame: number | undefined;

  const syncThumbPosition = (currentLayout: ThumbLayout) => {
    if (!element) return;
    const scrollTop = element.scrollTop;
    setThumbTop(computeThumbTop(scrollTop, currentLayout));
    setOverflow(hiddenEdges(scrollTop, currentLayout));
  };

  const updateLayout = (measureStyle: boolean) => {
    if (!element) return;
    if (measureStyle) {
      const style = getComputedStyle(element);
      padding = {
        inlineEnd: parseCssPx(style.paddingInlineEnd),
        blockStart: parseCssPx(style.paddingBlockStart),
      };
    }
    const next = measureLayout(element, padding.inlineEnd, padding.blockStart);
    setLayout((prev) => (sameLayout(prev, next) ? prev : next));
    syncThumbPosition(next);
  };

  const scheduleScrollUpdate = () => {
    if (scrollFrame !== undefined) return;
    scrollFrame = requestAnimationFrame(() => {
      scrollFrame = undefined;
      updateLayout(false);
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
    // Content growing or shrinking changes the thumb without any scroll event
    const resize = new ResizeObserver(() => updateLayout(true));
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
        "scrollbar-none overflow-y-auto print:mask-none",
        preferences().fade && "__SCROLL_FADE__",
        props.class,
      )}
      onScroll={() => {
        scheduleScrollUpdate();
        setScrolling(true);
        stopScrolling();
      }}
      {...rest}
    >
      {/* Zero height and sticky: it follows the scroll port without taking part in the layout. It must stay the first child, because a sticky element placed after the content never reaches the top of the port */}
      <div
        aria-hidden="true"
        class="sticky top-0 z-10 h-0 print:hidden"
        style={{ "margin-inline-end": `-${layout().padding}px` }}
      >
        <Show when={preferences().scrollbar !== "never" && layout().height > 0}>
          <div
            ref={(node) => (trackElement = node)}
            class="absolute inset-e-0 top-0 w-3"
            // The sticky child sits after the top padding; reach back over it so the track spans
            // the port instead of adding the padding to the scroll range
            style={{
              top: `${-layout().paddingBlockStart}px`,
              height: `${layout().port}px`,
            }}
            onPointerEnter={() => setHovering(true)}
            onPointerLeave={() => setHovering(false)}
            onPointerDown={(event) => {
              if (!element || !trackElement || event.target !== trackElement) return;
              const offset = event.clientY - trackElement.getBoundingClientRect().top - TRACK_INSET;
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
      {props.children}
    </Dynamic>
  );
}
