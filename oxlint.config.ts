import { defineConfig } from "oxlint";
import base from "./.agents/skills/typescript-engineering/oxlint.config.mjs";

export default defineConfig({
  extends: [base],
  plugins: ["vitest"],
  jsPlugins: ["oxlint-tailwindcss"],
  settings: {
    tailwindcss: {
      entryPoint: "apps/desktop/src/renderer/app.css",
    },
  },
  rules: {
    "tailwindcss/no-conflicting-classes": "error",
    "tailwindcss/no-contradicting-variants": "warn",
    "tailwindcss/no-duplicate-classes": "warn",
    "tailwindcss/no-dynamic-classes": "error",
    "tailwindcss/no-unknown-classes": "error",
    "tailwindcss/enforce-canonical": "warn",
    "tailwindcss/enforce-negative-arbitrary-values": "warn",
    "tailwindcss/no-deprecated-classes": "error",
    "tailwindcss/no-unnecessary-arbitrary-value": "warn",
    "tailwindcss/consistent-variant-order": "warn",
    "tailwindcss/enforce-consistent-important-position": "warn",
    "tailwindcss/enforce-consistent-variable-syntax": "warn",
    "tailwindcss/enforce-shorthand": "warn",
    // Class ordering is handled by oxfmt's sortTailwindcss
    "tailwindcss/enforce-sort-order": "off",
    "tailwindcss/no-unnecessary-whitespace": "warn",
  },
  ignorePatterns: [
    ".agents/**",
    "apps/desktop/out/**",
    "apps/desktop/release/**",
    "packages/*/dist/**",
    // Panda generates them; there is nothing to fix by hand there
    "apps/desktop/src/renderer/styled-system/**",
    "packages/*/src/styled-system/**",
    "plugins/*/dist/**",
  ],
});
