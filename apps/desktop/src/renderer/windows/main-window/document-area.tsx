import { IMAGE_FILE } from "@pupitre/desktop-api";
import type { OutlineHeading } from "@pupitre/markdown";
import { cva } from "class-variance-authority";
import { isPending, lazy, Show, type Accessor, type Component, type Setter } from "solid-js";
import { FindBar } from "@/features/editor/find-bar";
import { ImagePreview } from "@/features/editor/image-preview";
import type { MarkdownEditorHandle } from "@/features/editor/markdown-editor";
import type { MatchStats, SearchOptions } from "@/features/editor/search";
import { WelcomeScreen } from "@/features/welcome/welcome-screen";
import { documentPosition } from "@/lib/document/positions";
import type { Tab } from "@/lib/document/tab";
import { recentFiles } from "@/lib/recent-files";
import type { TextStats } from "@/lib/text-stats";
import { PluginBackground } from "./plugin-surfaces";

export type FindMode = "closed" | "find" | "replace";

/** Whether a path names a picture, which the content area shows instead of the editor. */
export const isImagePath = (path: string | undefined) =>
  path !== undefined && IMAGE_FILE.test(path);

/** The document stands on a card of its own in an immersive window, and lies flat on a classic one. */
const card = cva(
  "@container flex min-w-0 flex-1 flex-col overflow-hidden print:@container-normal print:block print:overflow-visible",
  {
    variants: {
      immersive: {
        true: "rounded-lg bg-surface-1 shadow-sm print:rounded-none print:shadow-none",
      },
      // A background plugin draws on the window, so the card must not paint over it
      clear: {
        true: "bg-transparent shadow-none [--scroll-fade-bg:transparent]",
      },
    },
  },
);

/** CodeMirror and the editor around it load when a document is shown, not with the welcome screen. */
const MarkdownEditor = lazy(async () => {
  const { MarkdownEditor: Component } = await import("@/features/editor/markdown-editor");
  return { default: Component };
});

interface DocumentAreaProps {
  immersive: Accessor<boolean>;
  /** The tab on show; undefined while startup is still restoring one. */
  activeTab: Accessor<Tab | undefined>;
  findMode: Accessor<FindMode>;
  searchOptions: Accessor<SearchOptions>;
  matchStats: Accessor<MatchStats>;
  editor: Accessor<MarkdownEditorHandle | undefined>;
  setEditor: Setter<MarkdownEditorHandle | undefined>;
  hasBackgroundPlugin: Accessor<boolean>;
  onNewDocument: () => void;
  onOpenFile: () => void;
  onOpenRecent: (path: string) => void;
  onEditorReady: (markdown: string) => void;
  onMarkdownChange: () => void;
  onOutlineChange: (headings: OutlineHeading[]) => void;
  onActiveHeadingChange: (index: number) => void;
  onStatsChange: (stats: TextStats) => void;
  onMatchStatsChange: (stats: MatchStats) => void;
  setFindMode: Setter<FindMode>;
  setSearchOptions: Setter<SearchOptions>;
  closeFind: () => void;
  onToggleReplace: () => void;
  onFindNext: () => void;
  onFindPrevious: () => void;
  onReplaceNext: () => void;
  onReplaceAll: () => void;
}

/**
 * The document on its own card: the welcome screen until a tab exists, then the find bar and the
 * editor (or a picture) for the tab on show. An immersive window paints the card on the window
 * background; a background plugin takes its place, so the card must not paint over it.
 */
export const DocumentArea: Component<DocumentAreaProps> = (props) => {
  return (
    <div class={card({ immersive: props.immersive(), clear: props.hasBackgroundPlugin() })}>
      <div class="flex min-h-0 flex-1 overflow-hidden print:block print:overflow-visible">
        <Show
          when={props.activeTab()}
          fallback={
            // While startup is restoring what an earlier session left, the tabs are being
            // written on the async path and the frame is held; reading the pending state keeps
            // the welcome screen from flashing and then giving way to the document coming back.
            <Show when={isPending(props.activeTab)} fallback={<main class="flex-1" />}>
              <main class="flex-1">
                <WelcomeScreen
                  recentFiles={recentFiles()}
                  onNewDocument={props.onNewDocument}
                  onOpenFile={props.onOpenFile}
                  onOpenRecent={props.onOpenRecent}
                />
              </main>
            </Show>
          }
        >
          {(tab) => (
            <main class="relative isolate h-full flex-1 overflow-hidden print:h-auto print:overflow-visible">
              <PluginBackground />
              <Show when={props.findMode() !== "closed"}>
                <FindBar
                  class={props.immersive() ? "top-title-bar" : undefined}
                  showReplace={props.findMode() === "replace"}
                  options={props.searchOptions()}
                  matchStats={props.matchStats()}
                  onToggleReplace={props.onToggleReplace}
                  onClose={props.closeFind}
                  onOptionsChange={props.setSearchOptions}
                  onFindNext={props.onFindNext}
                  onFindPrevious={props.onFindPrevious}
                  onReplaceNext={props.onReplaceNext}
                  onReplaceAll={props.onReplaceAll}
                />
              </Show>

              {/* Rebuild the editor per document id, which is a new one for every tab and every reload; Save As only changes the path, so the editor and its undo history stay */}
              <Show when={tab().doc.id} keyed>
                <Show
                  when={isImagePath(tab().doc.path)}
                  fallback={
                    <MarkdownEditor
                      markdown={tab().markdown}
                      initialPosition={documentPosition(tab().doc.path)}
                      baseUrl={tab().doc.baseUrl}
                      documentPath={tab().doc.path}
                      pendingImages={tab().pendingImages}
                      onReady={props.onEditorReady}
                      onMarkdownChange={props.onMarkdownChange}
                      onOutlineChange={props.onOutlineChange}
                      onActiveHeadingChange={props.onActiveHeadingChange}
                      onStatsChange={props.onStatsChange}
                      onMatchStatsChange={props.onMatchStatsChange}
                      ref={props.setEditor}
                    />
                  }
                >
                  <ImagePreview baseUrl={tab().doc.baseUrl} path={tab().doc.path} />
                </Show>
              </Show>
            </main>
          )}
        </Show>
      </div>
    </div>
  );
};
