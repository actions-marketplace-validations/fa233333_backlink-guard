import fs from "node:fs";
import path from "node:path";
import { parse, type DefaultTreeAdapterMap } from "parse5";
import { GuardError } from "./types.js";
import { assertInside } from "./paths.js";

type Node = DefaultTreeAdapterMap["node"];
type Element = DefaultTreeAdapterMap["element"];

export interface PageRecord {
  file: string;
  anchors: Set<string>;
  title: string;
}

export interface SiteIndex {
  root: string;
  pages: Map<string, PageRecord[]>;
}

function isElement(node: Node): node is Element {
  return "tagName" in node;
}

function collect(node: Node, anchors: Set<string>, title: { value: string }): void {
  if (isElement(node)) {
    const id = node.attrs.find((attr) => attr.name === "id")?.value;
    if (id) anchors.add(id);
    if (node.tagName === "a") {
      const name = node.attrs.find((attr) => attr.name === "name")?.value;
      if (name) anchors.add(name);
    }
    if (node.tagName === "title" && !title.value) {
      title.value = node.childNodes
        .map((child) => ("value" in child ? child.value : ""))
        .join("")
        .trim();
    }
  }
  if ("childNodes" in node) {
    for (const child of node.childNodes) collect(child, anchors, title);
  }
}

function addPage(index: SiteIndex, route: string, record: PageRecord): void {
  const list = index.pages.get(route) ?? [];
  list.push(record);
  index.pages.set(route, list);
}

export function buildIndex(root: string): SiteIndex {
  if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) {
    throw new GuardError(`Build directory is missing: ${root}`);
  }
  const index: SiteIndex = { root: fs.realpathSync(root), pages: new Map() };
  const visit = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isSymbolicLink()) {
        assertInside(index.root, full, "Build file");
      }
      if (entry.isDirectory()) {
        visit(full);
        continue;
      }
      if (!entry.isFile() || !entry.name.endsWith(".html")) continue;
      const real = assertInside(index.root, full, "Build file");
      const html = fs.readFileSync(real, "utf8");
      const document = parse(html);
      const anchors = new Set<string>();
      const title = { value: "" };
      collect(document, anchors, title);
      const relative = path.relative(index.root, real).split(path.sep).join("/");
      const record = { file: relative, anchors, title: title.value };
      if (relative === "index.html") addPage(index, "/", record);
      if (relative.endsWith("/index.html")) {
        addPage(index, `/${relative.slice(0, -"index.html".length)}`, record);
      }
      addPage(index, `/${relative}`, record);
      if (relative.endsWith(".html") && relative !== "index.html") {
        addPage(index, `/${relative.slice(0, -".html".length)}`, record);
      }
    }
  };
  visit(index.root);
  return index;
}

export function lookupPage(index: SiteIndex, sitePath: string): { page: PageRecord | null; conflict: boolean } {
  const candidates = new Set<string>();
  const clean = sitePath === "" ? "/" : sitePath;
  candidates.add(clean);
  if (!clean.endsWith("/")) candidates.add(`${clean}/`);
  if (clean.endsWith("/") && clean !== "/") candidates.add(clean.slice(0, -1));
  const matches: PageRecord[] = [];
  for (const route of candidates) {
    for (const page of index.pages.get(route) ?? []) {
      if (!matches.includes(page)) matches.push(page);
    }
  }
  if (matches.length > 1) return { page: null, conflict: true };
  return { page: matches[0] ?? null, conflict: false };
}
