import { defineConfig } from "oxlint";

export default defineConfig({
  categories: {
    correctness: "error",
    suspicious: "error",
    perf: "error",
  },
  plugins: ["unicorn", "typescript", "oxc"],
  ignorePatterns: ["**/node_modules/**", "**/dist/**", "**/*.{mjs,cjs,js,d.ts,d.mts}"],
  rules: {
    // --- TypeScript: strictness, imports, and unnecessary assertions ---
    // An exhaustive switch over a union ends a function on a path the rule counts as falling off
    // its end, though TypeScript proves no case is left; `noImplicitReturns` catches real holes.
    "typescript/consistent-return": "off",
    "typescript/consistent-type-imports": [
      "error",
      { prefer: "type-imports", fixStyle: "inline-type-imports" },
    ],
    "typescript/consistent-type-exports": [
      "error",
      { fixMixedExportsWithInlineTypeSpecifier: true },
    ],
    "typescript/no-explicit-any": "error",
    "typescript/no-non-null-asserted-nullish-coalescing": "error",
    "typescript/no-non-null-assertion": "error",
    "typescript/no-unnecessary-boolean-literal-compare": "error",
    "typescript/no-unnecessary-condition": "error",
    "typescript/no-unnecessary-type-arguments": "error",
    "typescript/no-unnecessary-type-assertion": "error",
    "typescript/prefer-includes": "error",
    "typescript/prefer-nullish-coalescing": [
      "error",
      { ignoreConditionalTests: true, ignorePrimitives: { string: true } },
    ],
    "typescript/prefer-optional-chain": "error",
    "typescript/prefer-string-starts-ends-with": "error",
    "typescript/switch-exhaustiveness-check": [
      "error",
      { considerDefaultExhaustiveForUnions: true },
    ],

    // --- Core ESLint: readability, modern syntax, and dead assignments ---
    "eslint/eqeqeq": "error",
    // Sequential loops (polling, retries, cursor pagination) legitimately await each step.
    "eslint/no-await-in-loop": "off",
    "eslint/no-duplicate-imports": ["error", { allowSeparateTypeImports: true }],
    "eslint/no-else-return": "error",
    "eslint/no-lonely-if": "error",
    "eslint/no-nested-ternary": "error",
    "eslint/no-restricted-imports": [
      "error",
      {
        patterns: [
          {
            group: ["zod", "zod/*"],
            message: "Do not introduce `zod`; use Effect `Schema` for all validation.",
          },
        ],
      },
    ],
    "eslint/no-useless-assignment": "error",
    "eslint/no-useless-computed-key": "error",
    "eslint/no-useless-concat": "error",
    "eslint/no-useless-return": "error",
    "eslint/no-var": "error",
    "eslint/prefer-const": "error",
    "eslint/prefer-object-has-own": "error",
    "no-unused-vars": [
      "error",
      {
        argsIgnorePattern: "^_",
        varsIgnorePattern: "^_",
      },
    ],

    // Immutable object spread inside .map() is preferred over in-place Object.assign mutation.
    "oxc/no-map-spread": "off",

    // --- Unicorn: modern platform APIs and concise idioms ---
    "unicorn/consistent-function-scoping": "off",
    "unicorn/no-lonely-if": "error",
    "unicorn/no-useless-promise-resolve-reject": "error",
    "unicorn/no-useless-switch-case": "error",
    "unicorn/prefer-array-find": "error",
    "unicorn/prefer-array-flat": "error",
    "unicorn/prefer-array-flat-map": "error",
    "unicorn/prefer-array-some": "error",
    "unicorn/prefer-at": "error",
    "unicorn/prefer-date-now": "error",
    "unicorn/prefer-default-parameters": "error",
    "unicorn/prefer-export-from": "error",
    "unicorn/prefer-modern-dom-apis": "error",
    "unicorn/prefer-modern-math-apis": "error",
    "unicorn/prefer-negative-index": "error",
    "unicorn/prefer-node-protocol": "error",
    "unicorn/prefer-number-properties": "error",
    "unicorn/prefer-optional-catch-binding": "error",
    "unicorn/prefer-regexp-test": "error",
    "unicorn/prefer-set-has": "error",
    "unicorn/prefer-string-replace-all": "error",
    "unicorn/prefer-string-slice": "error",
    "unicorn/prefer-string-trim-start-end": "error",
    "unicorn/prefer-structured-clone": "error",
  },
});
