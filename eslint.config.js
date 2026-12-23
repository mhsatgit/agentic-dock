import js from "@eslint/js";
import globals from "globals";
import tseslint from "typescript-eslint";

const sharedTsRules = {
  "no-eval": "error",
  "no-implied-eval": "error",
  "no-new-func": "error",
  "no-script-url": "error",
  "@typescript-eslint/no-explicit-any": "error",
  "@typescript-eslint/no-unused-vars": [
    "error",
    {
      argsIgnorePattern: "^_",
      varsIgnorePattern: "^_",
    },
  ],
  "@typescript-eslint/consistent-type-imports": [
    "error",
    {
      prefer: "type-imports",
      fixStyle: "inline-type-imports",
    },
  ],
};

export default [
  {
    ignores: [
      "**/dist/**",
      "**/build/**",
      "**/coverage/**",
      "**/node_modules/**",
      ".ref/**",
      "reference-repos/**",
      "tmp/**",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked.map((config) => ({
    ...config,
    files: ["**/*.ts", "**/*.mts"],
  })),
  {
    files: ["**/*.ts", "**/*.mts"],
    ignores: ["apps/showcase/vite.config.ts"],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: "module",
      globals: {
        ...globals.browser,
        ...globals.es2022,
      },
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: sharedTsRules,
  },
  {
    files: ["apps/showcase/vite.config.ts"],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: "module",
      globals: {
        ...globals.node,
        ...globals.es2022,
      },
      parserOptions: {
        projectService: false,
        project: ["./apps/showcase/tsconfig.node.json"],
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: sharedTsRules,
  },
  {
    files: ["eslint.config.js", "**/*.config.ts", "**/*.config.mjs"],
    languageOptions: {
      globals: {
        ...globals.node,
      },
    },
  },
];
