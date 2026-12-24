import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import eslintConfigPrettier from "eslint-config-prettier";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Apaga reglas de formato que maneja Prettier. Siempre al final.
  eslintConfigPrettier,
  globalIgnores([
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // OpenSCAD compilado a WebAssembly (código de terceros, sección Diseño 3D).
    "public/openscad/openscad.js",
  ]),
]);

export default eslintConfig;
