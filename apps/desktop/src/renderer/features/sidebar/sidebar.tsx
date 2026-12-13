import { t } from "@pupitre/i18n/solid";
import { cn, IconButton, ScrollView, SegmentedControl, ToggleIconButton } from "@pupitre/ui";
import type { JSX } from "@solidjs/web";
import { cva } from "class-variance-authority";
import { Number as EffectNumber } from "effect";
import { ChevronRight, Folder, ListTree, Pin } from "lucide-solid";
import { createSignal, type Component, Show } from "solid-js";
import { distanceFromEnd, distanceFromStart, isRtl } from "@/lib/rtl";
import { SIDEBAR_WIDTH, type SidebarSide } from "@/lib/sidebar";
import type { SidebarControl } from "./sidebar-control";

export type SidebarMode = "outline" | "folder";
export type SidebarPresentation = "docked" | "overlay";

/** The strip left at the edge of a classic window while a sidebar is collapsed. */
export const SIDEBAR_RAIL_WIDTH = 24;

/** What a collapsed classic sidebar leaves at the window edge, so it can be opened again. */
export interface SidebarRail {
  label: string;
  onExpand: () => void;
}

const KEYBOARD_STEP = 16;

const sidebarSlot = cva("overflow-hidden print:hidden", {
  variants: {
    presentation: {
      docked: "relative shrink-0",
      overlay:
        "absolute inset-y-0 z-20 border-border/30 bg-surface-0 pt-title-bar pb-(--pref-immersive-gap) will-change-[translate,opacity]",
    },
    immersive: { true: "", false: "" },
    side: { start: "", end: "" },
    shown: { true: "", false: "" },
    dragging: { true: "", false: "" },
  },
  compoundVariants: [
    {
      presentation: "docked",
      immersive: true,
      class: "pt-title-bar",
    },
    {
      presentation: "overlay",
      dragging: false,
      class: "transition-[translate,opacity] duration-sheet ease-out-expo",
    },
    {
      presentation: "overlay",
      side: "start",
      class: "inset-s-0 border-e-hairline",
    },
    {
      presentation: "overlay",
      side: "end",
      class: "inset-e-0 border-s-hairline",
    },
    {
      presentation: "overlay",
      shown: true,
      class: "pointer-events-auto translate-x-0 opacity-100",
    },
    {
      presentation: "overlay",
      shown: false,
      side: "start",
      class: "pointer-events-none -translate-x-full opacity-0 rtl:translate-x-full",
    },
    {
      presentation: "overlay",
      shown: false,
      side: "end",
      class: "pointer-events-none translate-x-full opacity-0 rtl:-translate-x-full",
    },
  ],
});

interface SidebarSlotProps {
  side: SidebarSide;
  shown: boolean;
  immersive: boolean;
  presentation: SidebarPresentation;
  width: number;
  /** The widest this sidebar may be while the pair leaves the document its room. */
  maxWidth: number;
  /** Names the resize handle for anyone who cannot see it. */
  label: string;
  onWidthChange: (width: number) => void;
  /** What the edge shows while a classic sidebar is collapsed; absent when the window folds by itself. */
  rail?: SidebarRail | undefined;
  children: JSX.Element;
}

/**
 * Where a sidebar sits next to the document. When the viewport has free margin on both sides of
 * the reading column, immersive sidebars float as GPU-composited overlays (`translate` + `opacity`)
 * so opening or closing never triggers layout or CodeMirror re-measurement; on narrow viewports or
 * classic windows they dock beside the document card instead.
 */
export const SidebarSlot: Component<SidebarSlotProps> = (props) => {
  const [dragging, setDragging] = createSignal(false);
  const overlay = () => props.presentation === "overlay";
  const folded = () => !overlay() && !props.shown && props.rail !== undefined;
  const shownWidth = () => Math.min(props.width, props.maxWidth);
  const resize = (width: number) =>
    props.onWidthChange(
      Math.min(
        props.maxWidth,
        EffectNumber.clamp(width, { minimum: SIDEBAR_WIDTH.min, maximum: SIDEBAR_WIDTH.max }),
      ),
    );
  /** How far the pointer is from the window edge this sidebar sits at. */
  const fromEdge = (clientX: number) =>
    props.side === "start" ? distanceFromStart(clientX) : distanceFromEnd(clientX);

  const containerWidth = () => {
    if (overlay()) return `${shownWidth()}px`;
    return props.side === "start" ? "var(--sidebar-start-width)" : "var(--sidebar-end-width)";
  };

  return (
    <div
      // The resize handle belongs to the sidebar as far as the immersive window's hover goes
      data-sidebar={props.side}
      data-resizing={dragging() ? "" : undefined}
      style={{
        width: containerWidth(),
      }}
      class={sidebarSlot({
        presentation: props.presentation,
        immersive: props.immersive,
        side: props.side,
        shown: props.shown,
        dragging: dragging(),
      })}
    >
      <div class="h-full" inert={!props.shown} style={{ width: `${shownWidth()}px` }}>
        {props.children}
      </div>
      <Show when={folded() ? props.rail : undefined}>
        {(rail) => (
          <div
            class={cn(
              "absolute inset-0 flex items-center justify-center bg-surface-0",
              props.side === "start"
                ? "border-e-hairline border-border"
                : "border-s-hairline border-border",
            )}
          >
            <IconButton
              label={rail().label}
              variant="quiet"
              size="icon-2xs"
              onClick={() => rail().onExpand()}
            >
              <ChevronRight class={cn("rtl:-scale-x-100", props.side === "end" && "rotate-180")} />
            </IconButton>
          </div>
        )}
      </Show>
      <Show when={props.shown}>
        <div
          role="separator"
          aria-label={props.label}
          aria-orientation="vertical"
          aria-valuenow={shownWidth()}
          aria-valuemin={SIDEBAR_WIDTH.min}
          aria-valuemax={SIDEBAR_WIDTH.max}
          tabindex="0"
          class={cn(
            "__INTERACTIVE__ absolute inset-y-0 z-10 w-1 cursor-col-resize border-solid border-transparent outline-none hover:border-brand/30 focus-visible:border-brand/30",
            props.side === "start" ? "inset-e-0 border-e-hairline" : "inset-s-0 border-s-hairline",
            dragging() && "border-brand/40",
          )}
          onPointerDown={(event) => {
            event.preventDefault();
            event.currentTarget.setPointerCapture(event.pointerId);
            setDragging(true);
          }}
          onPointerMove={(event) => dragging() && resize(fromEdge(event.clientX))}
          onLostPointerCapture={() => setDragging(false)}
          onDblClick={() => resize(SIDEBAR_WIDTH.initial)}
          onKeyDown={(event) => {
            if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
            event.preventDefault();
            // The handle moves towards the window edge on its right or its left
            const grows = ((event.key === "ArrowRight") === (props.side === "start")) !== isRtl();
            resize(shownWidth() + (grows ? KEYBOARD_STEP : -KEYBOARD_STEP));
          }}
        />
      </Show>
    </div>
  );
};

const SidebarFrame: Component<{
  class?: string | undefined;
  children: JSX.Element;
}> = (props) => (
  <aside
    class={cn(
      "flex size-full shrink-0 flex-col bg-surface-0 text-xs select-none [--scroll-fade-bg:var(--ui-surface-0)] print:hidden",
      props.class,
    )}
  >
    {props.children}
  </aside>
);

/** Keeps the sidebars of an immersive window open while the user writes. Quiet until it is hovered or on. */
const PinButton: Component<{ pinned: boolean; onChange: (pinned: boolean) => void }> = (props) => (
  <ToggleIconButton
    pressed={props.pinned}
    onChange={props.onChange}
    label={t().settings.pinSidebars}
    variant="quiet"
    size="icon-2xs"
  >
    <Pin class={props.pinned ? "" : "rotate-45"} />
  </ToggleIconButton>
);

/**
 * Collapses the sidebar of a classic window, or brings it back. The chevron points the way the
 * sidebar goes: at the window edge while it is open, back into the window while it is folded away.
 */
const CollapseButton: Component<{
  side: SidebarSide;
  collapsed: boolean;
  onChange: (collapsed: boolean) => void;
}> = (props) => (
  <ToggleIconButton
    pressed={props.collapsed}
    onChange={props.onChange}
    label={props.collapsed ? t().sidebar.expandSidebar : t().sidebar.collapseSidebar}
    variant="quiet"
    size="icon-2xs"
  >
    <ChevronRight
      class={cn("rtl:-scale-x-100", (props.side === "start") !== props.collapsed && "rotate-180")}
    />
  </ToggleIconButton>
);

/** The button that pins a sidebar open, or collapses it in a classic window. */
const ControlButton: Component<{ side: SidebarSide; control: SidebarControl }> = (props) => (
  <Show
    when={props.control.button() === "pin"}
    fallback={
      <CollapseButton
        side={props.side}
        collapsed={!props.control.open()}
        onChange={(collapsed) => props.control.setOpen(!collapsed)}
      />
    }
  >
    <PinButton pinned={props.control.open()} onChange={props.control.setOpen} />
  </Show>
);

interface ControlProps {
  control?: SidebarControl | undefined;
}

const SidebarTitle: Component<
  {
    title: string;
    /** A control at the far end of the row, such as the folder's sort menu. */
    action?: JSX.Element;
    side: SidebarSide;
  } & ControlProps
> = (props) => (
  <div class="flex items-center gap-1 ps-4 pe-2 pt-2">
    <div class="flex min-w-0 flex-1 items-center gap-1">
      <div
        dir="auto"
        class="min-w-0 truncate text-2xs font-medium text-muted-foreground"
        title={props.title}
      >
        {props.title}
      </div>
    </div>
    {props.action}
    <Show when={props.control}>
      {(control) => <ControlButton side={props.side} control={control()} />}
    </Show>
  </div>
);

/** A sidebar that holds one list, such as the outline or a folder, under its title. */
export const SidebarPanel: Component<
  {
    side: SidebarSide;
    title: string;
    /** A control at the far end of the row, such as the sort menu of the folder. */
    action?: JSX.Element;
    class?: string | undefined;
    children: JSX.Element;
  } & ControlProps
> = (props) => (
  <SidebarFrame class={props.class}>
    <SidebarTitle
      title={props.title}
      action={props.action}
      side={props.side}
      control={props.control}
    />
    <ScrollView class="min-w-0 flex-1">{props.children}</ScrollView>
  </SidebarFrame>
);

interface SidebarProps extends ControlProps {
  mode: SidebarMode;
  /** Which modes can be shown now; the switch appears only when both can. */
  hasOutline: boolean;
  hasFolder: boolean;
  /** Name of the folder shown in folder mode. */
  folderName: string;
  /** A control at the far end of the folder title, such as the sort menu. */
  folderAction?: JSX.Element;
  onModeChange: (mode: SidebarMode) => void;
  outline: JSX.Element;
  folder: JSX.Element;
  class?: string | undefined;
}

/** One sidebar with the outline and the folder as tabs, for the combined layout. */
export const Sidebar: Component<SidebarProps> = (props) => {
  const both = () => props.hasOutline && props.hasFolder;
  return (
    <SidebarFrame class={props.class}>
      <Show when={both() || props.control}>
        <div class="m-2 mb-0 flex items-center justify-end gap-1">
          <Show when={both()}>
            <SegmentedControl<SidebarMode>
              class="min-w-0 flex-1"
              value={props.mode}
              onChange={props.onModeChange}
              options={[
                { value: "outline", label: t().sidebar.outline, icon: <ListTree /> },
                { value: "folder", label: t().sidebar.folder, icon: <Folder /> },
              ]}
            />
          </Show>
          <Show when={props.control}>
            {(control) => <ControlButton side="start" control={control()} />}
          </Show>
        </div>
      </Show>
      <Show when={props.mode === "folder"}>
        <SidebarTitle title={props.folderName} action={props.folderAction} side="start" />
      </Show>
      {/* Both stay mounted so the expanded folders survive a switch to the outline */}
      <ScrollView class={cn("min-w-0 flex-1", props.mode !== "outline" && "hidden")}>
        {props.outline}
      </ScrollView>
      <ScrollView class={cn("min-w-0 flex-1", props.mode !== "folder" && "hidden")}>
        {props.folder}
      </ScrollView>
    </SidebarFrame>
  );
};
