import type { Draft, DraftSession } from "@pupitre/desktop-api";
import { desktop } from "@pupitre/desktop-api/client";
import { debounce } from "@pupitre/utils";
import { Option } from "effect";
import type { DocumentEditor } from "./editor";
import { isDraftable, isImageTab, type Tab } from "./tab";

// A draft follows the pause after typing, not the keystrokes themselves; the main process writes it out a moment later
const DRAFT_WRITE_DELAY = 1000;
// A draft copies the text of every changed tab into the profile; a document this large would make
// every pause and every close write hundreds of megabytes, so it is not drafted at all
const MAX_DRAFT_CHARACTERS = 8 * 1024 * 1024;

type DraftEditor = DocumentEditor;

/** What a draft reads: the open tabs and, for the one on show, the editor that holds its latest text. */
export interface DraftSource {
  tabs: () => readonly Tab[];
  activeTabId: () => number | undefined;
  editor: () => DraftEditor | undefined;
}

/**
 * Keeps the tabs with unsaved changes in the draft the main process writes into the profile, so a
 * crash leaves something to offer back when the window opens again.
 */
export function createDocumentDrafts(source: DraftSource) {
  /** The text of a tab as a draft would keep it, or none when it is too large to copy. */
  const draftText = (tab: Tab): Option.Option<string> => {
    const editor = tab.id === source.activeTabId() ? source.editor() : undefined;
    if (editor !== undefined) {
      return editor.getMarkdownLength() > MAX_DRAFT_CHARACTERS
        ? Option.none()
        : Option.some(editor.getMarkdown());
    }
    return tab.markdown.length <= MAX_DRAFT_CHARACTERS ? Option.some(tab.markdown) : Option.none();
  };

  /** One tab as a crash would leave it: the text being edited, and the version it is compared to. */
  const draftOfTab = (tab: Tab): Option.Option<Draft> => {
    if (isImageTab(tab)) return Option.none();
    return Option.map(draftText(tab), (markdown) => ({
      path: tab.doc.path,
      folder: tab.doc.folder,
      baseUrl: tab.doc.baseUrl,
      markdown,
      savedMarkdown: tab.savedMarkdown,
      lineEnding: tab.doc.lineEnding,
      encoding: tab.doc.encoding,
      isSample: tab.doc.isSample,
    }));
  };

  /** What a crash would bring back: every tab with unsaved changes, and which of them was being edited. */
  const currentDraft = (): Option.Option<DraftSession> => {
    const unsaved = source
      .tabs()
      .filter(isDraftable)
      .map((tab) => ({ tab, draft: draftOfTab(tab) }))
      .filter((entry): entry is { tab: Tab; draft: Option.Some<Draft> } =>
        Option.isSome(entry.draft),
      );
    if (unsaved.length === 0) return Option.none();
    // The active tab is only among them when it has changes of its own; the first one stands in otherwise
    const active = unsaved.findIndex(({ tab }) => tab.id === source.activeTabId());
    return Option.some({
      tabs: unsaved.map(({ draft }) => draft.value),
      active: Math.max(active, 0),
    });
  };

  const writeDraft = debounce(() => {
    Option.match(currentDraft(), {
      onNone: () => void desktop.invoke("draft:clear"),
      onSome: (draft) => void desktop.invoke("draft:write", draft),
    });
  }, DRAFT_WRITE_DELAY);

  const dropDraft = () => {
    writeDraft.clear();
    void desktop.invoke("draft:clear");
  };

  /** Keeps what is unsaved right now, for a window that closes before the delay of the draft ends. */
  const flushDraft = () => {
    const draft = currentDraft();
    writeDraft.clear();
    Option.match(draft, {
      onNone: () => dropDraft(),
      onSome: (kept) => void desktop.invoke("draft:write", kept),
    });
  };

  return { dropDraft, flushDraft, writeDraft };
}
