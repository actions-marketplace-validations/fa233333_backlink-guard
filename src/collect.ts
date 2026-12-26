import fs from "node:fs";
import path from "node:path";
import { GuardError } from "./types.js";

export interface CollectOptions {
  repo: string;
  outFile: string;
  limit: number;
  stateFile?: string;
  token?: string;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
}

interface CollectState {
  page: number;
  written: number;
}

interface GitHubItem {
  number?: number;
  html_url?: string;
  body?: string | null;
  pull_request?: unknown;
  id?: number;
  issue_url?: string;
}

function headers(token?: string): Record<string, string> {
  const result: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": "backlink-guard",
  };
  if (token) result.Authorization = `Bearer ${token}`;
  return result;
}

async function request(url: string, options: CollectOptions): Promise<Response> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const response = await fetchImpl(url, { headers: headers(options.token) });
    if (response.status !== 429 && response.status !== 403) return response;
    const retry = Number(response.headers.get("retry-after") ?? "1");
    await sleep(Math.max(1, retry) * 1000);
  }
  throw new GuardError("GitHub rate limit retries exhausted");
}

export async function collectGitHub(options: CollectOptions): Promise<{ written: number; complete: boolean }> {
  if (!/^[^/\s]+\/[^/\s]+$/.test(options.repo)) throw new GuardError("Repository must look like owner/name");
  const state: CollectState = options.stateFile && fs.existsSync(options.stateFile)
    ? JSON.parse(fs.readFileSync(options.stateFile, "utf8")) as CollectState
    : { page: 1, written: 0 };
  fs.mkdirSync(path.dirname(options.outFile), { recursive: true });
  if (state.page === 1 && !fs.existsSync(options.outFile)) fs.writeFileSync(options.outFile, "");

  let complete = false;
  while (state.written < options.limit) {
    const url = `https://api.github.com/repos/${options.repo}/issues?state=all&per_page=100&page=${state.page}`;
    const response = await request(url, options);
    if (!response.ok) throw new GuardError(`GitHub request failed with ${response.status}`);
    const items = await response.json() as GitHubItem[];
    if (items.length === 0) {
      complete = true;
      break;
    }
    const lines: string[] = [];
    for (const item of items) {
      if (state.written >= options.limit) break;
      const kind = item.pull_request ? "pull" : "issue";
      lines.push(JSON.stringify({
        id: `${options.repo}#${item.number}`,
        url: item.html_url,
        kind,
        body: item.body ?? "",
      }));
      state.written += 1;
      if (state.written >= options.limit || !item.number) continue;
      let commentPage = 1;
      let moreComments = true;
      while (moreComments && state.written < options.limit) {
        const commentsUrl = `https://api.github.com/repos/${options.repo}/issues/${item.number}/comments?per_page=100&page=${commentPage}`;
        const commentsResponse = await request(commentsUrl, options);
        if (!commentsResponse.ok) throw new GuardError(`GitHub comment request failed with ${commentsResponse.status}`);
        const comments = await commentsResponse.json() as GitHubItem[];
        for (const comment of comments) {
          if (state.written >= options.limit) break;
          lines.push(JSON.stringify({
            id: `${options.repo}#${item.number}/comment-${comment.id}`,
            url: comment.html_url,
            kind: "comment",
            body: comment.body ?? "",
          }));
          state.written += 1;
        }
        const commentLink = commentsResponse.headers.get("link") ?? "";
        moreComments = comments.length === 100 && commentLink.includes('rel="next"');
        commentPage += 1;
      }
    }
    fs.appendFileSync(options.outFile, `${lines.join("\n")}\n`);
    state.page += 1;
    if (options.stateFile) fs.writeFileSync(options.stateFile, JSON.stringify(state));
    const link = response.headers.get("link") ?? "";
    if (!link.includes('rel="next"')) {
      complete = state.written < options.limit || items.length < 100;
      if (items.length < 100) complete = true;
      break;
    }
  }
  if (state.written >= options.limit) complete = false;
  return { written: state.written, complete };
}
