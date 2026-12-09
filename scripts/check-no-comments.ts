import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";

const roots = ["apps", "packages", "scripts"];
const extensions = new Set([".ts", ".tsx", ".mts", ".cts"]);
const ignored = new Set(["node_modules", "dist", "coverage", ".local", ".astro", ".vercel"]);

interface Finding {
  readonly line: number;
  readonly text: string;
}

function collect(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (ignored.has(entry.name)) continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...collect(path));
      continue;
    }
    if (entry.name.endsWith(".d.ts")) continue;
    if (extensions.has(entry.name.slice(entry.name.lastIndexOf(".")))) out.push(path);
  }
  return out;
}

function firstComment(path: string): Finding | null {
  const source = readFileSync(path, "utf8");
  const variant = path.endsWith(".tsx") ? ts.LanguageVariant.JSX : ts.LanguageVariant.Standard;
  const scanner = ts.createScanner(ts.ScriptTarget.Latest, false, variant, source);
  for (let token = scanner.scan(); token !== ts.SyntaxKind.EndOfFileToken; token = scanner.scan()) {
    if (token !== ts.SyntaxKind.SingleLineCommentTrivia && token !== ts.SyntaxKind.MultiLineCommentTrivia) {
      continue;
    }
    const position = scanner.getTokenStart();
    const line = source.slice(0, position).split("\n").length;
    return { line, text: scanner.getTokenText() };
  }
  return null;
}

const files = roots.flatMap((root) => {
  try {
    return collect(root);
  } catch {
    return [];
  }
});

const failures = files.flatMap((file) => {
  const comment = firstComment(file);
  return comment === null ? [] : [{ file, comment }];
});

if (failures.length > 0) {
  for (const failure of failures) {
    console.error(`${relative(process.cwd(), failure.file)}:${String(failure.comment.line)} ${failure.comment.text}`);
  }
  process.exit(1);
}

console.log(`no comments in ${String(files.length)} files`);
