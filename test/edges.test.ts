import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { runCheck } from "../src/check.js";
import { collectGitHub } from "../src/collect.js";

describe("required edge cases", () => {
  it("counts a duplicated collection record once", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "blg-dup-"));
    fs.writeFileSync(path.join(dir, "threads.jsonl"), [
      '{"id":"a#1","url":"https://github.com/a/a/issues/1","kind":"issue","body":"https://docs.example.org/widget/install/"}',
      '{"id":"a#1","url":"https://github.com/a/a/issues/1","kind":"issue","body":"https://docs.example.org/widget/install/"}',
    ].join("\n"));
    fs.writeFileSync(path.join(dir, "config.json"), JSON.stringify({
      site: "https://docs.example.org/widget/",
      sources: [{ type: "jsonl", id: "discussions", file: "./threads.jsonl" }],
    }));
    for (const side of ["base", "head"]) {
      fs.mkdirSync(path.join(dir, side, "install"), { recursive: true });
      fs.writeFileSync(path.join(dir, side, "install", "index.html"), "<h1 id='install'>Install</h1>");
    }
    const report = runCheck({
      configPath: path.join(dir, "config.json"),
      baseDir: path.join(dir, "base"),
      headDir: path.join(dir, "head"),
      now: "2026-12-26T00:00:00.000Z",
    });
    expect(report.summary.references).toBe(1);
  });

  it("rejects an illegal encoded path as unknown", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "blg-bad-"));
    fs.mkdirSync(path.join(dir, "guide"));
    fs.writeFileSync(path.join(dir, "guide", "a.md"), "[bad](https://docs.example.org/widget/%E0%A4%A/)\n");
    fs.writeFileSync(path.join(dir, "config.json"), JSON.stringify({
      site: "https://docs.example.org/widget/",
      sources: [{ type: "markdown", id: "guide", root: "./guide" }],
    }));
    fs.mkdirSync(path.join(dir, "base"));
    fs.mkdirSync(path.join(dir, "head"));
    const report = runCheck({
      configPath: path.join(dir, "config.json"),
      baseDir: path.join(dir, "base"),
      headDir: path.join(dir, "head"),
      now: "2026-12-26T00:00:00.000Z",
    });
    expect(report.summary.unknown).toBe(1);
  });

  it("resumes collection from the saved page", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "blg-resume-"));
    const stateFile = path.join(dir, "state.json");
    fs.writeFileSync(stateFile, JSON.stringify({ page: 2, written: 1 }));
    const seen: string[] = [];
    const fetchImpl: typeof fetch = async (input) => {
      seen.push(String(input));
      if (String(input).includes("/comments")) {
        return new Response("[]", { status: 200 });
      }
      return new Response(JSON.stringify([
        { number: 2, html_url: "https://github.com/acme/widget/issues/2", body: "second" },
      ]), { status: 200 });
    };
    const outFile = path.join(dir, "out.jsonl");
    fs.writeFileSync(outFile, `${JSON.stringify({
      id: "acme/widget#1",
      url: "https://github.com/acme/widget/issues/1",
      kind: "issue",
      body: "first",
    })}\n`);
    const result = await collectGitHub({
      repo: "acme/widget",
      outFile,
      limit: 10,
      stateFile,
      fetchImpl,
    });
    expect(seen[0]).toContain("page=2");
    expect(result.written).toBe(2);
    expect(result.complete).toBe(true);
  });

  it("follows the next page of issue comments", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "blg-comments-"));
    const seen: string[] = [];
    const fetchImpl: typeof fetch = async (input) => {
      const url = String(input);
      seen.push(url);
      if (url.includes("/issues/7/comments") && url.includes("page=2")) {
        return new Response(JSON.stringify([
          { id: 2, html_url: "https://github.com/acme/widget/issues/7#issuecomment-2", body: "page two" },
        ]), { status: 200 });
      }
      if (url.includes("/issues/7/comments")) {
        const comments = Array.from({ length: 100 }, (_, index) => ({
          id: index + 10,
          html_url: `https://github.com/acme/widget/issues/7#issuecomment-${index + 10}`,
          body: "page one",
        }));
        return new Response(JSON.stringify(comments), {
          status: 200,
          headers: { link: '<https://api.github.com/repos/acme/widget/issues/7/comments?page=2>; rel="next"' },
        });
      }
      return new Response(JSON.stringify([
        { number: 7, html_url: "https://github.com/acme/widget/issues/7", body: "issue" },
      ]), { status: 200 });
    };
    const outFile = path.join(dir, "out.jsonl");
    const result = await collectGitHub({
      repo: "acme/widget",
      outFile,
      limit: 200,
      fetchImpl,
    });
    expect(seen.some((url) => url.includes("/comments") && url.includes("page=2"))).toBe(true);
    expect(result.written).toBe(102);
    expect(fs.readFileSync(outFile, "utf8")).toContain("comment-2");
  });

  it("follows a base-path redirect and a redirect stub to the moved page", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "blg-basepath-"));
    fs.writeFileSync(path.join(dir, "threads.jsonl"), JSON.stringify({
      id: "example/docs#1",
      url: "https://github.com/example/docs/pull/1",
      kind: "pull",
      body: "See https://docs.example.org/widget/guide.html and https://docs.example.org/widget/install.html",
    }));
    fs.writeFileSync(path.join(dir, "config.json"), JSON.stringify({
      site: "https://docs.example.org/widget/",
      sources: [{ type: "jsonl", id: "discussions", file: "./threads.jsonl" }],
    }));
    fs.mkdirSync(path.join(dir, "base"));
    fs.writeFileSync(path.join(dir, "base", "guide.html"), "<h1 id='guide'>Guide</h1>");
    fs.writeFileSync(path.join(dir, "base", "install.html"), "<h1 id='install'>Install</h1>");
    fs.mkdirSync(path.join(dir, "head", "docs"), { recursive: true });
    fs.writeFileSync(path.join(dir, "head", "docs", "guide.html"), "<h1 id='guide'>Guide</h1>");
    fs.writeFileSync(path.join(dir, "head", "docs", "install.html"), "<h1 id='install'>Install</h1>");
    fs.writeFileSync(path.join(dir, "head", "guide.html"), `<!doctype html><title>Redirecting…</title>
      <link rel="canonical" href="/widget/docs/guide.html">
      <meta http-equiv="refresh" content="0; url=/widget/docs/guide.html">`);
    fs.writeFileSync(path.join(dir, "head", "redirects.json"), JSON.stringify({
      "/install.html": "/widget/docs/install.html",
    }));
    const report = runCheck({
      configPath: path.join(dir, "config.json"),
      baseDir: path.join(dir, "base"),
      headDir: path.join(dir, "head"),
      now: "2026-12-27T00:00:00.000Z",
    });
    expect(report.summary.newFailures).toBe(0);
    expect(report.summary.compatible).toBe(2);
    expect(report.findings.every((finding) => finding.head.redirected)).toBe(true);
  });
});
