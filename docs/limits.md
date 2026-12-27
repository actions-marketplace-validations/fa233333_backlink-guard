# Known limits

- Only absolute links to the configured site are checked.
- Anchors come from HTML `id` and `a[name]`. Heading text is not turned into guessed anchors.
- Redirect rules are treated as intended deployment rules and are not checked online.
- Cross-site redirects, loops, unreadable files, and conflicting routes are `unknown`.
- Suggestions are guesses and are never applied. A suggestion is offered only when one candidate page exists and any required anchor is present.
- The collector needs network access. Tests use simulated responses.
- No publish license has been selected.
