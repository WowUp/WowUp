module.exports = {
  env: {
    browser: true,
    node: true,
    es6: true,
    es2017: true,
  },
  overrides: [
    {
      files: ["*.ts"],
      extends: [
        "eslint:recommended",
        "plugin:@typescript-eslint/eslint-recommended",
        "plugin:@typescript-eslint/recommended",
        "plugin:@typescript-eslint/recommended-requiring-type-checking",
        "prettier",
      ],
      parser: "@typescript-eslint/parser",
      parserOptions: {
        ecmaVersion: 10,
        tsconfigRootDir: __dirname,
        project: [
          "./tsconfig.serve.json",
          "./src/tsconfig.app.json",
          "./src/tsconfig.spec.json",
          "./app/tsconfig.spec.json",
        ],
        sourceType: "module",
        ecmaFeatures: {
          modules: true,
        },
      },
      plugins: ["@typescript-eslint", "@angular-eslint/eslint-plugin"],
      rules: {
        "@typescript-eslint/indent": [
          "error",
          2,
          {
            SwitchCase: 1,
            CallExpression: { arguments: "first" },
            FunctionExpression: { parameters: "first" },
            FunctionDeclaration: { parameters: "first" },
          },
        ],
        "@typescript-eslint/no-empty-function": 0,
        "@typescript-eslint/no-explicit-any": "off",
        "@typescript-eslint/no-var-requires": 0,
        "@typescript-eslint/no-unsafe-call": 0,
        "@typescript-eslint/no-unsafe-member-access": 0,
        "@typescript-eslint/no-unsafe-assignment": 0,
        "@typescript-eslint/no-unsafe-return": 0,
        "@typescript-eslint/explicit-member-accessibility": "error",
        "@typescript-eslint/no-floating-promises": "error",
        "@typescript-eslint/no-misused-promises": "error",
        "@angular-eslint/use-injectable-provided-in": "error",
        "@angular-eslint/no-attribute-decorator": "error",
        "no-var": "error",
      },
    },
    // Shell/bundle boundary, see SHELL_BUNDLE_PLAN.md. The shell (wowup-shell) ships in the signed binary and
    // the bundle updates without it, so app code may only use the shell's published contract. The shell's
    // side of the rule is in wowup-shell/.eslintrc.js.
    {
      files: ["app/**/*.ts", "src/**/*.ts"],
      excludedFiles: ["*.spec.ts"],
      rules: {
        "no-restricted-imports": [
          "error",
          {
            patterns: [
              {
                group: ["**/wowup-shell/*", "!**/wowup-shell/contract"],
                message: "Only wowup-shell/contract/ is part of the shell's contract with app code.",
              },
            ],
          },
        ],
      },
    },
    // The renderer runs without Node (contextIsolation, UI_DECOUPLING_PLAN.md, Phase 8): it reaches Node and
    // Electron only through main, over the preload's window.wowup. src/common is shared with main, so it
    // stays Node-free too. Types from electron are fine (`import type`), they're erased.
    {
      files: ["src/**/*.ts"],
      excludedFiles: ["*.spec.ts", "src/app/tests/**"],
      rules: {
        "@typescript-eslint/no-restricted-imports": [
          "error",
          {
            paths: [
              ...[
                "assert",
                "buffer",
                "child_process",
                "crypto",
                "events",
                "fs",
                "fs/promises",
                "fs-extra",
                "module",
                "net",
                "os",
                "path",
                "stream",
                "url",
                "util",
                "zlib",
              ].map((name) => ({
                name,
                message: "The renderer has no Node: do this in main. Paths belong there too, the UI passes ids.",
              })),
              ...["electron", "electron/main", "electron/renderer", "electron/common"].map((name) => ({
                name,
                allowTypeImports: true,
                message: "The renderer reaches Electron through window.wowup; import only types (`import type`).",
              })),
            ],
            patterns: [
              {
                group: ["node:*"],
                message: "The renderer has no Node: do this in main.",
              },
            ],
          },
        ],
      },
    },
    // App code can't assume it's running from the install directory once bundles are downloaded, so files
    // are resolved through app/bundle-paths.ts.
    {
      files: ["app/**/*.ts"],
      excludedFiles: ["*.spec.ts"],
      rules: {
        "no-restricted-syntax": [
          "error",
          {
            selector: "CallExpression[callee.property.name='getAppPath']",
            message: "Use app/bundle-paths.ts; the bundle may not live in the install directory.",
          },
          {
            selector: "Identifier[name=/^__(dirname|filename)$/]",
            message: "Use app/bundle-paths.ts; the bundle may not live in the install directory.",
          },
        ],
      },
    },
    {
      files: ["*.component.html"],
      parser: "@angular-eslint/template-parser",
      plugins: ["@angular-eslint/template"],
      rules: {
        "@angular-eslint/template/banana-in-box": "error",
        "@angular-eslint/template/no-negated-async": "error",
      },
    },
  ],
};
