# Security

Please report a vulnerability privately, through GitHub's **Report a vulnerability** button on this
repository's Security tab. Do not open a public issue for it.

Include what you found, how to reproduce it, and the plugin version (`/quesma:status` or
`.claude-plugin/plugin.json`). We will confirm receipt and keep you updated until it is fixed.

The plugin is a client: every access rule (the token's scope, what the lake returns) is enforced by
the Quesma dashboard, not by this code. A finding that bypasses a server-side rule is in scope too;
report it the same way.

The plugin has no third-party packages: no `package.json`, no lockfile, no install step. The MCP
server, the sign-in and the scripts use only Node's standard library, and the hooks module only
Claude Code's API. Outside this repository, the plugin trusts the host runtime (Node, Claude Code)
and system tools it finds on the `PATH`: `security` for the macOS keychain, `git`, and the browser
openers (`open`, `xdg-open`, `rundll32`, and `cmd /c start` for charts on Windows).
