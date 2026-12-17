import js from "@eslint/js";
import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["dist"] },
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    files: ["**/*.{ts,tsx}"],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
    },
    plugins: {
      "react-hooks": reactHooks,
      "react-refresh": reactRefresh,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      // Make hooks rules strict to catch infinite loops
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "warn",
      // Diagnósticos del React Compiler, que este proyecto NO usa (React 18 sin babel-plugin-react-compiler): el plugin v7 los trae como
      // error en `recommended`. Marcan patrones correctos sin el compilador (cargar datos en un efecto, una ref con el último callback,
      // `Date.now()` al dibujar una cuenta regresiva). Quedan como aviso para verlos si algún día se enciende el compilador. Lista de salida 1.5.
      "react-hooks/set-state-in-effect": "warn",
      "react-hooks/refs": "warn",
      "react-hooks/purity": "warn",
      "react-refresh/only-export-components": ["warn", { allowConstantExport: true }],
      "@typescript-eslint/no-unused-vars": "off",
      "@typescript-eslint/no-explicit-any": "off",
    },
  },
  {
    // Servidor, reglas compartidas y pruebas corren en node.
    files: ["server/**/*.ts", "shared/**/*.ts", "tests/**/*.ts"],
    languageOptions: { globals: { ...globals.node } },
  },
  {
    // Las pruebas de jest corren como CommonJS y cargan las migraciones (`migrations/*.cjs`, CommonJS) con `require`. En el servidor,
    // que corre como módulo ES, `require` no existe: ahí la regla sigue siendo error.
    files: ["tests/**/*.test.ts"],
    rules: { "@typescript-eslint/no-require-imports": "off" },
  },
  {
    // Playwright: el `use` de una fixture no es un hook de React, y `async ({}, use)` es la forma que exige para una fixture sin
    // dependencias.
    files: ["tests/e2e-real/**/*.ts"],
    rules: { "react-hooks/rules-of-hooks": "off", "no-empty-pattern": "off" },
  },
);
