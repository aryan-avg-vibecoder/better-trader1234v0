import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    // The dashboard fetches data on mount / when the selected conversation
    // changes — the standard React "effect synchronizes with an external
    // system" pattern (react.dev/learn/you-might-not-need-an-effect
    // explicitly endorses fetch-on-mount). This rule's static analysis
    // can't tell that the setState call happens after an `await`, so it
    // flags the pattern as if it were synchronous.
    files: ["app/page.tsx"],
    rules: {
      "react-hooks/set-state-in-effect": "off",
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
