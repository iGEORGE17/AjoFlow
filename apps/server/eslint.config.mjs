import globals from "globals";
import { config as baseConfig } from "@repo/eslint-config/base";

/** @type {import("eslint").Linter.Config[]} */
export default [
  ...baseConfig,
  {
    ignores: ["dist/**", "dist-test/**"],
  },
  {
    files: ["**/*.ts", "**/*.mjs"],
    languageOptions: {
      globals: {
        ...globals.node,
      },
      parserOptions: {
        requireConfigFile: false,
        babelOptions: {
          presets: ["@babel/preset-typescript"],
          parserOpts: {
            plugins: ["decorators-legacy"],
          },
        },
      },
    },
    rules: {
      // TypeScript handles undefined symbols and unused locals/params accurately (including interfaces & DI constructor properties).
      "no-undef": "off",
      "no-unused-vars": "off",
    },
  },
];
