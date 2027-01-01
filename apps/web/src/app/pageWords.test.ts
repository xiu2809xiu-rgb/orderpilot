import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { featureNamespaces } from "@/features/nav";

// A word file that a part of a page asks for once the page is on the screen
// takes the whole page away until it is there: React puts the route's
// placeholder in its place, for 300 ms at least. So a page asks at its start
// for every word file that its parts use. This follows the imports of each page
// and names the ones it forgot.

const src = path.join(import.meta.dirname, "..");

/** What the shell has asked for before it draws a page (AppShell). */
const FROM_THE_SHELL = new Set(["common", "components", ...featureNamespaces]);

/** The words of the pages still to be built, which only developers see. */
const FOR_DEVELOPERS = "planned";

/** Where the pages behind the sign-in are opened from, and what opens over each of them. */
const TABLES = [
  "app/router.tsx",
  "app/shell/useFetchAhead.ts",
  "features/orders/useDraftPage.ts",
  ...readdirSync(path.join(src, "features")).flatMap((feature) => [
    `features/${feature}/index.ts`,
    `features/${feature}/routes.tsx`,
  ]),
].filter((file) => existsSync(path.join(src, file)));

/** Stands before the shell, and has places of its own for what comes later. */
const SIGN_IN = "app/pages/LoginPage.tsx";

const HOME = "features/directions/screens/home/HomeScreen.tsx";
const BARREL = "components/common/index.ts";

interface Source {
  /** The files it is made of. */
  imports: string[];
  /** The files it fetches later. */
  opens: string[];
  /** The word files it asks for, by name or as the name of a list. */
  asks: string[];
  lists: Map<string, string[]>;
}

/** The file that an import means, seen from the folder of the app's source. */
function fileOf(from: string, name: string): string | null {
  const base = name.startsWith("@/")
    ? name.slice(2)
    : name.startsWith(".")
      ? path.posix.join(path.posix.dirname(from), name)
      : null;
  if (base === null) return null;
  const file = ["", ".tsx", ".ts", "/index.ts", "/index.tsx"]
    .map((end) => base + end)
    .find((candidate) => {
      const full = path.join(src, candidate);
      return existsSync(full) && statSync(full).isFile();
    });
  return file && /\.tsx?$/.test(file) ? file : null;
}

/** The texts of a list written out in the code. */
function textsOf(node: ts.Expression): string[] {
  if (ts.isAsExpression(node)) return textsOf(node.expression);
  if (ts.isStringLiteral(node) || ts.isIdentifier(node)) return [node.text];
  if (!ts.isArrayLiteralExpression(node)) return [];
  return node.elements.filter(ts.isStringLiteral).map(({ text }) => text);
}

const read = new Map<string, Source>();

function sourceOf(file: string): Source {
  const known = read.get(file);
  if (known) return known;
  const source: Source = { imports: [], opens: [], asks: [], lists: new Map() };
  read.set(file, source);
  const add = (list: string[], from: ts.Node | undefined) => {
    const found =
      from && ts.isStringLiteral(from) ? fileOf(file, from.text) : null;
    if (found) list.push(found);
  };
  const visit = (node: ts.Node) => {
    if (ts.isImportDeclaration(node)) {
      if (node.importClause?.phaseModifier !== ts.SyntaxKind.TypeKeyword) {
        add(source.imports, node.moduleSpecifier);
      }
    } else if (ts.isExportDeclaration(node)) {
      if (!node.isTypeOnly) add(source.imports, node.moduleSpecifier);
    } else if (ts.isVariableDeclaration(node) && node.initializer) {
      source.lists.set(node.name.getText(), textsOf(node.initializer));
    }
    if (ts.isCallExpression(node)) {
      const [first] = node.arguments;
      if (node.expression.kind === ts.SyntaxKind.ImportKeyword) {
        add(source.opens, first);
      } else if (node.expression.getText() === "useTranslation" && first) {
        source.asks.push(...textsOf(first));
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(
    ts.createSourceFile(
      file,
      readFileSync(path.join(src, file), "utf8"),
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TSX,
    ),
  );
  return source;
}

/** Every file that comes with a page, the page itself among them. */
function filesOf(page: string): Set<string> {
  const files = new Set([page]);
  for (const file of files) {
    for (const part of sourceOf(file).imports) files.add(part);
  }
  return files;
}

/** Every word file a page and its parts use, each with the files that ask for it. */
function wordsUsed(page: string): Map<string, string[]> {
  const files = filesOf(page);
  const lists = new Map(
    [...files].flatMap((file) => [...sourceOf(file).lists]),
  );
  const used = new Map<string, string[]>();
  for (const file of files) {
    for (const name of sourceOf(file).asks) {
      for (const words of lists.get(name) ?? [name]) {
        used.set(words, [...(used.get(words) ?? []), file]);
      }
    }
  }
  return used;
}

const PAGES = [
  ...new Set(TABLES.flatMap((table) => sourceOf(table).opens)),
].filter((page) => page !== SIGN_IN);

describe("the words of a page", () => {
  it("finds the pages, and the words that only a part of one uses", () => {
    expect(PAGES).toContain(
      "features/directions/screens/orders/OrdersScreen.tsx",
    );
    expect(PAGES).toContain("features/orders/DraftOrderPage.tsx");
    expect(PAGES).toContain("app/shell/CommandPalette.tsx");
    expect(PAGES.length).toBeGreaterThan(20);
    expect(wordsUsed(HOME).get("directions-parts")?.length).toBeGreaterThan(1);
  });

  it.each(PAGES)("%s asks at its start for all that its parts use", (page) => {
    const forgotten = [...wordsUsed(page)].filter(
      ([words, files]) =>
        words !== FOR_DEVELOPERS &&
        !FROM_THE_SHELL.has(words) &&
        !files.includes(page),
    );
    expect(forgotten).toEqual([]);
  });
});

describe("the files of Home", () => {
  /** The files of a page that take a common component from the barrel. */
  const throughTheBarrel = (page: string) =>
    [...filesOf(page)].filter((file) =>
      sourceOf(file).imports.includes(BARREL),
    );

  // One such file, wherever it stands, brings every common component to the
  // page that most people wait for first (ADR 0137).
  it("name each common component's own file, never the barrel", () => {
    expect(PAGES.some((page) => throughTheBarrel(page).length > 0)).toBe(true);
    expect(throughTheBarrel(HOME)).toEqual([]);
  });
});
