// Template for one-off, type-aware ts-morph rewrites. Write a rewrite once, run it over the
// workspace, review the single diff, and remove the rewrite after it lands.
//
// Usage: bun scripts/codemod.ts [tsconfig.json]

import { Node, Project, SyntaxKind, type SourceFile } from "ts-morph";

const tsConfigFilePath = process.argv[2] ?? "tsconfig.json";
const project = new Project({ tsConfigFilePath });
const changed: string[] = [];

/** Example rewrite: `text.replace(/pattern/g, ...)` -> `text.replaceAll(/pattern/g, ...)`. */
function useReplaceAll(source: SourceFile): boolean {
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
