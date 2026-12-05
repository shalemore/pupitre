import type { DraftSession } from "@pupitre/desktop-api";
import { LINE_ENDINGS, TEXT_ENCODINGS } from "@pupitre/desktop-api";
import { Result, Schema } from "effect";

/**
 * A draft comes back from a file a crash may have cut short, so a host reads one only when it is
 * whole. The schema sits apart from the contract that declares the type: the preload script
 * bundles everything the contract pulls at runtime, so a schema library stays out of it.
 */
const draftSchema = Schema.Struct({
  path: Schema.optional(Schema.String),
  folder: Schema.optional(Schema.String),
  baseUrl: Schema.optional(Schema.String),
  markdown: Schema.String,
  savedMarkdown: Schema.String,
  lineEnding: Schema.Literals(LINE_ENDINGS),
  encoding: Schema.Literals(TEXT_ENCODINGS),
  isSample: Schema.Boolean,
});

const draftSessionSchema = Schema.Struct({
  tabs: Schema.mutable(Schema.Array(draftSchema)),
  active: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
});

/** A draft file is the app's own, so a key it does not know means the file is not one of ours. */
const STRICT = { onExcessProperty: "error" } as const;
const decodeSession = Schema.decodeUnknownResult(draftSessionSchema, STRICT);
const decodeDraft = Schema.decodeUnknownResult(draftSchema, STRICT);

/**
 * The drafts a host kept, read the way it wrote them. A draft of a single-document version of the
 * app is one tab, so a crash before an update still comes back; anything else that does not read as
 * a whole session is null, and the host drops it rather than failing to restore it at every start.
 */
export function readDraftSession(value: unknown): DraftSession | null {
  const session = decodeSession(value);
  if (Result.isSuccess(session)) {
    const { tabs, active } = session.success;
    if (tabs.length === 0) return null;
    // The index is only useful while it points at a tab the session holds
    return { tabs, active: Math.min(active, tabs.length - 1) };
  }
  const single = decodeDraft(value);
  return Result.isSuccess(single) ? { tabs: [single.success], active: 0 } : null;
}
