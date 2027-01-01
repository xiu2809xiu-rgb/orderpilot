// The shared OrderPilot config, plus browser globals for the files that run in
// the browser. The root config is not read for files in this folder.
import { orderpilot } from "@orderpilot/eslint-config";
import { defineConfig, globalIgnores } from "eslint/config";

const browser = {
  window: "readonly",
  document: "readonly",
  localStorage: "readonly",
};

// The files the first screen loads before it paints: the entry chunk, under
// the 250 KB budget. They may not pull in a whole kit or area. The rule is in
// docs/architecture/patterns.md ("The entry chunk: what the shell may import").
const entryFiles = [
  "src/main.tsx",
  "src/i18n.ts",
  "src/zod-setup.ts",
  "src/app/{App,RootLayout,router,guards,Splash,Logo}.tsx",
  "src/app/pages/{CrashPage,ForbiddenPage}.tsx",
  "src/app/shell/{AppShell,Sidebar,Topbar,Breadcrumbs,Notifications,RoleSwitcher,RoleItem,ThemeSwitch,UserMenu}.tsx",
  "src/app/shell/{shortcuts,useFetchAhead,paletteWords}.ts",
  "src/app/signin/{askForSignIn,useAuthOptions}.ts",
  "src/stores/*.ts",
  "src/features/{registry,nav,define}.ts",
  "src/features/*/index.{ts,tsx}",
  "src/features/*/routes.tsx",
  "src/lib/api/{auth,client,instance,cookies}.ts",
  "src/lib/{query,theme,utils,deferred,pageWait}.ts",
  // Availability: the dot and the data hooks are in the shell (ADR 0070).
  "src/components/kit/availability-picker/{tones.ts,openingPress.ts,AvailabilityDot.tsx,AvailabilityTrigger.tsx,AvailabilityControl.tsx}",
  "src/lib/{useAvailability,useAvailabilityOf,useExpiryTimer}.ts",
];
const lazyPickerFiles = [
  "AvailabilityPicker",
  "PickerPill",
  "PickerOrb",
  "CaptionWords",
  "useChipSpring",
];
const lazyUi = [
  "alert-dialog",
  "command",
  "dialog",
  "dropdown-menu",
  "popover",
  "select",
  "sheet",
  "tooltip",
];
const lazyMenus = ["SelectMenu", "SearchMenu"];

/** For the files of the first load, and for Home's. */
const noBarrel = {
  name: "@/components/common",
  message:
    "The barrel brings every common component along, and this part of the app stays small. Import the file, such as @/components/common/skeletons.",
  allowTypeImports: true,
};

// The browser draws its own dropdown, in no theme of ours and with another
// list on every system (ADR 0118).
const noNativeDropdown = {
  selector: "JSXOpeningElement[name.name=/^(select|datalist)$/]",
  message:
    "The browser draws this dropdown itself. Use SelectMenu, or SearchMenu for a list too long to scan (components/common).",
};

export default defineConfig(
  // Written by orval (ADR 0019) and compared byte for byte by pnpm api:check.
  // This folder is the only path the checks skip.
  globalIgnores(["src/lib/api/generated/"]),
  orderpilot({ tsconfigRootDir: import.meta.dirname }),
  {
    name: "orderpilot-web/entry-chunk",
    files: entryFiles,
    ignores: ["**/*.test.{ts,tsx}"],
    rules: {
      "@typescript-eslint/no-restricted-imports": [
        "error",
        {
          paths: [
            noBarrel,
            ...[
              ...lazyUi.map((name) => `@/components/ui/${name}`),
              ...lazyMenus.map((name) => `@/components/common/${name}`),
            ].map((name) => ({
              name,
              message:
                "This overlay opens on a click, so keep it out of the entry chunk: use the facade in @/app/shell/overlays, or lazy-load the component that needs it.",
              allowTypeImports: true,
            })),
            {
              name: "motion/react",
              message:
                "The spring library is fetched on hover or focus of the trigger, or when the first pill opens (useChipSpring). A static import puts it in the entry chunk.",
              allowTypeImports: true,
            },
          ],
          patterns: [
            {
              group: ["@/lib/api/generated/**"],
              message:
                "The generated client brings a whole area's endpoints. Call apiClient from the entry, or lazy-load the component that needs the hook.",
              allowTypeImports: true,
            },
            {
              group: ["pdfjs-dist", "pdfjs-dist/**"],
              message:
                "pdf.js and its worker load only when a page of a document is drawn (the upload screen's pdf/pdfjsModule). A static import puts about 150 KB gzip in the entry chunk.",
              allowTypeImports: true,
            },
            {
              // The availability picker's lazy files, by the name an entry
              // file in the same folder would import them by, and by its path.
              group: lazyPickerFiles.flatMap((file) => [
                `./${file}`,
                `@/components/kit/availability-picker/${file}`,
              ]),
              message:
                "The pill, its choices, its caption and its spring load when the menu opens or on idle (pickerModule). A static import puts them in the entry chunk.",
              allowTypeImports: true,
            },
          ],
        },
      ],
    },
  },
  {
    // Home is the page that most people wait for first. The barrel would bring
    // the lists, the export and every other common component with it, 55 KB
    // that Home does without (ADR 0137).
    name: "orderpilot-web/home-no-barrel",
    files: ["src/features/directions/screens/home/**/*.{ts,tsx}"],
    ignores: ["**/*.test.{ts,tsx}"],
    rules: {
      "@typescript-eslint/no-restricted-imports": [
        "error",
        { paths: [noBarrel] },
      ],
    },
  },
  {
    // The upload screen is a route chunk. A value import of its own pdfjs.ts
    // (or of pdfjs-dist) from any other file there would load pdf.js with the
    // route, before a page is drawn: the entry-chunk rule and the budget script
    // look only at the first load. pdfjsModule.ts reaches it with import().
    name: "orderpilot-web/upload-pdfjs",
    files: ["src/features/directions/screens/upload/**/*.{ts,tsx}"],
    ignores: [
      "**/*.test.{ts,tsx}",
      "src/features/directions/screens/upload/pdf/pdfjs.ts",
    ],
    rules: {
      "@typescript-eslint/no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["pdfjs-dist", "pdfjs-dist/**", "**/pdfjs"],
              message:
                "pdf.js loads only when a page is drawn: reach it through pdfjsModule.load(), and use import type here.",
              allowTypeImports: true,
            },
          ],
        },
      ],
    },
  },
  {
    // A later block that sets the same rule for some of these files replaces
    // these options there, so it has to name them again, as Spark's below does.
    name: "orderpilot-web/our-own-menus",
    files: ["src/**/*.tsx"],
    ignores: ["**/*.test.tsx"],
    rules: { "no-restricted-syntax": ["error", noNativeDropdown] },
  },
  {
    // Spark draws a model's words. They go in as text nodes and nowhere else:
    // there is no HTML path in this folder (ADR 0091).
    name: "orderpilot-web/spark-no-html",
    files: ["src/features/directions/spark/**/*.{ts,tsx}"],
    ignores: ["**/*.test.{ts,tsx}"],
    rules: {
      "no-restricted-syntax": [
        "error",
        noNativeDropdown,
        {
          selector: "JSXAttribute[name.name='dangerouslySetInnerHTML']",
          message: "Spark never draws HTML: a model's words go in as text.",
        },
        {
          selector:
            "MemberExpression[property.name=/^(innerHTML|outerHTML|insertAdjacentHTML)$/]",
          message: "Spark never draws HTML: a model's words go in as text.",
        },
        {
          selector:
            "MemberExpression[computed=true][property.value=/^(innerHTML|outerHTML|insertAdjacentHTML)$/]",
          message: "Spark never draws HTML: a model's words go in as text.",
        },
      ],
    },
  },
  {
    name: "orderpilot-web/browser-scripts",
    files: ["public/**/*.js"],
    languageOptions: { sourceType: "script", globals: browser },
  },
  {
    // The init script runs in the page, not in Node.
    name: "orderpilot-web/screenshot-script",
    files: ["scripts/screenshots.mjs", "scripts/screenshots-components.mjs"],
    languageOptions: { globals: { document: "readonly" } },
  },
);
