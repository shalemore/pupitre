import { closeBracketsKeymap } from "@codemirror/autocomplete";
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentLess,
  indentMore,
  isolateHistory,
} from "@codemirror/commands";
import {
  type LanguageSupport,
  foldedRanges,
  foldEffect,
  forceParsing,
  syntaxTree,
  unfoldAll,
} from "@codemirror/language";
import {
  closeSearchPanel,
  findNext,
  findPrevious,
  getSearchQuery,
  openSearchPanel,
  replaceAll,
  replaceNext,
  search,
  SearchQuery,
  searchPanelOpen,
  setSearchQuery,
} from "@codemirror/search";
import { Compartment, EditorState, Prec } from "@codemirror/state";
import { type Command, EditorView, keymap, placeholder } from "@codemirror/view";
import { desktop } from "@pupitre/desktop-api/client";
import type { FormatAction } from "@pupitre/desktop-api/format-actions";
import { t } from "@pupitre/i18n/solid";
import {
  alertTitles,
  codeHighlight,
  codeLanguageFor,
  diagramTheme,
  documentBaseUrl,
  documentFilePath,
  documentHtml,
  findActiveHeading,
  FULL_PARSE_TIMEOUT_MS,
  imageAlt,
  imageMarkdown,
  markdownFragment,
  markdownLanguage,
  type OutlineHeading,
  prerenderDiagrams,
  prerenderMath,
  textDirection,
} from "@pupitre/markdown";
import {
  closeInlineTags,
  imageCaptionClick,
  imageInput,
  markdownPairing,
  scrollToDocument,
  setPrinting,
  smartTyping,
} from "@pupitre/plugin-source-mode";
import { ScrollView } from "@pupitre/ui";
import { debounce, escapeHtml, messageOf } from "@pupitre/utils";
import { Number as EffectNumber, Option } from "effect";
import { createEffect, createSignal, onSettled, untrack, type Component } from "solid-js";
import { shownTheme } from "@/lib/appearance";
import {
  type DocumentPosition,
  flushDocumentPositions,
  rememberDocumentPosition,
} from "@/lib/document/positions";
import { reportFailure } from "@/lib/errors";
import { pickImage, saveImageNextTo } from "@/lib/image-files";
import { listen } from "@/lib/listen";
import { type PendingImages } from "@/lib/pending-images";
import { settings } from "@/lib/settings";
import { type TextStats } from "@/lib/text-stats";
import { withViewTransition } from "@/lib/view-transition";
import { pluginExtensions, pluginSettingsChanged, restoresScroll } from "@/plugins/registry";
import { cursorStyle, restartCursorBlink } from "./cursor";
import { readDiagramTheme } from "./diagram-theme";
import { documentKind, type DocumentKind, documentTitle, textDocumentHtml } from "./document";
import { documentObserver } from "./document-observer";
import { createStatsTracker } from "./document-stats";
import { folding, foldingKeymap } from "./folding";
import {
  formatKeymap,
  insertFenceBreak,
  insertParagraphBreak,
  insertTable,
  type MarkdownStyle,
  runFormatAction,
} from "./format-commands";
import { createOutlineTracker } from "./outline";
import { pageEnvironment } from "./page-environment";
import { pasteHtml } from "./paste-html";
import { renumberOrderedLists } from "./renumber-lists";
import {
  createMatchCounter,
  type MatchStats,
  type SearchOptions,
  selectedSearchText,
} from "./search";
import { layeredStyles } from "./styles";
import editorCss from "./editor.css?raw";

export interface MarkdownEditorHandle {
  getMarkdown: () => string;
  /** The document length, which a caller can read without copying the text. */
  getMarkdownLength: () => number;
  focus: () => void;
  /**
   * Replaces the whole text in one change, so a version picked from the history can be undone with
   * the undo of an ordinary edit; the view's own state changes rather than being rebuilt, which is
   * what keeps the caret, the scroll and the undo history around it.
   */
  replaceDocument: (text: string) => void;
  scrollTo: (pos: number) => void;
  getSelectedText: () => string;
  /** The selection as the editor sees it, or the caret as an empty range. */
  getSelection: () => { from: number; to: number; text: string };
  /** Brings a one-based line into view and leaves the caret at its start. */
  scrollToLine: (line: number) => void;
  /** Inserts the clipboard's text at the caret without the rich-text conversion a paste applies. */
  pastePlainText: (text: string) => void;
  /** Selects a range of the text, scrolls it into view and gives the editor the focus; used to show a match found in the folder. */
  revealRange: (from: number, to: number) => void;
  setSearch: (options: SearchOptions) => MatchStats;
  findNext: () => MatchStats;
  findPrevious: () => MatchStats;
  replaceNext: () => MatchStats;
  replaceAll: () => MatchStats;
  format: (action: FormatAction) => void;
  /**
   * Inserts an empty table of that many rows and columns, the rows counting the header, and puts the
   * caret in its first body cell.
   */
  insertTable: (rows: number, columns: number) => void;
  /**
   * Shows the whole document rendered and waits for fonts and diagrams, so a printout is complete;
   * the returned function goes back to editing.
   */
  prepareForPrint: () => Promise<() => void>;
  /** Writes images pasted before the document had a file next to it, see images.ts. */
  persistImages: (documentPath: string) => Promise<void>;
  /** Asks for an image file and links it at the caret, the way a pasted picture is linked. */
  insertImage: () => Promise<void>;
  /** The document as a self-contained HTML page, see lib/markdown/document-html.ts. */
  toHtml: () => Promise<string>;
  /**
   * The selection, or the whole document when nothing is selected, as the Markdown that was
   * copied and as the HTML fragment that stands for it in another application.
   */
  toHtmlFragment: () => Promise<{ markdown: string; html: string }>;
}

export interface MarkdownEditorProps {
  markdown: string;
  /** Where the reader left this document; applied once, when the editor is built for it. */
  initialPosition: DocumentPosition | undefined;
  /** file:// URL of the document folder, to resolve relative image paths; undefined if unsaved. */
  baseUrl: string | undefined;
  /** Path of the document; pasted images are saved next to it. */
  documentPath: string | undefined;
  /**
   * Pictures pasted into the document before it had a file. They belong to the tab rather than to
   * the editor, which is rebuilt every time another tab is shown.
   */
  pendingImages: PendingImages;
  /** Called once the editor exists, with its content as the clean baseline. */
  onReady: (markdown: string) => void;
  onMarkdownChange: () => void;
  onOutlineChange: (headings: OutlineHeading[]) => void;
  onActiveHeadingChange: (index: number) => void;
  onStatsChange: (stats: TextStats) => void;
  /** A count that had to be made in the background, once it is ready. */
  onMatchStatsChange: (stats: MatchStats) => void;
  ref: (handle: MarkdownEditorHandle) => void;
}

/** The syntax that formatting commands insert, as chosen in the settings. */
function markdownStyle(): MarkdownStyle {
  const {
    bulletMarker,
    emphasisMarker,
    strongMarker,
    fenceMarker,
    ruleMarker,
    incrementListMarker,
  } = settings();
  return {
    bulletMarker,
    emphasisMarker,
    strongMarker,
    fenceMarker,
    ruleMarker,
    incrementListMarker,
  };
}

/**
 * What shows the document rendered, or nothing in source mode, where the source of every construct
 * is the document: the markers, the tables, the images and the diagrams as they were written.
 */
/** How long a scroll or a keystroke settles before the place in the document is measured and saved. */
const POSITION_SAVE_DEBOUNCE_MS = 150;

/** In a list, Tab and Shift+Tab nest and unnest the item; elsewhere they keep their default. */
const inList: (command: Command) => Command = (command) => (view) => {
  const node = syntaxTree(view.state).resolveInner(view.state.selection.main.head, -1);
  for (let parent: typeof node | null = node; parent; parent = parent.parent) {
    if (parent.name === "ListItem") return command(view);
  }
  return false;
};

/** The CodeMirror compartments whose extensions a settings change swaps one at a time. */
interface EditorCompartments {
  plugins: Compartment;
  spellcheck: Compartment;
  cursor: Compartment;
  baseUrl: Compartment;
  documentPath: Compartment;
  diagramTheme: Compartment;
  pairing: Compartment;
  language: Compartment;
}

/** The parts of the editor that belong to this document and this window. */
interface EditorViewDependencies {
  parent: HTMLElement;
  markdown: boolean;
  kind: DocumentKind;
  text: string;
  baseUrl: string | undefined;
  documentPath: string | undefined;
  uploadImage: (file: File) => Promise<string>;
  scroller: HTMLElement;
  schedulePositionSave: () => void;
  stats: ReturnType<typeof createStatsTracker>;
  matches: ReturnType<typeof createMatchCounter>;
  outline: ReturnType<typeof createOutlineTracker>;
  onMarkdownChange: () => void;
  onActiveHeadingChange: (index: number) => void;
  compartments: EditorCompartments;
}

/** The source mode the editor is showing, shared by the plugin effect and print preparation. */
interface SourceModeState {
  current: boolean;
}

/** Builds the editor with every extension this document needs. */
function createEditorView({
  parent,
  markdown,
  kind,
  text,
  baseUrl,
  documentPath,
  uploadImage,
  scroller,
  schedulePositionSave,
  stats,
  outline,
  onMarkdownChange,
  onActiveHeadingChange,
  compartments,
}: EditorViewDependencies): EditorView {
  return new EditorView({
    parent,
    state: EditorState.create({
      doc: text,
      extensions: [
        history(),
        ...(markdown
          ? [
              smartTyping(() => ({
                // Read fresh on every keystroke rather than subscribing: CodeMirror calls this
                // outside any Solid scope, so an untracked read is the current value, not a
                // snapshot that goes stale
                smartQuotes: untrack(() => settings().smartQuotes),
                smartDashes: untrack(() => settings().smartDashes),
              })),
              compartments.pairing.of(markdownPairing(settings().autoPairMarkdown)),
              // Ahead of lang-markdown's Enter, which only continues lists and quotes
              Prec.highest(
                keymap.of([
                  { key: "Enter", run: insertFenceBreak },
                  { key: "Enter", run: insertParagraphBreak },
                ]),
              ),
            ]
          : []),
        keymap.of([
          ...(markdown ? formatKeymap(markdownStyle) : []),
          ...(markdown ? [{ key: "Tab", run: inList(indentMore), shift: inList(indentLess) }] : []),
          ...closeBracketsKeymap,
          ...defaultKeymap,
          ...foldingKeymap,
          ...historyKeymap,
        ]),
        compartments.language.of(markdown ? markdownLanguage : []),
        // After the language, so lang-html closes the block tags it can read from the tree
        ...(markdown ? [closeInlineTags()] : []),
        folding({
          fold: t().editor.fold,
          unfold: t().editor.unfold,
          foldedText: t().editor.foldedText,
        }),
        codeHighlight,
        ...(markdown
          ? [
              renumberOrderedLists(),
              imageInput(uploadImage),
              imageCaptionClick(),
              pasteHtml(markdownStyle),
              alertTitles.of(t().editor.alerts),
            ]
          : []),
        compartments.baseUrl.of(markdown ? documentBaseUrl.of(baseUrl) : []),
        compartments.documentPath.of(markdown ? documentFilePath.of(documentPath) : []),
        compartments.diagramTheme.of(markdown ? diagramTheme.of(readDiagramTheme()) : []),
        textDirection,
        search({ createPanel: () => ({ dom: document.createElement("div") }) }),
        ...(kind === "code" ? [] : [EditorView.lineWrapping]),
        EditorView.contentAttributes.of({
          class: "md-document md-text-cursor",
          "data-document-kind": kind,
        }),
        layeredStyles,
        ...(markdown ? [placeholder(t().editor.placeholder)] : []),
        compartments.plugins.of(pluginExtensions(settings())),
        compartments.spellcheck.of([]),
        compartments.cursor.of([]),
        restartCursorBlink,
        documentObserver(
          {
            onDocChange: (state, update) => {
              // Parsing the rest of a small document is not an edit, but it can make its count exact
              if (!outline.update(state, update)) stats.refresh(state);
            },
            onPositionChange: (position) =>
              onActiveHeadingChange(findActiveHeading(outline.current(), position)),
          },
          scroller,
        ),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            onMarkdownChange();
            stats.changed(update);
          }
          if (update.selectionSet) {
            schedulePositionSave();
            if (!update.docChanged) stats.selection(update.state);
          }
        }),
      ],
    }),
  });
}

/** Puts the reader back where they left off; true while the scroll that follows is still settling. */
function restoreInitialPosition(
  view: EditorView,
  initialPosition: DocumentPosition,
  settled: () => void,
): boolean {
  // A file can have grown shorter since it was last read, so its places sit at its end at most
  const length = view.state.doc.length;
  view.dispatch({ selection: { anchor: Math.min(initialPosition.caret, length) } });
  if (!restoresScroll(settings())) {
    // Typewriter mode holds the line being written in place and scrolls there itself; the line
    // that was at the top would only fight it
    return false;
  }
  const topLine = Math.min(initialPosition.topLine, length);
  view.dispatch({
    effects: EditorView.scrollIntoView(topLine, {
      // The line's top sat above the top edge by as much as it was cut off, and a negative
      // margin keeps that: the place is put back where it was rather than at the edge
      y: "start",
      yMargin: initialPosition.topOffset,
    }),
  });
  // CodeMirror only estimates the height of the lines above the window until it has measured
  // them, so the scroll settles over the next frames; reading the place back before that
  // would save where it landed rather than where it was
  requestAnimationFrame(() => requestAnimationFrame(settled));
  return true;
}

/** The handle methods that drive CodeMirror's search panel and report its match count. */
function createSearchCommands(
  view: EditorView,
  matches: ReturnType<typeof createMatchCounter>,
): Pick<
  MarkdownEditorHandle,
  "setSearch" | "findNext" | "findPrevious" | "replaceNext" | "replaceAll"
> {
  const run = (command: Command): MatchStats => {
    if (getSearchQuery(view.state).valid) command(view);
    return matches.request(view);
  };
  return {
    setSearch: (options) => {
      // Matches are highlighted only while CodeMirror's search panel is open
      if (options.search && !searchPanelOpen(view.state)) openSearchPanel(view);
      view.dispatch({ effects: setSearchQuery.of(new SearchQuery(options)) });
      if (!options.search) closeSearchPanel(view);
      return matches.request(view);
    },
    findNext: () => run(findNext),
    findPrevious: () => run(findPrevious),
    replaceNext: () => run(replaceNext),
    replaceAll: () => run(replaceAll),
  };
}

/** The handle methods that link an image into the document and write pending ones next to it. */
function createImageActions(
  view: EditorView,
  markdown: boolean,
  uploadImage: (file: File) => Promise<string>,
  persistView: (view: EditorView, documentPath: string) => Promise<void>,
): Pick<MarkdownEditorHandle, "insertImage" | "persistImages"> {
  const insertImage = async () => {
    // Only a Markdown document links a picture with Markdown syntax
    if (!markdown) return;
    try {
      const file = await pickImage();
      if (file === null) return;
      const src = await uploadImage(file);
      const link = imageMarkdown(imageAlt(file.name), src);
      // Picking and writing took a moment, so the caret the image goes to is read again here
      const { from, to } = view.state.selection.main;
      view.dispatch({
        changes: { from, to, insert: link },
        selection: { anchor: from + link.length },
        scrollIntoView: true,
      });
      view.focus();
    } catch (error) {
      await reportFailure(t().dialogs.imageFailed, messageOf(error));
    }
  };
  return {
    insertImage,
    persistImages: (documentPath) =>
      markdown ? persistView(view, documentPath) : Promise.resolve(),
  };
}

/** Shows the rendered document while printing, then puts the editing state back. */
function createPrintPreparation(
  view: EditorView,
  markdown: boolean,
  sourceMode: SourceModeState,
  pluginsCompartment: Compartment,
): MarkdownEditorHandle["prepareForPrint"] {
  const showSource = (nextSourceMode: boolean, animate = true): void => {
    if (!markdown || sourceMode.current === nextSourceMode) return;
    sourceMode.current = nextSourceMode;
    const reconfigure = () =>
      view.dispatch({
        effects: pluginsCompartment.reconfigure(
          pluginExtensions({ ...settings(), sourceMode: nextSourceMode }),
        ),
      });
    // The markers, the renderings and every line's height change at once: the window cross-fades
    // the two states instead of the document flashing from one to the other
    if (animate) withViewTransition(reconfigure);
    else reconfigure();
  };

  return async () => {
    const hadFocus = view.hasFocus;
    // The caret would be printed too
    view.contentDOM.blur();
    // A fold is a way of reading the document, not a part of it, so a printout shows it whole
    const printed = view.state.doc;
    const folded: { from: number; to: number }[] = [];
    foldedRanges(view.state).between(0, view.state.doc.length, (from, to) => {
      folded.push({ from, to });
    });
    unfoldAll(view);
    const restore = () => {
      // The folds go back to the lines they were made on, unless the document was edited
      // while it was being printed and they would stand for something else now
      if (folded.length > 0 && view.state.doc.eq(printed)) {
        view.dispatch({ effects: folded.map((range) => foldEffect.of(range)) });
      }
      if (hadFocus) view.focus();
    };
    if (!markdown) return restore;
    // A printout is always the rendered document, so source mode gives the preview back for it
    // and takes it out again afterwards. The extensions go in first: a printing field added by
    // the same change would not see the effect that turns printing on.
    const sourceModeAtStart = sourceMode.current;
    showSource(false, false);
    view.dispatch({ effects: setPrinting.of(true) });
    forceParsing(view, view.state.doc.length, FULL_PARSE_TIMEOUT_MS);
    await Promise.all([prerenderMath(view.state), prerenderDiagrams(view.state)]);
    return () => {
      view.dispatch({ effects: setPrinting.of(false) });
      showSource(sourceModeAtStart, false);
      restore();
    };
  };
}

export const MarkdownEditor: Component<MarkdownEditorProps> = (props) => {
  let container: HTMLDivElement | undefined;

  // Saved documents store pasted images in a folder next to them; unsaved ones keep them in memory
  const uploadImage = async (file: File): Promise<string> =>
    props.documentPath ? saveImageNextTo(props.documentPath, file) : props.pendingImages.add(file);

  const isMarkdown = () => documentKind(props.documentPath) === "markdown";

  // The editor is built once, in the `onSettled` below, where the element it lives in exists; a
  // setting then swaps only the extension it belongs to. Solid creates reactive primitives in a
  // component body alone, so these effects read the view through a signal and do nothing until it
  // is there, which is a tick after they are created.
  const [editor, setEditor] = createSignal<EditorView>();
  const compartments: EditorCompartments = {
    plugins: new Compartment(),
    spellcheck: new Compartment(),
    cursor: new Compartment(),
    baseUrl: new Compartment(),
    documentPath: new Compartment(),
    diagramTheme: new Compartment(),
    pairing: new Compartment(),
    language: new Compartment(),
  };

  // Source mode is part of the settings the plugin extensions are built from. The value here is
  // where the editor starts; the effect below follows the setting from then on
  const sourceMode: SourceModeState = { current: untrack(() => settings().sourceMode) };
  // The props follow the document the window shows, and by the time this editor is cleaned up that
  // is already the next one; what it showed itself is kept here instead. It starts as the document
  // the editor is built for and follows the prop from then on — a writable derived signal, the
  // way Solid asks local state that mirrors a prop to be seeded.
  const [path, setPath] = createSignal(() => props.documentPath);

  /**
   * Applies `value` to the editor once it exists, and again whenever the value changes: the view is
   * created a tick later, and reading it here is what makes the effect pick it up.
   */
  function applyToEditor<Value>(
    value: () => Value,
    apply: (view: EditorView, value: Value, markdown: boolean) => void,
  ): void {
    createEffect(
      () => {
        const view = editor();
        return view === undefined ? undefined : { view, value: value(), markdown: isMarkdown() };
      },
      (state) => {
        if (state !== undefined) apply(state.view, state.value, state.markdown);
      },
      { defer: true },
    );
  }

  // Only the characters that pair change, so the setting swaps that one extension and keeps the
  // text, the caret and the undo history as they are
  applyToEditor(
    () => settings().autoPairMarkdown,
    (view, autoPairMarkdown, markdown) => {
      if (!markdown) return;
      view.dispatch({
        effects: compartments.pairing.reconfigure(markdownPairing(autoPairMarkdown)),
      });
    },
  );

  // A built-in plugin reads the app's own settings. A change swaps the extensions it adds and lets
  // it react to what an extension alone cannot, such as scrolling to the caret.
  createEffect(
    () => ({ view: editor(), settings: settings(), markdown: isMarkdown() }),
    ({ view, settings: next, markdown }, previous) => {
      if (view === undefined) return;
      const reconfigure = () =>
        view.dispatch({
          effects: [
            compartments.plugins.reconfigure(pluginExtensions(next)),
            compartments.spellcheck.reconfigure(
              EditorView.contentAttributes.of({ spellcheck: String(next.spellcheck) }),
            ),
            compartments.cursor.reconfigure(cursorStyle(next.cursorShape, next.cursorBlink)),
          ],
        });
      // Source mode changes every line's height at once: the window cross-fades the two states
      // instead of the document flashing from one to the other
      const sourceModeChanged =
        previous !== undefined && previous.settings.sourceMode !== next.sourceMode;
      if (markdown && sourceModeChanged) withViewTransition(reconfigure);
      else reconfigure();
      sourceMode.current = next.sourceMode;
      pluginSettingsChanged(view, next, previous?.settings ?? next);
    },
  );

  // Save As and a rename move the document without rebuilding the editor, and the place it is at
  // belongs to the file it now lives in
  applyToEditor(
    () => props.documentPath,
    (view, nextPath) => {
      setPath(nextPath);
      view.dispatch({
        effects: compartments.documentPath.reconfigure(documentFilePath.of(nextPath)),
      });
    },
  );

  // Save As moves the document without rebuilding the editor; relative images resolve from the new folder
  applyToEditor(
    () => props.baseUrl,
    (view, baseUrl) =>
      view.dispatch({
        effects: compartments.baseUrl.reconfigure(documentBaseUrl.of(baseUrl)),
      }),
  );

  // Diagrams copy the theme's colors and the body font, so they are drawn again when either
  // changes. The appearance effects that set them were created first and have run by now.
  applyToEditor(
    () => [shownTheme(), settings().bodyFont, settings().fallbackFont] as const,
    (view) =>
      view.dispatch({
        effects: compartments.diagramTheme.reconfigure(diagramTheme.of(readDiagramTheme())),
      }),
  );

  onSettled(() => {
    if (!container) return;
    // CodeMirror scrolls a document taller than the window in the ScrollView around it rather than
    // in its own scroller, so that is where a place in the document is measured from
    const scroller = container;
    const kind = documentKind(props.documentPath);
    const markdown = kind === "markdown";
    let disposed = false;
    const stats = createStatsTracker((next) => props.onStatsChange(next));
    const matches = createMatchCounter((next) => props.onMatchStatsChange(next));
    const outline = createOutlineTracker((next) => props.onOutlineChange(next));

    // While the saved place is still on its way the editor must not save its own, or the top of
    // the document would replace the place it is about to go back to
    let restoring = props.initialPosition !== undefined;
    const savePosition = () => {
      if (restoring) return;
      // A document with no file behind it has no place to come back to
      const documentPath = path();
      if (documentPath === undefined) return;
      // The place is kept as the text that was read, not as a scroll height: CodeMirror only
      // estimates the height of the lines above the window until they have been in view, so a
      // height comes back a line or two away from where it was
      const height = scroller.getBoundingClientRect().top - view.documentTop;
      const top = view.lineBlockAtHeight(height);
      rememberDocumentPosition(documentPath, {
        caret: view.state.selection.main.head,
        topLine: top.from,
        topOffset: top.top - height,
      });
    };
    // Measuring the scroll position reads layout, so keystrokes and scroll frames coalesce it
    const schedulePositionSave = debounce(savePosition, POSITION_SAVE_DEBOUNCE_MS);

    const view = createEditorView({
      parent: container,
      markdown,
      kind,
      text: props.markdown,
      baseUrl: props.baseUrl,
      documentPath: props.documentPath,
      uploadImage,
      scroller,
      schedulePositionSave,
      stats,
      matches,
      outline,
      onMarkdownChange: props.onMarkdownChange,
      onActiveHeadingChange: props.onActiveHeadingChange,
      compartments,
    });
    // The effects above read it from here; until now they had nothing to reconfigure
    setEditor(view);

    stats.start(view.state);

    // A code grammar is a module of its own, so the text shows at once and takes its colors when
    // the grammar arrives. A text file has no grammar to wait for.
    if (kind === "code" && props.documentPath !== undefined) {
      const language = Option.getOrNull(codeLanguageFor(props.documentPath));
      void language?.load().then((support: LanguageSupport) => {
        if (!disposed) view.dispatch({ effects: compartments.language.reconfigure(support) });
      });
    }

    // CodeMirror keeps the text as a rope, so the string it was built from is the same text the
    // editor holds; copying it back would duplicate a large document for no reason. A lone carriage
    // return is the one character CodeMirror rewrites, so that case still reads the rope back.
    props.onReady(props.markdown.includes("\r") ? view.state.doc.toString() : props.markdown);
    view.focus();

    // The place is put back from the text it was taken from: the caret, and the line that was at
    // the top of the editor with as much of it cut off as was before
    if (props.initialPosition !== undefined) {
      restoring = restoreInitialPosition(view, props.initialPosition, () => {
        restoring = false;
      });
    }

    // Scrolling does not change the document, so the update listener does not report it
    const stopScrollSave = listen(scroller, "scroll", schedulePositionSave, { passive: true });
    // A window that closes before the next write of the places was due keeps them all the same
    const stopPageHide = listen(window, "pagehide", () => {
      schedulePositionSave.clear();
      savePosition();
      flushDocumentPositions();
    });

    const scrollToPosition = (pos: number) => {
      // The caret goes with the scroll, so the outline marks the heading that was chosen even
      // when the document is too short to bring it to the top
      view.dispatch({ selection: { anchor: pos } });
      scrollToDocument(view, pos);
      view.focus();
    };

    const searchCommands = createSearchCommands(view, matches);
    const imageActions = createImageActions(
      view,
      markdown,
      uploadImage,
      props.pendingImages.persistView,
    );
    const prepareForPrint = createPrintPreparation(
      view,
      markdown,
      sourceMode,
      compartments.plugins,
    );

    props.ref({
      getMarkdown: () => view.state.doc.toString(),
      getMarkdownLength: () => view.state.doc.length,
      focus: () => view.focus(),
      replaceDocument: (text) => {
        // A version that replaces the whole document swaps every rendering at once; the window
        // cross-fades the two texts instead of flashing the restored text in
        withViewTransition(() =>
          view.dispatch({
            changes: { from: 0, to: view.state.doc.length, insert: text },
            // A restored version starts at its own beginning, whatever was selected before
            selection: { anchor: 0 },
            scrollIntoView: true,
            // A change made by the app rather than typed would otherwise fold into the typing just
            // before it, and one Undo would take back more than the version that was restored
            annotations: [isolateHistory.of("full")],
          }),
        );
        view.focus();
      },
      scrollTo: scrollToPosition,
      scrollToLine: (line) => {
        // A plugin counts lines from one; a request past either end still lands in the document
        const number = EffectNumber.clamp(Math.trunc(line), {
          minimum: 1,
          maximum: view.state.doc.lines,
        });
        scrollToPosition(view.state.doc.line(number).from);
      },
      revealRange: (from, to) => {
        // The document may have been edited since the search read it from disk
        const length = view.state.doc.length;
        const start = Math.min(from, length);
        view.dispatch({
          selection: { anchor: start, head: Math.min(to, length) },
          effects: EditorView.scrollIntoView(start, { y: "center" }),
        });
        view.focus();
      },
      getSelectedText: () => selectedSearchText(view.state),
      getSelection: () => {
        const { from, to } = view.state.selection.main;
        return { from, to, text: view.state.sliceDoc(from, to) };
      },
      pastePlainText: (text) => {
        view.focus();
        view.dispatch(view.state.replaceSelection(text), {
          scrollIntoView: true,
          userEvent: "input.paste",
        });
      },
      ...searchCommands,
      format: (action) => {
        // A text or code file has no Markdown syntax to insert
        if (!markdown) return;
        runFormatAction(view, action, markdownStyle());
        view.focus();
      },
      insertTable: (rows, columns) => {
        if (!markdown) return;
        // The live preview opens the cell the caret lands in only for a change made while the
        // editor has the focus, and the size dialog held that until the size was picked
        view.focus();
        insertTable(view, rows, columns);
      },
      prepareForPrint,
      persistImages: imageActions.persistImages,
      insertImage: imageActions.insertImage,
      toHtml: async () => {
        if (!markdown) {
          return textDocumentHtml(documentTitle(props.documentPath), view.state.doc.toString());
        }
        forceParsing(view, view.state.doc.length, FULL_PARSE_TIMEOUT_MS);
        return documentHtml(view.state, documentTitle(props.documentPath), editorCss, {
          page: pageEnvironment(),
          readImage: (imagePath) => desktop.invoke("image:data-url", imagePath).catch(() => null),
          diagramTheme: readDiagramTheme(),
        });
      },
      toHtmlFragment: async () => {
        const { from, to } = view.state.selection.main;
        // Nothing selected copies the whole document
        const text = from === to ? view.state.sliceDoc(0) : view.state.sliceDoc(from, to);
        if (!markdown) return { markdown: text, html: `<pre>${escapeHtml(text)}</pre>` };
        return { markdown: text, html: await markdownFragment(view.state, text) };
      },
    });

    return () => {
      disposed = true;
      stopScrollSave();
      stopPageHide();
      outline.dispose();
      schedulePositionSave.clear();
      matches.cancel();
      stats.dispose();
      // The view is gone once this returns, so the place has to be taken from it beforehand
      savePosition();
      flushDocumentPositions();
      setEditor(undefined);
      view.destroy();
    };
  });

  return (
    <ScrollView
      ref={(element) => (container = element)}
      class="size-full overflow-x-hidden print:h-auto print:overflow-visible"
    />
  );
};
