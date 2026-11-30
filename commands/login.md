---
description: Connect this Claude Code to your organization's Quesma data
argument-hint: "[<dashboard address>]"
---

Never ask the user to paste a token into the chat: the token must never enter this conversation.

1. Pick the dashboard from the argument "$ARGUMENTS":
   - empty: no dashboard. `login_start` then uses `QUESMA_ORIGIN` from the plugin's `.mcp.json`.
   - `production`, `prod` or `app`: `https://app.quesma.com`
   - a full `https://` address, or an `http://` one on this machine (`localhost`, `127.0.0.1`): that address
   - a host without a scheme that ends in `.quesma.com`, such as a region's (`eu.app.quesma.com`,
     `us.app.quesma.com`): `https://` and that host
   - anything else: say in one line that it is not a dashboard address, and stop.
2. Call the `login_start` tool of the `quesma` MCP server with `origin` set to that dashboard, or
   with no `origin` when step 1 picked none. It opens the dashboard in the browser and answers with
   `url` and `browser_opened`.
3. If a tool result says the quesma plugin drew the sign-in link, write nothing and go on. Else
   write exactly this, with the url filled in alone on its own line, and nothing else:

   A browser window opened: press **Connect Claude Code** there.
   Not the browser you are signed in with? Open this link there:

   <url>

   When `browser_opened` is false, the first line is: No browser opened by itself.

4. Call `login_wait`. It waits until the dashboard hands the token over, up to 3 minutes.

When it answers, say in one line which dashboard is connected and until which date the token is valid
(`expires_by`). When the result has `replaced_token` with `revoked` false, add one line: the token
this sign-in replaced could not be ended on its dashboard and stays valid there until
`still_valid_until`.
If it reports an error, say it in one line and give the fallback, which signs in from the user's
own terminal: `! node "${CLAUDE_PLUGIN_ROOT}/bin/quesma-login.mjs"`
