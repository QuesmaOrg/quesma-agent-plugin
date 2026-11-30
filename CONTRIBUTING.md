# Contributing

All participation is subject to the [code of conduct](CODE_OF_CONDUCT.md). To report a
vulnerability, see [SECURITY.md](SECURITY.md) instead of opening an issue.

## Setup

- Node.js 22.18 or newer and a current Claude Code. The plugin has no packages to install.
- Install the plugin from your clone, so `/reload-plugins` picks up edits:
  `claude plugin marketplace add <path to your clone>`. The README's Install section covers Codex.
- `/mcp` and Reconnect restart the MCP server after a change to `server/`.

## Before you open a pull request

```sh
claude plugin validate .
claude plugin test .
node --test tests/*.test.mjs
```

CI runs the same three commands, and also scans the tree for credential-shaped strings.

In the description, state what changed and why. A release sets the same version in
`.claude-plugin/plugin.json`, `.claude-plugin/marketplace.json` and `.codex-plugin/plugin.json`.

## Test data

Do not commit real session data, transcripts, query results, names, costs or tokens. Use small
invented fixtures: `acme` organizations, `example.com` addresses and placeholder names.

## License

Contributions are accepted under the Apache License 2.0, the license of the project. When you
submit a pull request, you confirm that you have the right to license your contribution under
those terms.
