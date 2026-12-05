import { Effect, Schema } from "effect";
import { localizedTextSchema } from "./localized";
import { permissionSchema } from "./permissions";

/** A folder name: lowercase letters, digits, dots and hyphens, starting and ending with one. */
const ID = /^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/;

/** The id of a plugin, which also names its folder under `plugins/`. */
export const pluginIdSchema = Schema.String.check(
  Schema.makeFilter((value) => ID.test(value), {
    message: "must be lowercase letters, digits, dots or hyphens",
  }),
);
/** A version of the plugin itself, with the prerelease and build parts semantic versioning adds. */
const VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

/**
 * The two visual surfaces a plugin may provide a module for. The host creates the page and the
 * canvas; the module only draws on them.
 */
export const pluginSurfacesSchema = Schema.Struct({
  background: Schema.optional(Schema.NonEmptyString),
  pointer: Schema.optional(Schema.NonEmptyString),
});

const semanticVersion = Schema.String.check(
  Schema.makeFilter((value) => VERSION.test(value), { message: "must be a semantic version" }),
);

const webAddress = Schema.String.check(
  Schema.makeFilter((value) => URL.canParse(value), { message: "must be a URL" }),
);

export const pluginManifestSchema = Schema.Struct({
  /** Names the plugin and its folder; never changes when the plugin updates. */
  id: pluginIdSchema,
  name: localizedTextSchema,
  version: semanticVersion,
  description: Schema.optional(localizedTextSchema),
  author: Schema.optional(Schema.String),
  license: Schema.optional(Schema.String),
  homepage: Schema.optional(webAddress),
  /** The Pupitre versions the plugin supports, as a semver range. */
  engines: Schema.optional(Schema.Struct({ pupitre: Schema.NonEmptyString })),
  /** The module the host runs for the plugin itself, beside the manifest. */
  main: Schema.optional(Schema.NonEmptyString),
  /** A stylesheet the host injects as the `plugin` cascade layer. */
  styles: Schema.optional(Schema.NonEmptyString),
  /** The module of each visual surface, beside the manifest. */
  surfaces: Schema.optional(pluginSurfacesSchema),
  permissions: Schema.Array(permissionSchema).pipe(Schema.withDecodingDefault(Effect.succeed([]))),
});

export type PluginManifest = typeof pluginManifestSchema.Type;
/** What a manifest file may leave out; the defaults fill it in when it is parsed. */
export type PluginManifestInput = typeof pluginManifestSchema.Encoded;

/** The host validates the file with `pluginManifestSchema` before it uses anything in it. */
export function defineManifest(manifest: PluginManifestInput): PluginManifestInput {
  return manifest;
}

export const parseManifest = Schema.decodeUnknownSync(pluginManifestSchema);

export const parsePluginId = Schema.decodeUnknownSync(pluginIdSchema);
