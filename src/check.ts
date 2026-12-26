import { loadConfig } from "./config.js";
import { readMarkdownTree } from "./markdown.js";
import { readJsonl } from "./jsonl.js";
import { buildIndex, lookupPage } from "./html-index.js";
import { loadRedirects, resolveReference } from "./resolve.js";
import { isInsideSite } from "./paths.js";
import type { Finding, Reference, Report, Resolution, Verdict } from "./types.js";
import { GuardError } from "./types.js";

function verdictFor(base: Resolution, head: Resolution): Verdict {
  if (base.state === "unknown" || head.state === "unknown") return "unknown";
  const baseOk = base.state === "valid";
  const headOk = head.state === "valid";
  if (baseOk && !headOk) return "new-failure";
  if (!baseOk && !headOk) return "historical";
  if (!baseOk && headOk) return "fixed";
  return "compatible";
}

function suggestionFor(target: string, headIndex: ReturnType<typeof buildIndex>, site: URL): string | null {
  let pathName = "";
  try {
    pathName = new URL(target).pathname;
  } catch {
    return null;
  }
  const leaf = pathName.split("/").filter(Boolean).at(-1) ?? "";
  if (!leaf) return null;
  const matches: string[] = [];
  for (const [route, pages] of headIndex.pages) {
    if (route.includes(leaf) && pages.length === 1) matches.push(route);
  }
  const unique = [...new Set(matches)].sort();
  if (unique.length !== 1) return null;
  const route = unique[0];
  if (!route) return null;
  const found = lookupPage(headIndex, route);
  if (!found.page) return null;
  const suggested = new URL(route.replace(/^\//, ""), site).toString();
  return `Possible replacement ${suggested}, based on path similarity. This guess was not applied.`;
}

export function runCheck(options: {
  configPath: string;
  baseDir: string;
  headDir: string;
  now?: string;
}): Report {
  const config = loadConfig(options.configPath);
  const collected: Reference[] = [];
  const coverageSources: Report["coverage"]["sources"] = [];
  for (const source of config.sources) {
    const loaded = source.type === "markdown" ? readMarkdownTree(source.root, source.id) : readJsonl(source.file, source.id);
    collected.push(...loaded.references);
    coverageSources.push({
      id: source.id,
      type: source.type,
      location: source.type === "markdown" ? source.root : source.file,
      references: loaded.references.length,
      skipped: loaded.skipped,
    });
  }

  const onSite = collected.filter((reference) => {
    try {
      const url = new URL(reference.target);
      if (url.origin !== config.siteUrl.origin) return false;
      try {
        return isInsideSite(config.siteUrl, url);
      } catch {
        return url.pathname.includes(config.siteUrl.pathname.replace(/\/$/, ""));
      }
    } catch {
      return false;
    }
  });

  const deduped = new Map<string, Reference>();
  for (const reference of onSite) {
    const key = `${reference.sourceId}|${reference.file}|${reference.line}|${reference.column}|${reference.target}`;
    if (!deduped.has(key)) deduped.set(key, reference);
  }
  const references = [...deduped.values()];

  const baseIndex = buildIndex(options.baseDir);
  const headIndex = buildIndex(options.headDir);
  const baseRedirects = loadRedirects(options.baseDir, config.redirects);
  const headRedirects = loadRedirects(options.headDir, config.redirects);

  const grouped = new Map<string, Reference[]>();
  for (const reference of references) {
    const list = grouped.get(reference.target) ?? [];
    list.push(reference);
    grouped.set(reference.target, list);
  }

  const findings: Finding[] = [...grouped.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([target, refs]) => {
      const base = resolveReference(target, config.siteUrl, baseIndex, baseRedirects);
      const head = resolveReference(target, config.siteUrl, headIndex, headRedirects);
      const verdict = verdictFor(base, head);
      const suggestion = verdict === "new-failure" ? suggestionFor(target, headIndex, config.siteUrl) : null;
      return {
        target,
        verdict,
        base,
        head,
        suggestion,
        references: refs
          .map((reference) => ({
            sourceId: reference.sourceId,
            sourceUrl: reference.sourceUrl,
            file: reference.file,
            line: reference.line,
            column: reference.column,
          }))
          .sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line || a.column - b.column),
      };
    });

  const count = (verdict: Verdict) => findings.filter((finding) => finding.verdict === verdict).reduce((sum, finding) => sum + finding.references.length, 0);
  const newFailureTargets = findings.filter((finding) => finding.verdict === "new-failure").length;
  const sources = new Set(references.map((reference) => reference.sourceId));
  const warnings: string[] = [];
  if (baseRedirects.file || headRedirects.file) {
    warnings.push("Redirect rules were read from the build output and have not been verified on the live site.");
  }

  return {
    schemaVersion: 1,
    generatedAt: options.now ?? new Date().toISOString(),
    coverage: {
      sources: coverageSources,
      snapshot: "local",
      truncated: false,
      failures: [],
    },
    summary: {
      references: references.length,
      uniqueTargets: findings.length,
      sources: sources.size,
      newFailures: count("new-failure"),
      newFailureTargets,
      historical: count("historical"),
      fixed: count("fixed"),
      compatible: count("compatible"),
      unknown: count("unknown"),
      empty: references.length === 0,
      message: references.length === 0 ? "未收录引用" : null,
    },
    findings,
    warnings,
  };
}

export function exitCodeFor(report: Report, failOnNew: boolean): number {
  if (failOnNew && report.summary.newFailures > 0) return 1;
  return 0;
}

export function assertBuildDirs(baseDir: string, headDir: string): void {
  if (!baseDir || !headDir) throw new GuardError("Both --base and --head are required");
}
