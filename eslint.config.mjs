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
  "hive-crypto": "no-restricted-imports",
  signer: "no-restricted-imports",
  "signer-key": "no-restricted-imports",
  "account-creator": "no-restricted-imports",
  "creator-key": "no-restricted-imports",
  custody: "no-restricted-imports",
  "custody-key": "no-restricted-imports",
  "image-hoster": "no-restricted-imports",
  threespeak: "no-restricted-imports",
  "threespeak-key": "no-restricted-imports",
  google: "no-restricted-imports",
  aioha: "no-restricted-imports",
  "label-providers": "no-restricted-imports",
  "server-from-ui": "no-restricted-imports",
  "data-in-client": "no-restricted-syntax",
  "data-in-chain": "no-restricted-imports",
  "raw-form-elements": "no-restricted-syntax",
  "cn-import": "no-restricted-imports",
  icons: "no-restricted-imports",
  "inline-svg": "no-restricted-syntax",
  "raw-colours": "no-restricted-syntax",
  "client-chain": "no-restricted-imports",
  "client-chain-inside": "no-restricted-imports",
  "ui-text": "no-restricted-syntax",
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

/** Text attributes people read or hear; a literal in them must come from the messages file. */
const UI_TEXT_ATTRIBUTES = "aria-label|aria-description|aria-valuetext|title|placeholder|alt|label|hint|description|heading|emptyText";
/** Two letters in a row: a word. Hive units and a bare URL scheme ("https://") are not words of ours. */
const UI_WORD = "^(?!(?:https?:..|HIVE|HBD|HP)$).*[A-Za-z]{2,}";
const UI_TEXT_MESSAGE = "User-facing text comes from the messages file (useTranslations / getTranslations), never a literal. docs/I18N.md.";
/** Characters and Hive units that may stand as JSX text without a message. */
const UI_SYMBOLS = ["·", "@", "/", "—", "–", "−", "+", "%", "#", "(", ")", ",", ":", "…", "×", "|", "*", "≈", "HIVE", "HBD", "HP"];

const DATA_IMPORT = /\.data(\.tsx?)?$/.source;
const ICON_MODULE = "src/components/ui/icons.tsx";

/**
 * Raw colours in class strings or styles (CLAUDE.md §5: semantic tokens only; values live in
 * src/app/globals.css). Catches Tailwind palette classes (bg-red-500, text-white), arbitrary colour
 * values (bg-[#fff], text-[rgb(…)]), CSS colour functions, bare hex strings, and the `dark:`
 * variant (components must not know which theme is active).
 */
const PALETTE =
  "(slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-[0-9]{2,3}";
const COLOUR_UTILITY = "(bg|text|border|ring|outline|fill|stroke|from|via|to|shadow|decoration|accent|caret|divide|placeholder)";
const RAW_COLOUR = [
  `(^|[^a-z-])${COLOUR_UTILITY}-(black|white|${PALETTE})([^a-z0-9-]|$)`,
  "-\\[(#|rgb|hsl|oklch|oklab|lab|lch|color)",
  "(^|[^a-z-])(rgba?|hsla?|oklch|oklab)\\(",
  "^#([0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$",
  "(^|\\s)dark:",
].join("|");
const RAW_COLOUR_MESSAGE =
  "No raw colours or dark: variants. Use a semantic token (bg-card, text-muted-foreground, text-like …); theme values live in src/app/globals.css.";
const RAW_FORM_ELEMENT = /^(input|select|textarea|button)$/.source;

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  globalIgnores([".next/**", "out/**", "build/**", "next-env.d.ts", "src/generated/**"]),

  { plugins: { boundaries } },

  // process.env is read once, in src/config. src/instrumentation.ts reads NEXT_RUNTIME, which
  // Next.js inlines at build time so the edge build drops the Node-only branch (instrumentation.md).
  boundary("process-env", ["src/config/**", "src/instrumentation.ts"], [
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
      [{ group: ["@hiveio/*"] }],
      "Hive RPC clients are only used in src/server/hive-rpc.",
    ),
  ),

  // Hive crypto (hive-tx: keys, signatures, later transaction signing): only the hive-crypto gateway.
  boundary(
    "hive-crypto",
    ["src/server/hive-crypto/**"],
    restrictImports(
      [{ group: ["hive-tx", "hive-tx/*"] }],
      "hive-tx is only used in src/server/hive-crypto.",
    ),
  ),

  // The server signer (docs/AUTH.md §4): only the signing DAL may call it, and only the signer may
  // read the app account's key. Nothing else can reach the key or sign.
  boundary(
    "signer",
    ["src/server/signer/**", "src/domain/signing/**"],
    restrictImports(
      [{ regex: "^(@/|(\\.\\.?/)+)(.*/)?server/signer(/|$)" }],
      "The signer gateway is only called by src/domain/signing/signing.data.ts.",
    ),
  ),
  boundary(
    "signer-key",
    ["src/server/signer/**", "src/config/signer-key.ts"],
    restrictImports(
      [{ regex: "^(@/|(\\.\\.?/)+)(.*/)?(config/)?signer-key$" }],
      "The app account's key is only read by the signer gateway (src/server/signer).",
    ),
  ),

  // Account creation (docs/AUTH.md §10): only the account creation DAL may call the creator
  // gateway; only the creator reads the app account's ACTIVE key; only the creator and that DAL
  // reach custody (which seals keys and has no decrypt entry point); only custody reads its secrets.
  boundary(
    "account-creator",
    ["src/server/account-creator/**", "src/domain/account-creation/*.data.ts"],
    restrictImports(
      [{ regex: "^(@/|(\\.\\.?/)+)(.*/)?server/account-creator(/|$)" }],
      "The account creator gateway is only called by src/domain/account-creation/*.data.ts.",
    ),
  ),
  boundary(
    "creator-key",
    ["src/server/account-creator/**", "src/config/creator-key.ts"],
    restrictImports(
      [{ regex: "^(@/|(\\.\\.?/)+)(.*/)?(config/)?creator-key$" }],
      "The app account's active key is only read by the account creator gateway (src/server/account-creator).",
    ),
  ),
  boundary(
    "custody",
    ["src/server/custody/**", "src/server/account-creator/**"],
    restrictImports(
      [{ regex: "^(@/|(\\.\\.?/)+)(.*/)?server/custody(/|$)" }],
      "Custody (sealed owner keys) is only used by the account creator gateway (src/server/account-creator).",
    ),
  ),
  boundary(
    "custody-key",
    ["src/server/custody/**", "src/config/custody-key.ts"],
    restrictImports(
      [{ regex: "^(@/|(\\.\\.?/)+)(.*/)?(config/)?custody-key$" }],
      "The custody secrets are only read by the custody gateway (src/server/custody).",
    ),
  ),

  // The image hoster (uploads under the app account's name) and the image re-encoder (sharp, which
  // strips EXIF and GPS): only the hoster gateway and the media DAL.
  boundary(
    "image-hoster",
    ["src/server/image-hoster/**", "src/domain/media/*.data.ts", "src/domain/media/*.data.test.ts"],
    restrictImports(
      [{ group: ["sharp"] }, { regex: "^(@/|(\\.\\.?/)+)(.*/)?server/image-hoster(/|$)" }],
      "The image hoster gateway and sharp are only used by src/domain/media/*.data.ts.",
    ),
  ),

  // 3Speak: the read API (someone else's servers: light, cached, never from the browser) for the video
  // DAL, the upload side (docs/AUTH.md §9 "Video uploads") for the media DAL; only the gateway reads
  // the API key (it authenticates our app, and 3Speak trusts the owner we name).
  boundary(
    "threespeak",
    ["src/server/threespeak/**", "src/domain/video/*.data.ts", "src/domain/video/*.data.test.ts", "src/domain/media/*.data.ts", "src/domain/media/*.data.test.ts"],
    restrictImports(
      [{ regex: "^(@/|(\\.\\.?/)+)(.*/)?server/threespeak(/|$)" }],
      "The 3Speak gateway is only called by src/domain/video/*.data.ts and src/domain/media/*.data.ts.",
    ),
  ),
  boundary(
    "threespeak-key",
    ["src/server/threespeak/**", "src/config/threespeak-key.ts"],
    restrictImports(
      [{ regex: "^(@/|(\\.\\.?/)+)(.*/)?(config/)?threespeak-key$" }],
      "The 3Speak API key is only read by the 3Speak gateway (src/server/threespeak).",
    ),
  ),

  // OpenID Connect (jose: ID token verification): only the Google gateway.
  boundary(
    "google",
    ["src/server/google/**"],
    restrictImports(
      [{ group: ["jose", "jose/*"] }, { regex: "^(@/|(\\.\\.?/)+)(.*/)?server/google/oidc$" }],
      "jose and the OIDC steps are only used in src/server/google; call its index.",
    ),
  ),

  // Aioha: only the browser chain gateway.
  boundary(
    "aioha",
    ["src/chain/**"],
    restrictImports([{ group: ["@aioha/*"] }], "@aioha/* is only used in src/chain."),
  ),

  // The browser's chain reads (docs/HAFSQL_NOTES.md §19): only browser components use them, and they
  // reach nothing of the server (no gateway, no DAL, no request APIs), only pure domain modules.
  boundary(
    "client-chain",
    ["src/client-chain/**", "src/components/**"],
    restrictImports(
      [{ regex: "^(@/|(\\.\\.?/)+)(.*/)?client-chain(/|$)" }],
      "src/client-chain is used only by browser components (src/components).",
    ),
  ),
  {
    files: ["src/client-chain/**/*.{ts,tsx}"],
    rules: {
      "boundaries/client-chain-inside": [
        "error",
        ...restrictImports(
          [
            { regex: "^(@/|(\\.\\./)+)server(/|$)" },
            { regex: DATA_IMPORT },
            { regex: "\\.actions(\\.tsx?)?$" },
            { group: ["server-only", "next/headers", "next/cache", "next/server"] },
          ],
          "src/client-chain runs in the browser: pure domain modules only, never the server, a DAL or a Server Action.",
        ),
      ],
    },
  },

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

  // One class-merging helper: the `cn` package (what shadcn generates). No local wrapper, no clsx/tailwind-merge.
  boundary("cn-import", [], restrictImports(
    [{ group: ["clsx", "tailwind-merge", "classnames"] }, { regex: "^(@/|(\\.\\./)+)lib/utils$" }],
    "Import { cn } from \"cn\". There is no local cn wrapper.",
  )),

  // One icon module.
  boundary("icons", [ICON_MODULE], restrictImports(
    [{ group: ["lucide-react", "lucide-react/*", "@radix-ui/react-icons", "react-icons", "react-icons/*"] }],
    "Import icons from @/components/ui/icons.",
  )),
  boundary("inline-svg", [ICON_MODULE], [
    {
      selector: 'JSXOpeningElement[name.name="svg"]',
      message: "No inline SVG. Add the icon to src/components/ui/icons.tsx and import it from there.",
    },
  ]),

  // Semantic colour tokens only.
  boundary("raw-colours", [], [
    { selector: `Literal[value=/${RAW_COLOUR}/]`, message: RAW_COLOUR_MESSAGE },
    { selector: `TemplateElement[value.raw=/${RAW_COLOUR}/]`, message: RAW_COLOUR_MESSAGE },
  ]),

  // All user-facing text comes from the messages file (CLAUDE.md §5, docs/I18N.md §5): no words as
  // JSX text, as a `{"literal"}` child, in a text attribute or in a toast. Symbols and units (HIVE,
  // HBD, HP) are not words of ours.
  {
    files: ["src/app/**/*.tsx", "src/components/**/*.tsx"],
    ignores: ["**/*.test.tsx"],
    rules: {
      "react/jsx-no-literals": ["error", { noStrings: false, ignoreProps: true, allowedStrings: UI_SYMBOLS }],
    },
  },
  boundary("ui-text", ["**/*.test.ts", "**/*.test.tsx", "src/test/**"], [
    { selector: `JSXAttribute[name.name=/^(${UI_TEXT_ATTRIBUTES})$/] > Literal[value=/${UI_WORD}/]`, message: UI_TEXT_MESSAGE },
    { selector: `JSXAttribute[name.name=/^(${UI_TEXT_ATTRIBUTES})$/] > JSXExpressionContainer > Literal[value=/${UI_WORD}/]`, message: UI_TEXT_MESSAGE },
    { selector: `JSXElement > JSXExpressionContainer > Literal[value=/${UI_WORD}/]`, message: UI_TEXT_MESSAGE },
    { selector: `JSXElement > JSXExpressionContainer > TemplateLiteral > TemplateElement[value.raw=/${UI_WORD}/]`, message: UI_TEXT_MESSAGE },
    { selector: `CallExpression[callee.object.name="toast"] > Literal.arguments[value=/${UI_WORD}/]`, message: UI_TEXT_MESSAGE },
  ]),
]);
