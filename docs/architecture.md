# Architecture

1. Load the config and resolve source paths from the config directory.
2. Extract site links from Markdown snapshots and JSONL bodies.
3. Build a route and anchor index for each site directory.
4. Resolve each reference against the baseline and the candidate, following `redirects.json` rules and HTML redirect stubs.
5. Classify each target and write JSON and Markdown reports.

The GitHub Action installs dependencies, builds the checker, and then calls the same entry point. Collection is a separate command and is not part of the offline demo.
