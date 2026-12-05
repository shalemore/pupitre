import { Option } from "effect";
import { toSlashes } from "./paths";

/**
 * A path under a folder root, written the way the pins file and the Markdown links write it:
 * forward slashes, no leading or trailing one, and no segment that leaves the folder.
 */
export function pinKeyOf(path: string): Option.Option<string> {
  const key = toSlashes(path).replaceAll(/^\/+|\/+$/g, "");
  if (key === "") return Option.none();
  const segments = key.split("/");
  if (segments.some((segment) => segment === "" || segment === "." || segment === "..")) {
    return Option.none();
  }
  return Option.some(key);
}
