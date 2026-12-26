import fs from "node:fs";
import path from "node:path";
import type { Finding, Report } from "./types.js";

function escapeMarkdown(value: string): string {
  return value.replace(/[\\`*_{}[\]()#+\-.!|<>]/g, "\\$&");
}

function publicFinding(finding: Finding): Finding {
  return {
    ...finding,
    target: stripQuery(finding.target),
    suggestion: finding.suggestion,
  };
}

function stripQuery(value: string): string {
  try {
    const url = new URL(value);
    url.search = "";
    return url.toString();
  } catch {
    return value;
  }
}

export function renderMarkdown(report: Report): string {
  const lines = [
    "# BacklinkGuard report",
    "",
    report.summary.empty ? "未收录引用" : `References: ${report.summary.references}`,
    "",
    `- Unique targets: ${report.summary.uniqueTargets}`,
    `- Sources: ${report.summary.sources}`,
    `- New failures: ${report.summary.newFailures}`,
    `- New failure targets: ${report.summary.newFailureTargets}`,
    `- Historical: ${report.summary.historical}`,
    `- Fixed: ${report.summary.fixed}`,
    `- Compatible: ${report.summary.compatible}`,
    `- Unknown: ${report.summary.unknown}`,
    "",
  ];
  for (const warning of report.warnings) lines.push(`> ${escapeMarkdown(warning)}`, "");
  for (const finding of report.findings) {
    lines.push(`## ${escapeMarkdown(stripQuery(finding.target))}`, "");
    lines.push(`- Verdict: ${finding.verdict}`);
    lines.push(`- Base: ${finding.base.state} (${escapeMarkdown(finding.base.reason)})`);
    lines.push(`- Head: ${finding.head.state} (${escapeMarkdown(finding.head.reason)})`);
    if (finding.head.hops.length > 1) lines.push(`- Head hops: ${finding.head.hops.map(escapeMarkdown).join(" -> ")}`);
    if (finding.suggestion) lines.push(`- Suggestion: ${escapeMarkdown(finding.suggestion)}`);
    for (const reference of finding.references) {
      lines.push(`- ${escapeMarkdown(reference.file)}:${reference.line}:${reference.column}`);
    }
    lines.push("");
  }
  return `${lines.join("\n")}\n`;
}

export function writeReport(report: Report, outDir: string): { jsonPath: string; markdownPath: string } {
  fs.mkdirSync(outDir, { recursive: true });
  const safe: Report = {
    ...report,
    findings: report.findings.map(publicFinding),
  };
  const jsonPath = path.join(outDir, "report.json");
  const markdownPath = path.join(outDir, "report.md");
  fs.writeFileSync(jsonPath, `${JSON.stringify(safe, null, 2)}\n`);
  fs.writeFileSync(markdownPath, renderMarkdown(safe));
  return { jsonPath, markdownPath };
}

export function renderSummary(report: Report): string {
  if (report.summary.empty) return "未收录引用";
  return [
    `BacklinkGuard: ${report.summary.newFailures} new failures across ${report.summary.newFailureTargets} targets.`,
    `References ${report.summary.references}, unique targets ${report.summary.uniqueTargets}, sources ${report.summary.sources}.`,
  ].join("\n");
}
