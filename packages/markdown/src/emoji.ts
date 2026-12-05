import { Emoji, type MarkdownConfig } from "@lezer/markdown";
import { Option } from "effect";
import { nameToEmoji } from "gemoji";

/** The parser of `:name:` shortcodes, without the syntax color that Lezer gives its nodes: text such as 12:30:45 holds some. */
export const emojiSyntax: MarkdownConfig = { ...Emoji, defineNodes: ["Emoji"] };

/** The emoji a `:name:` shortcode stands for; names that are not emoji, such as the 30 in 12:30:45, give none. */
export function emojiFor(shortcode: string): Option.Option<string> {
  const name = shortcode.slice(1, -1);
  return Object.hasOwn(nameToEmoji, name) ? Option.fromNullishOr(nameToEmoji[name]) : Option.none();
}
