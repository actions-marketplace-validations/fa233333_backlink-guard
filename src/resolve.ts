import fs from "node:fs";
import path from "node:path";
import type { Resolution } from "./types.js";
import { GuardError } from "./types.js";
import { isInsideSite, normalizeSitePath, safeDecode } from "./paths.js";
import { lookupPage, type SiteIndex } from "./html-index.js";

export interface RedirectMap {
  rules: Map<string, string>;
  file: string | null;
}

export function loadRedirects(buildRoot: string, configuredName: string | null): RedirectMap {
  const file = path.join(buildRoot, configuredName ?? "redirects.json");
  if (!fs.existsSync(file)) return { rules: new Map(), file: null };
  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (error) {
    throw new GuardError(`Cannot read redirects ${file}: ${(error as Error).message}`);
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new GuardError("redirects.json must be an object");
  }
  const rules = new Map<string, string>();
  for (const [from, to] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof to !== "string") throw new GuardError(`Redirect target for ${from} must be a string`);
    rules.set(normalizeRedirectKey(from), to);
  }
  return { rules, file };
}

function normalizeRedirectKey(value: string): string {
  const trimmed = value.replace(/^\/+/, "");
  return `/${trimmed}`;
}

function splitTarget(target: string): { path: string; fragment: string } {
  const hash = target.indexOf("#");
  if (hash === -1) return { path: target, fragment: "" };
  return { path: target.slice(0, hash), fragment: target.slice(hash + 1) };
}

export function resolveReference(
  target: string,
  siteUrl: URL,
  index: SiteIndex,
  redirects: RedirectMap,
): Resolution {
  let url: URL;
  try {
    url = new URL(target);
  } catch {
    return { state: "unknown", reason: "Reference is not an absolute URL", hops: [], finalUrl: null, redirected: false };
  }
  try {
    if (!isInsideSite(siteUrl, url)) {
      return { state: "unknown", reason: "Reference is outside the configured site", hops: [], finalUrl: null, redirected: false };
    }
  } catch (error) {
    return { state: "unknown", reason: (error as Error).message, hops: [target], finalUrl: null, redirected: false };
  }
  let sitePath: string | null;
  let fragment: string;
  try {
    sitePath = normalizeSitePath(siteUrl.pathname, url.pathname);
    fragment = url.hash ? safeDecode(url.hash.slice(1)) : "";
  } catch (error) {
    return { state: "unknown", reason: (error as Error).message, hops: [target], finalUrl: null, redirected: false };
  }
  if (sitePath === null) {
    return { state: "unknown", reason: "Path is outside the site root", hops: [target], finalUrl: null, redirected: false };
  }

  const hops = [sitePath + (fragment ? `#${fragment}` : "")];
  const seen = new Set<string>([sitePath]);
  let redirected = false;
  for (let hop = 0; hop < 8; hop += 1) {
    const rule = redirects.rules.get(sitePath) ?? redirects.rules.get(sitePath.endsWith("/") ? sitePath : `${sitePath}/`);
    if (!rule) break;
    redirected = true;
    if (/^https?:\/\//i.test(rule)) {
      let nextUrl: URL;
      try {
        nextUrl = new URL(rule);
      } catch {
        return { state: "unknown", reason: "Redirect target is not a valid URL", hops, finalUrl: null, redirected };
      }
      if (!isInsideSite(siteUrl, nextUrl)) {
        hops.push(rule);
        return { state: "unknown", reason: "Cross-site redirect is not verified", hops, finalUrl: rule, redirected };
      }
      const nextPath = normalizeSitePath(siteUrl.pathname, nextUrl.pathname);
      if (!nextPath) {
        return { state: "unknown", reason: "Redirect leaves the site root", hops, finalUrl: rule, redirected };
      }
      sitePath = nextPath;
      if (nextUrl.hash) fragment = safeDecode(nextUrl.hash.slice(1));
    } else {
      const parts = splitTarget(rule.startsWith("/") ? rule : `/${rule}`);
      sitePath = parts.path;
      if (parts.fragment) fragment = safeDecode(parts.fragment);
    }
    hops.push(sitePath + (fragment ? `#${fragment}` : ""));
    if (seen.has(sitePath)) {
      return { state: "unknown", reason: "Redirect loop", hops, finalUrl: null, redirected };
    }
    seen.add(sitePath);
    if (hop === 7) {
      return { state: "unknown", reason: "Redirect chain exceeds 8 hops", hops, finalUrl: null, redirected };
    }
  }

  const found = lookupPage(index, sitePath);
  if (found.conflict) {
    return { state: "unknown", reason: "Multiple pages match this path", hops, finalUrl: null, redirected };
  }
  if (!found.page) {
    return { state: "missing-page", reason: "No HTML page matches this path", hops, finalUrl: null, redirected };
  }
  if (fragment && !found.page.anchors.has(fragment)) {
    return {
      state: "missing-anchor",
      reason: `Anchor #${fragment} is missing`,
      hops,
      finalUrl: sitePath,
      redirected,
    };
  }
  return { state: "valid", reason: redirected ? "Resolved after redirect" : "Page and anchor exist", hops, finalUrl: sitePath, redirected };
}
