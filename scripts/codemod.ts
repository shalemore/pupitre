// One-off, type-aware rewrites over the whole workspace. Each rewrite is written once, kept here
// while it can still match something, and the diff it produces is reviewed before it is committed.
//
// `pnpm run codemod`

import { Node, Project, SyntaxKind, type SourceFile } from "ts-morph";

const project = new Project({
  tsConfigFilePath: "apps/desktop/tsconfig.web.json",
  skipAddingFilesFromTsConfig: true,
});
for (const glob of [
  "apps/desktop/{src,scripts,e2e}/**/*.{ts,tsx}",
  "packages/*/src/**/*.{ts,tsx}",
  "plugins/*/src/**/*.{ts,tsx}",
  "scripts/**/*.ts",
]) {
  project.addSourceFilesAtPaths(glob);
}

const changed: string[] = [];

/** `text.replace(/pattern/g, …)` is `text.replaceAll(/pattern/g, …)`: a global regex replaces everything either way. */
function useReplaceAll(source: SourceFile) {
  let touched = false;
  for (const call of source.getDescendantsOfKind(SyntaxKind.CallExpression)) {
    const callee = call.getExpression();
    if (!Node.isPropertyAccessExpression(callee) || callee.getName() !== "replace") continue;
    const [pattern] = call.getArguments();
    if (pattern === undefined || !Node.isRegularExpressionLiteral(pattern)) continue;
    if (!pattern.getLiteralText().endsWith("/g")) continue;
    callee.getNameNode().replaceWithText("replaceAll");
    touched = true;
  }
  return touched;
}

for (const source of project.getSourceFiles()) {
  if (!useReplaceAll(source)) continue;
  source.saveSync();
  changed.push(source.getFilePath());
}

console.log(
  changed.length === 0
    ? "Nothing to rewrite."
    : `Rewrote ${changed.length} file(s):\n${changed.map((file) => `  ${file}`).join("\n")}`,
);
