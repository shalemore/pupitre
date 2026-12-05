import type { MenuEntry } from "@pupitre/desktop-api/menu";
import { t } from "@pupitre/i18n/solid";
import type { Settings } from "@pupitre/settings";
import { IconButton } from "@pupitre/ui";
import { Option } from "effect";
import { ArrowUpDown } from "lucide-solid";
import { Show, type Component } from "solid-js";
import { MenuPopup } from "@/components/menu-popup";
import { createMenu } from "@/lib/menu-state";
import { settings, updateSettings } from "@/lib/settings";

type FolderSort = Settings["folderSort"];

/** The orders the menu offers, in the order it shows them. */
const SORTS: readonly FolderSort[] = ["name", "modified", "created"];

function labelOf(sort: FolderSort): string {
  switch (sort) {
    case "name":
      return t().sidebar.sortName;
    case "modified":
      return t().sidebar.sortModified;
    case "created":
      return t().sidebar.sortCreated;
  }
}

/**
 * The menu that orders the folder, beside its title: the order is a setting, so the main process
 * lists every folder again once it changes.
 */
export const FolderSortButton: Component<{
  /** Tells the window that a panel hangs out of the sidebar, so the immersive chrome stays put. */
  onHoldOpenChange?: (open: boolean) => void;
}> = (props) => {
  const panel = createMenu<DOMRect>({ onOpenChange: props.onHoldOpenChange });

  const entries = (): MenuEntry[] =>
    SORTS.map((sort) => ({
      type: "item",
      id: sort,
      label: labelOf(sort),
      checked: settings().folderSort === sort,
    }));

  return (
    <>
      <IconButton
        label={t().sidebar.sort}
        variant="quiet"
        size="icon-2xs"
        aria-haspopup="menu"
        aria-expanded={panel.open() !== undefined ? "true" : "false"}
        onClick={(event) => {
          if (panel.open() !== undefined) panel.close();
          // A press on the button while the menu is open closes it from outside first, and the
          // press must not open it again
          else if (!panel.closing()) panel.show(event.currentTarget.getBoundingClientRect());
        }}
      >
        <ArrowUpDown />
      </IconButton>
      <Show when={panel.shown()} keyed>
        {(place) => (
          <MenuPopup
            entries={entries()}
            anchor={place}
            closing={panel.closing()}
            onSelect={(entry) => {
              panel.close();
              const sort = Option.fromNullishOr(SORTS.find((order) => order === entry.id));
              if (Option.isSome(sort)) void updateSettings({ folderSort: sort.value });
            }}
            onClose={panel.close}
          />
        )}
      </Show>
    </>
  );
};
