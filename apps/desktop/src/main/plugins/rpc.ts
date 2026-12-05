import { join } from "node:path";
import {
  localizedTextSchema,
  localize,
  rpcFailure,
  type Permission,
  type PluginManifest,
  type RpcResult,
} from "@pupitre/plugin-sdk";
import { messageOf } from "@pupitre/utils";
import { Result, Schema } from "effect";
import { clipboard, ipcMain, net, Notification } from "electron";
import log from "electron-log/main";
import { currentLocale } from "../i18n";
import { DocumentBridgeTimeoutError, requestDocument } from "./document-bridge";
import { pluginIdForSender } from "./host";
import { pluginsFolder } from "./paths";
import {
  pluginCommandSchema,
  readEffectiveSettingsValues,
  readPlugin,
  readSettingsValues,
  settingsMetaFields,
  writeCommands,
  writeSettingsMeta,
  writeSettingsValues,
  type StoredSettingsMeta,
} from "./plugin-files";
import { activePluginWorkspaceRoot, disableFailedPlugin, publishPlugins } from "./registry";
import { deleteValue, getValue, setValue } from "./storage";

/** The permission each method needs; a method not named here cannot be called. */
const PERMISSIONS = {
  "document.read": "document:read",
  "document.info": "document:read",
  "document.replace": "document:write",
  "document.insert": "document:write",
  "document.selection": "editor:selection",
  "editor.scrollToLine": "editor:scroll",
  "clipboard.read": "clipboard:read",
  "clipboard.write": "clipboard:write",
  "notifications.show": "notifications",
  "storage.get": "storage",
  "storage.set": "storage",
  "storage.delete": "storage",
  "network.fetch": "network",
} as const satisfies Record<string, Permission>;

/** Methods the app itself calls through the same bridge; they need no permission. */
const HOST_METHODS = ["host.settings", "host.commands", "host.failed", "settings.get"] as const;

type HostMethod = (typeof HOST_METHODS)[number];
type Method = keyof typeof PERMISSIONS | HostMethod;

function isMethod(value: string): value is Method {
  return Object.hasOwn(PERMISSIONS, value) || HOST_METHODS.some((method) => method === value);
}

function isPermissionMethod(method: Method): method is keyof typeof PERMISSIONS {
  return Object.hasOwn(PERMISSIONS, method);
}

const parseParams = <S extends Schema.ConstraintDecoder<unknown>>(
  schema: S,
  params: unknown,
): S["Type"] => Schema.decodeUnknownSync(schema)(params);

const textParams = Schema.Struct({ text: Schema.String });
const lineParams = Schema.Struct({ line: Schema.Int.check(Schema.isGreaterThan(0)) });
const keyParams = Schema.NonEmptyString.check(Schema.isMaxLength(256));
const valueParams = Schema.Struct({ key: keyParams, value: Schema.Unknown });
const notificationParams = Schema.Struct({ message: localizedTextSchema });
/** The stored metadata plus the defaults the host keeps only on the first report. */
const settingsMetaParams = Schema.Struct({
  ...settingsMetaFields,
  defaults: Schema.optional(Schema.Record(Schema.String, Schema.Unknown)),
});
const networkMethod = Schema.Literals(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD"]);
const networkParams = Schema.Struct({
  url: Schema.String,
  init: Schema.optional(
    Schema.Struct({
      method: Schema.optional(networkMethod),
      headers: Schema.optional(Schema.Record(Schema.String, Schema.String)),
      body: Schema.optional(Schema.String),
    }),
  ),
});
const requestSchema = Schema.Struct({
  id: Schema.Int,
  method: Schema.String,
  params: Schema.Unknown,
});
const commandsParams = Schema.Struct({
  commands: Schema.mutable(Schema.Array(pluginCommandSchema)),
});
const failureParams = Schema.Struct({ message: Schema.String });

/** How much a plugin may read from one response, and how long it may wait for it. */
const MAX_RESPONSE_BYTES = 5 * 1024 * 1024;
const NETWORK_TIMEOUT_MS = 10_000;

async function execute(
  id: string,
  manifest: PluginManifest,
  method: Method,
  params: unknown,
): Promise<unknown> {
  const folder = join(pluginsFolder(), id);
  switch (method) {
    case "document.read":
      return requestDocument({ method: "read" });
    case "document.info":
      return requestDocument({ method: "info" });
    case "document.replace":
      return requestDocument({ method: "replace", text: parseParams(textParams, params).text });
    case "document.insert":
      return requestDocument({ method: "insert", text: parseParams(textParams, params).text });
    case "document.selection":
      return requestDocument({ method: "selection" });
    case "editor.scrollToLine":
      return requestDocument({
        method: "scrollToLine",
        line: parseParams(lineParams, params).line,
      });
    case "clipboard.read":
      return clipboard.readText();
    case "clipboard.write":
      await clipboard.writeText(parseParams(textParams, params).text);
      return undefined;
    case "notifications.show": {
      const message = localize(parseParams(notificationParams, params).message, currentLocale());
      if (Notification.isSupported()) {
        new Notification({ title: localize(manifest.name, currentLocale()), body: message }).show();
      }
      return undefined;
    }
    case "storage.get":
      return getValue(folder, parseParams(keyParams, params));
    case "storage.set": {
      const { key, value } = parseParams(valueParams, params);
      setValue(folder, key, value);
      return undefined;
    }
    case "storage.delete":
      deleteValue(folder, parseParams(keyParams, params));
      return undefined;
    case "network.fetch":
      return fetchUrl(parseParams(networkParams, params));
    case "host.settings": {
      const meta = parseParams(settingsMetaParams, params);
      const stored: StoredSettingsMeta = { schema: meta.schema };
      if (meta.title !== undefined) stored.title = meta.title;
      if (meta.description !== undefined) stored.description = meta.description;
      if (meta.fields !== undefined) stored.fields = meta.fields;
      writeSettingsMeta(folder, stored);
      if (Object.keys(readSettingsValues(folder)).length === 0 && meta.defaults !== undefined) {
        writeSettingsValues(folder, meta.defaults);
      }
      publishPlugins();
      return undefined;
    }
    case "host.commands": {
      const { commands } = parseParams(commandsParams, params);
      writeCommands(folder, commands);
      publishPlugins();
      return undefined;
    }
    case "host.failed": {
      const { message } = parseParams(failureParams, params);
      log.error(`The plugin ${id} failed to initialize: ${message}`);
      disableFailedPlugin(id);
      return undefined;
    }
    case "settings.get":
      return readEffectiveSettingsValues(
        join(pluginsFolder(), id),
        id,
        activePluginWorkspaceRoot(),
      );
  }
}

async function readChunks(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  chunks: Uint8Array[],
  totalBytes: number,
): Promise<string> {
  const { done, value } = await reader.read();
  if (done) return Buffer.concat(chunks, totalBytes).toString("utf8");
  const nextBytes = totalBytes + value.byteLength;
  if (nextBytes > MAX_RESPONSE_BYTES) {
    await reader.cancel();
    throw new Error("The response is too large");
  }
  chunks.push(value);
  return readChunks(reader, chunks, nextBytes);
}

async function readBoundedBody(response: Response): Promise<string> {
  if (response.body === null) return "";
  const reader = response.body.getReader();
  try {
    return await readChunks(reader, [], 0);
  } finally {
    reader.releaseLock();
  }
}

async function fetchUrl(params: typeof networkParams.Type): Promise<unknown> {
  const url = new URL(params.url);
  if (url.protocol !== "https:") throw new Error("Only https URLs can be fetched");
  const init = params.init;
  const request: NonNullable<Parameters<typeof net.fetch>[1]> = {
    method: init?.method ?? "GET",
    signal: AbortSignal.timeout(NETWORK_TIMEOUT_MS),
  };
  if (init?.headers !== undefined) request.headers = init.headers;
  if (init?.body !== undefined) request.body = init.body;
  const response = await net.fetch(url.href, request);
  const declared = Number(response.headers.get("content-length") ?? 0);
  if (declared > MAX_RESPONSE_BYTES) {
    await response.body?.cancel();
    throw new Error("The response is too large");
  }
  const body = await readBoundedBody(response);
  return { status: response.status, headers: Object.fromEntries(response.headers), body };
}

async function run(id: string, method: Method, params: unknown): Promise<RpcResult<unknown>> {
  const plugin = readPlugin(join(pluginsFolder(), id));
  if (plugin === undefined) return rpcFailure("denied", "The plugin is not installed");
  if (!plugin.enabled) return rpcFailure("denied", "The plugin is not enabled");
  if (isPermissionMethod(method)) {
    const permission = PERMISSIONS[method];
    const allowed =
      plugin.manifest.permissions.includes(permission) && plugin.granted.includes(permission);
    if (!allowed) return rpcFailure("denied", `The plugin was not granted ${permission}`);
  }
  try {
    return { ok: true, value: await execute(id, plugin.manifest, method, params) };
  } catch (error: unknown) {
    if (error instanceof Schema.SchemaError) return rpcFailure("invalid", messageOf(error));
    if (
      error instanceof DocumentBridgeTimeoutError ||
      (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError"))
    ) {
      return rpcFailure("timeout", messageOf(error));
    }
    return rpcFailure("internal", messageOf(error));
  }
}

/** The only way a plugin page reaches the app: every call names a method, a sender and a grant. */
export function registerPluginRpc(): void {
  ipcMain.handle("plugin:rpc", async (event, value: unknown): Promise<RpcResult<unknown>> => {
    const id = pluginIdForSender(event.sender);
    if (id === undefined) return rpcFailure("denied", "This page is not a plugin");
    const request = Schema.decodeUnknownResult(requestSchema)(value);
    if (Result.isFailure(request)) return rpcFailure("invalid", "The request is malformed");
    if (!isMethod(request.success.method)) {
      return rpcFailure("unsupported", `Unknown method: ${request.success.method}`);
    }
    return run(id, request.success.method, request.success.params);
  });
}
