import { defineConfig, globalIgnores } from "eslint/config";
import { builtinRules } from "eslint/use-at-your-own-risk";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

/**
 * Architecture boundaries from CLAUDE.md §3.
 *
 * ESLint keeps one set of options per rule per file, so two `no-restricted-imports` blocks would
 * overwrite each other. Each boundary therefore gets its own copy of the core rule under the
 * `boundaries/` namespace, which lets every boundary carry its own `files` and `ignores`.
 */
const coreRule = (name) => builtinRules.get(name);

const BOUNDARY_RULES = {
  "process-env": "no-restricted-properties",
  "process-env-import": "no-restricted-imports",
  prisma: "no-restricted-imports",
  hafsql: "no-restricted-imports",
  "hive-rpc": "no-restricted-imports",
  aioha: "no-restricted-imports",
  "label-providers": "no-restricted-imports",
  "server-from-ui": "no-restricted-imports",
  "data-in-client": "no-restricted-syntax",
  "data-in-chain": "no-restricted-imports",
  "raw-form-elements": "no-restricted-syntax",
};

const boundaries = {
  rules: Object.fromEntries(
    Object.entries(BOUNDARY_RULES).map(([name, rule]) => [name, coreRule(rule)]),
  ),
};

const SRC = "src/**/*.{ts,tsx,js,jsx,mjs}";
const DATA_FILES = "src/**/*.data.ts";

/** A boundary: `rule` options applied to every source file except the allowed ones. */
const boundary = (name, allowed, options) => ({
  files: [SRC],
  ignores: allowed,
  rules: { [`boundaries/${name}`]: ["error", ...options] },
});

const restrictImports = (patterns, message) => [
  { patterns: patterns.map((pattern) => ({ ...pattern, message })) },
];

const DATA_IMPORT = /\.data(\.tsx?)?$/.source;
const RAW_FORM_ELEMENT = /^(input|select|textarea|button)$/.source;

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  globalIgnores([".next/**", "out/**", "build/**", "next-env.d.ts", "src/generated/**"]),

  { plugins: { boundaries } },

  // process.env is read once, in src/config.
  boundary("process-env", ["src/config/**"], [
    {
      object: "process",
      property: "env",
      message: "Read configuration from src/config, never process.env directly.",
    },
  ]),
  boundary("process-env-import", ["src/config/**"], [
    {
      paths: ["process", "node:process"].map((name) => ({
        name,
        importNames: ["env"],
        message: "Read configuration from src/config, never process.env directly.",
      })),
    },
  ]),

  // Prisma client: only the db gateway and the data access layer.
  boundary(
    "prisma",
    ["src/server/db/**", DATA_FILES],
    restrictImports(
      [
        { group: ["@prisma/*", "prisma"] },
        { regex: "^(@/|(\\.\\.?/)+)(.*/)?(generated/prisma|server/db)(/|$)" },
      ],
      "Prisma is only used in src/server/db and *.data.ts files.",
    ),
  ),

  // HafSQL (pg): only the hafsql gateway and the data access layer.
  boundary(
    "hafsql",
    ["src/server/hafsql/**", DATA_FILES],
    restrictImports(
      [
        { group: ["pg", "pg-*", "@types/pg", "postgres"] },
        { regex: "^(@/|(\\.\\.?/)+)(.*/)?server/hafsql(/|$)" },
      ],
      "HafSQL (pg) is only used in src/server/hafsql and *.data.ts files.",
    ),
  ),

  // Hive RPC client libraries: only the hive-rpc gateway.
  boundary(
    "hive-rpc",
    ["src/server/hive-rpc/**"],
    restrictImports(
      [{ group: ["@hiveio/*", "hive-tx", "hive-tx/*"] }],
      "Hive RPC clients are only used in src/server/hive-rpc.",
    ),
  ),

  // Aioha: only the browser chain gateway.
  boundary(
    "aioha",
    ["src/chain/**"],
    restrictImports([{ group: ["@aioha/*"] }], "@aioha/* is only used in src/chain."),
  ),

  // Label providers live inside src/server/labels; everyone else uses its public index.
  boundary(
    "label-providers",
    ["src/server/labels/**"],
    restrictImports(
      [
        { regex: "^(@/|(\\.\\.?/)+)(.*/)?server/labels/." },
        { regex: "combflow", caseSensitive: false },
      ],
      "Label providers are only used inside src/server/labels. Import @/server/labels instead.",
    ),
  ),

  // Routes and components reach the server through src/domain (*.data.ts, *.actions.ts).
  {
    files: ["src/app/**/*.{ts,tsx}", "src/components/**/*.{ts,tsx}"],
    rules: {
      "boundaries/server-from-ui": [
        "error",
        ...restrictImports(
          [{ regex: "^(@/server|(\\.\\./)+server)(/|$)" }],
          "src/app and src/components go through src/domain (*.data.ts, *.actions.ts), not src/server.",
        ),
      ],
    },
  },

  // Browser code never imports the data access layer.
  {
    files: [SRC],
    rules: {
      "boundaries/data-in-client": [
        "error",
        {
          selector: `Program:has(> ExpressionStatement[directive="use client"]) :matches(ImportDeclaration, ExportNamedDeclaration, ExportAllDeclaration, ImportExpression)[source.value=/${DATA_IMPORT}/]`,
          message: "Client code may not import *.data.ts. Pass DTOs down as props or call a Server Action.",
        },
      ],
    },
  },
  {
    files: ["src/chain/**/*.{ts,tsx}", "src/**/*.chain.ts"],
    rules: {
      "boundaries/data-in-chain": [
        "error",
        ...restrictImports(
          [{ regex: DATA_IMPORT }],
          "Browser chain code may not import *.data.ts.",
        ),
      ],
    },
  },

  // Raw form controls only inside the shared primitives.
  boundary(
    "raw-form-elements",
    ["src/components/ui/**"],
    [
      {
        selector: `JSXOpeningElement[name.type="JSXIdentifier"][name.name=/${RAW_FORM_ELEMENT}/]`,
        message: "Use the shared control from src/components/ui instead of a raw form element.",
      },
      {
        selector: `CallExpression[arguments.0.value=/${RAW_FORM_ELEMENT}/]:matches([callee.name="createElement"], [callee.property.name="createElement"])`,
        message: "Use the shared control from src/components/ui instead of a raw form element.",
      },
    ],
  ),
]);
