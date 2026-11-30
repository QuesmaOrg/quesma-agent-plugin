---
description: Sign this Claude Code out of Quesma, forgetting the stored connector token
---

Call the `logout` tool of the `quesma` MCP server. Then answer in one line: signed out of the
dashboard it names (or already signed out). When `revoked_on_dashboard` is true, the token is ended
there too. When it is false, say the token was forgotten on this machine only and stays valid on
the dashboard until `still_valid_until`. When `signed_out` is false, say so: another sign-in stored
a new token meanwhile, this machine is still signed in, and running `/quesma:logout` again ends
that one too. `/quesma:login` signs in again.

If the tool reports an error, say it in one line and give the fallback:
`! node "${CLAUDE_PLUGIN_ROOT}/bin/quesma-login.mjs" --logout`
