# Replay: fides documentation move

This is a local replay of a public documentation move. It is not an external adoption record, and the fides maintainers did not review it.

Public change:

- Move: [olafkfreund/fides#361](https://github.com/olafkfreund/fides/pull/361), merge `ca7ae5b`
- Redirects: [olafkfreund/fides#364](https://github.com/olafkfreund/fides/pull/364), merge `af49f1e`
- Site: `https://olafkfreund.github.io/fides/`

The six old URLs come from the redirect pull request, not from a collected user report:

- `/guide.html`
- `/installation.html`
- `/architecture_proposal.html`
- `/servicenow-pitch.html`
- `/getting_started.html`
- `/mcp-server.html`

Local Jekyll builds needed `jekyll-optional-front-matter`, because the source Markdown has no front matter and GitHub Pages still published those pages.

## Result

| Comparison | Expected from the public change | Checker result |
|---|---|---|
| Before the move vs after the move, before redirects | The six old URLs disappear | 6 new failures, all missing pages |
| Before the move vs after the redirect fix | The old URLs reach the moved pages | 0 new failures after the base-path redirect fix |

The first checker build followed the generated `redirects.json` entries, but those targets included the `/fides/` site prefix. It then looked for `fides/docs/guide.html` inside the build and reported false new failures. The same replay also showed HTML redirect stubs at the old paths.

No public issue or README in that repository used these absolute Pages URLs, so this replay does not show outside users being hit. It does show the checker on a real static build.
