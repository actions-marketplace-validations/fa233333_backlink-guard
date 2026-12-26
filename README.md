# BacklinkGuard

Your docs build passed. Which links did you just break?

BacklinkGuard checks one list of external references against two static documentation builds. It reports references that were valid in the baseline and broken in the candidate. It only covers sources you provide. It does not know about private bookmarks or the rest of the web.

The demo numbers come from the offline fixture in `examples/demo`. They are example data.

## Run

```bash
npm ci
npm run build
npm test
npm run demo
node dist/cli.js check --config examples/demo/config.json --base examples/demo/base --head examples/demo/head --out report --fail-on new
```

Relative paths in the config file are resolved from the config file directory. Command-line paths are resolved from the current working directory.

## What it checks

- Markdown links, reference links, autolinks, and bare URLs, excluding code.
- JSONL records for issues, pull requests, comments, and tutorials.
- HTML `id` and legacy `a[name]` anchors.
- Optional `redirects.json` rules, followed for at most 8 hops. These rules are not verified on the live site.

## Compared with other checkers

[lychee](https://github.com/lycheeverse/lychee) checks links in files and sites, including optional fragments. [xrefcheck](https://github.com/serokell/xrefcheck) checks local and external references in a repository. BacklinkGuard overlaps with both on broken links and anchors. Its narrower job is to compare the same external reference list against two builds and report only references that changed from valid to broken.

## Limits

- No live crawl and no automatic edits to other repositories.
- Cross-site redirects stay unverified.
- A publish license has not been chosen.

See `docs/architecture.md`, `docs/format.md`, and `docs/limits.md`.
