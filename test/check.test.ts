import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { runCheck, exitCodeFor } from "../src/check.js";
import { extractMarkdown } from "../src/markdown.js";
import { renderMarkdown } from "../src/report.js";
import { collectGitHub } from "../src/collect.js";
import { loadConfig } from "../src/config.js";

const demo = path.resolve("examples/demo");

function check(head: string) {
  return runCheck({
    configPath: path.join(demo, "config.json"),
    baseDir: path.join(demo, "base"),
    headDir: path.join(demo, head),
    now: "2026-12-26T00:00:00.000Z",
  });
}

describe("demo fixture", () => {
  it("finds the required before-and-after counts", () => {
    const report = check("head");
    expect(report.summary).toMatchObject({
      references: 7,
      uniqueTargets: 6,
      newFailures: 3,
      newFailureTargets: 2,
      historical: 1,
      fixed: 1,
      compatible: 1,
      unknown: 1,
    });
    expect(exitCodeFor(report, true)).toBe(1);
    expect(exitCodeFor(report, false)).toBe(0);
  });

  it("clears new failures after compatibility fixes", () => {
    const report = check("head-fixed");
    expect(report.summary.newFailures).toBe(0);
    expect(report.summary.unknown).toBe(1);
  });

  it("ignores links inside code blocks", () => {
    const refs = extractMarkdown("```md\nhttps://docs.example.org/widget/install/\n```\n", {
      sourceId: "x",
      sourceUrl: "x",
      file: "x.md",
      kind: "markdown",
    });
    expect(refs).toEqual([]);
  });
});

describe("boundaries and failures", () => {
  it("does not treat a similar path prefix as the same site", () => {
    const config = loadConfig(path.join(demo, "config.json"));
    const refs = extractMarkdown("[x](https://docs.example.org/widget-other/install/)", {
      sourceId: "x",
      sourceUrl: "x",
      file: "x.md",
      kind: "markdown",
    });
    expect(refs[0]?.target.includes("/widget-other/")).toBe(true);
    expect(config.siteUrl.pathname).toBe("/widget/");
    const report = check("head");
    expect(report.findings.some((finding) => finding.target.includes("widget-other"))).toBe(false);
  });

  it("reports an empty source list as 未收录引用", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "blg-"));
    fs.writeFileSync(path.join(dir, "empty.jsonl"), "");
    fs.writeFileSync(path.join(dir, "config.json"), JSON.stringify({
      site: "https://docs.example.org/widget/",
      sources: [{ type: "jsonl", id: "empty", file: "./empty.jsonl" }],
    }));
    fs.mkdirSync(path.join(dir, "base"));
    fs.mkdirSync(path.join(dir, "head"));
    const report = runCheck({
      configPath: path.join(dir, "config.json"),
      baseDir: path.join(dir, "base"),
      headDir: path.join(dir, "head"),
      now: "2026-12-26T00:00:00.000Z",
    });
    expect(report.summary.message).toBe("未收录引用");
    expect(exitCodeFor(report, true)).toBe(0);
  });

  it("escapes untrusted markdown in the report", () => {
    const report = check("head");
    const markdown = renderMarkdown(report);
    expect(markdown).not.toContain("<script>");
    expect(markdown).toContain("BacklinkGuard report");
  });

  it("keeps a Chinese anchor when the page still has that id", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "blg-zh-"));
    fs.mkdirSync(path.join(dir, "guide"));
    fs.writeFileSync(path.join(dir, "guide", "a.md"), "[安装](https://docs.example.org/widget/zh/#安装)\n");
    fs.writeFileSync(path.join(dir, "config.json"), JSON.stringify({
      site: "https://docs.example.org/widget/",
      sources: [{ type: "markdown", id: "guide", root: "./guide" }],
    }));
    for (const side of ["base", "head"]) {
      fs.mkdirSync(path.join(dir, side, "zh"), { recursive: true });
      fs.writeFileSync(path.join(dir, side, "zh", "index.html"), '<h1 id="安装">安装</h1>');
    }
    const report = runCheck({
      configPath: path.join(dir, "config.json"),
      baseDir: path.join(dir, "base"),
      headDir: path.join(dir, "head"),
      now: "2026-12-26T00:00:00.000Z",
    });
    expect(report.summary.compatible).toBe(1);
  });

  it("marks a redirect loop as unknown", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "blg-loop-"));
    fs.mkdirSync(path.join(dir, "guide"));
    fs.writeFileSync(path.join(dir, "guide", "a.md"), "[loop](https://docs.example.org/widget/loop/)\n");
    fs.writeFileSync(path.join(dir, "config.json"), JSON.stringify({
      site: "https://docs.example.org/widget/",
      sources: [{ type: "markdown", id: "guide", root: "./guide" }],
    }));
    for (const side of ["base", "head"]) {
      fs.mkdirSync(path.join(dir, side));
      fs.writeFileSync(path.join(dir, side, "redirects.json"), JSON.stringify({ "loop/": "loop/" }));
    }
    const report = runCheck({
      configPath: path.join(dir, "config.json"),
      baseDir: path.join(dir, "base"),
      headDir: path.join(dir, "head"),
      now: "2026-12-26T00:00:00.000Z",
    });
    expect(report.summary.unknown).toBe(1);
  });
});

describe("collector", () => {
  it("retries a rate limit and writes JSONL", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "blg-collect-"));
    let calls = 0;
    const fetchImpl: typeof fetch = async () => {
      calls += 1;
      if (calls === 1) {
        return new Response("slow down", { status: 429, headers: { "retry-after": "0" } });
      }
      if (calls === 2) {
        return new Response(JSON.stringify([
          { number: 7, html_url: "https://github.com/acme/widget/issues/7", body: "See https://docs.example.org/widget/install/" },
        ]), { status: 200, headers: { "content-type": "application/json" } });
      }
      return new Response(JSON.stringify([
        { id: 99, html_url: "https://github.com/acme/widget/issues/7#issuecomment-99", body: "Still broken" },
      ]), { status: 200, headers: { "content-type": "application/json" } });
    };
    const outFile = path.join(dir, "out.jsonl");
    const result = await collectGitHub({
      repo: "acme/widget",
      outFile,
      limit: 10,
      fetchImpl,
      sleep: async () => undefined,
    });
    expect(result.written).toBe(2);
    expect(fs.readFileSync(outFile, "utf8")).toContain("acme/widget#7/comment-99");
  });

  it("stops at the limit and records resume state", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "blg-limit-"));
    const fetchImpl: typeof fetch = async () => new Response(JSON.stringify([
      { number: 1, html_url: "https://github.com/acme/widget/issues/1", body: "a" },
      { number: 2, html_url: "https://github.com/acme/widget/issues/2", body: "b" },
    ]), { status: 200, headers: { link: '<https://api.github.com/repos/acme/widget/issues?page=2>; rel="next"' } });
    const stateFile = path.join(dir, "state.json");
    const result = await collectGitHub({
      repo: "acme/widget",
      outFile: path.join(dir, "out.jsonl"),
      limit: 1,
      stateFile,
      fetchImpl,
    });
    expect(result.complete).toBe(false);
    expect(JSON.parse(fs.readFileSync(stateFile, "utf8")).written).toBe(1);
  });
});
