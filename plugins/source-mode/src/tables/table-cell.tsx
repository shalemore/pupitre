import type { EditorView } from "@codemirror/view";
import { imageIn, type InlineImage, setImageLayout } from "@pupitre/markdown";
import { Option } from "effect";
import { type Component, createEffect } from "solid-js";
import { imageDom } from "#images/image-widget";

export interface CellPosition {
  row: number;
  column: number;
}

/** A picture in a cell, with the handle and bar that write a size back into the cell's source. */
export const TableCellImage: Component<{ view: EditorView; image: InlineImage }> = (props) => {
  let host: HTMLSpanElement | undefined;
  createEffect(
    () => props.image,
    (item) => {
      const image = imageIn(props.view.state, item.from, item.to);
      if (host === undefined || Option.isNone(image)) return;
      host.replaceChildren(
        imageDom(props.view, item.src, item.alt, item.title, item, true, undefined, (change) => {
          const current = Option.getOrNull(imageIn(props.view.state, item.from, item.to));
          if (current !== null) setImageLayout(props.view, current, change(current));
        }),
      );
      return () => host?.replaceChildren();
    },
  );
  return (
    <span
      ref={(element) => {
        host = element;
      }}
      class="block w-full"
    />
  );
};
