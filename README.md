# Quesma plugin for Claude Code

[Quesma](https://quesma.com) shows what an organization's coding agents did and what it cost. This
plugin brings that data into Claude Code and Codex. Ask it in plain words and get the answer as a
chart in the dashboard's colours, check `AGENTS.md`, `CLAUDE.md`, `DESIGN.md`, skills and docs
against what agents actually did, and find the repeated work worth turning into a script, a hook or
a shared skill. The connector token never enters a prompt or a transcript.

![A query answered as a table, with a meter on the cost column and agents in their provider colours](docs/images/table.png)

## Install

```sh
claude plugin marketplace add QuesmaOrg/quesma-agent-plugin
claude plugin install quesma@quesma
```

Restart Claude Code, then `/quesma:login` and `/quesma:status`. `claude plugin update quesma@quesma`
and a restart bring a newer version.

What it needs:

- Node.js 22.18 or newer on the `PATH`: the MCP server and the scripts are plain Node, and the
  scripts load the hooks module's `.ts` files directly;
- a member account on the dashboard with `data:view_all` (owner, admin or viewer). A member with
  only `data:view_own` cannot mint a connector token, so sign-in stops at the dashboard;
- macOS or Linux. The token is kept in the macOS keychain, or in a `0600` file under
  `~/.config/quesma` elsewhere. On Windows nothing is known to block sign-in, queries, charts,
  briefs and reports, with the token in that file under the user profile, but none of it has been
  run there yet, and the audits need a shell with `jq`;
- a Claude Code release with hooks modules for the coloured charts. Without them the commands and
  skills still work, and answers come as plain text.

There are no third-party packages. There is no `package.json` and no install step: the MCP server,
the sign-in and the scripts use only Node's standard library, and the hooks module only Claude
Code's API. [SECURITY.md](SECURITY.md) lists the system tools it runs.

### Codex

The same repository is a Codex plugin (`.codex-plugin/plugin.json`, tested with Codex 0.164):

```sh
codex plugin marketplace add QuesmaOrg/quesma-agent-plugin
codex plugin add quesma@quesma
```

In Codex the commands are skills: ask to sign in to Quesma (`quesma:login`), for the status
(`quesma:status`) or to sign out (`quesma:logout`). `quesma:ask` and the three audits are the same
skills as in Claude Code. Codex runs `status` and `briefing` without asking; `lake_query`,
`metrics_query`, `login_start`, `login_wait` and `logout` ask first, as a query sends your
organization's data to your model provider. The dashboard button is still named
**Connect Claude Code**. There is no pane: charts show under each query and again below the answer,
and briefs and audit reports are written into the answer as Markdown. On first use Codex asks to
trust the plugin's hooks: trust them, or no chart shows.

To work on the plugin itself, install it from a checkout instead, so `/reload-plugins` picks up
edits: `claude plugin marketplace add <path to your clone>`. In Codex,
`codex plugin marketplace add <path to your clone>`, and `codex plugin add
quesma@quesma` again after a change, as Codex runs a copy.

## Sign in

```
/quesma:login                     # QUESMA_ORIGIN in .mcp.json: app.quesma.com
/quesma:login eu.app.quesma.com   # one region's dashboard, without the sign-in host
```

The MCP `login_start` tool opens the dashboard's Ask page with a one-time `port` and `state`. The
plugin draws the link under the call, clickable and with a **copy link** button, for when the wrong
browser opened or none did (Codex and `bin/quesma-login.mjs` print it on a line of its own). On the
page, **Connect Claude Code** mints a token for the signed-in member and posts it to a listener on
`127.0.0.1`; `login_wait` checks it against `/connector/agent.md` and stores it in the macOS
keychain (a `0600` file elsewhere). Nothing is copied or pasted, and the plugin does not read the
clipboard. A dashboard from before **Connect Claude Code** cannot sign this plugin in.

Every query goes to the dashboard that issued the token. A token lives 30 days on macOS, where it
is kept in the keychain, and 12 hours elsewhere, where it is kept in a file (and 12 hours from a
dashboard that does not yet say how long). `/quesma:logout` ends it on the dashboard and forgets it
on this machine, and signing in again ends the token it replaces.

![The status block after /quesma:status](docs/images/status.png)

## Ask

`/quesma:ask <question>` picks the endpoint (`metrics_query` for numbers the dashboard knows,
`lake_query` to filter and count inside transcripts), runs the query with a title and a chart type,
and answers in two parts: a short **Summary** and the **SQL** it ran. The plugin draws the result,
and when the answer is complete the chart moves below it.

A question that asks for an analysis ("analyse my prompting style and write a summary", "why did
spend jump in October") is answered in prose: a conclusion, two to four patterns with their
numbers, and what was read. Its queries still draw under their calls, as the evidence. "My" is the
person signed in, by the machines enrolled under their name, where the dashboard's briefing says
who is asking.

![Each person's work-type focus as share bars, each row led by its largest part](docs/images/shares.png)

![Daily spend as a braille line chart](docs/images/line.png)

![Headline figures as tiles](docs/images/tiles.png)

Chart types: `stat` (tiles), `bar`, `stacked_bar` and `time_stacked_bar` (cells of exact width,
share charts led by their largest part), `line` (braille, 2×4 dots a cell), and `table` (figures
never cut, unit in the heading, a meter on the figure column, agents in provider colours).

## Audits

| skill | what it answers |
| --- | --- |
| `instruction-audit` | AGENTS.md, CLAUDE.md, DESIGN.md and skills: which rules agents followed, skipped or never met and why; stale, duplicated, conflicting and vague lines; proposed changes, applied after approval. Narrows to named files or rules, the files alone, or one change |
| `doc-audit` | READMEs and docs against the code and the sessions: stale, wrong, missing |
| `automation-audit` | what agents and people repeat across sessions, and which of it should become a script, a hook, a shared skill or one instruction line. Every candidate must recur, take the same steps, cost something and not exist yet; the rest are listed as rejected with the reason |

All three share one method for session evidence, the report and applying changes:
[`scripts/EVIDENCE.md`](scripts/EVIDENCE.md).

Evidence comes from this machine's sessions and, when signed in, from the team's sessions in the
lake as counts. Each skill writes its findings as JSON, and the plugin draws the report under the
Write call: the tally, the next step, and every item that needs action with Found, Why, Change,
Trade-off and Evidence. Followed, not exercised and rejected items fold into one line;
`/quesma:pane` lists them all.

![An instruction audit report](docs/images/audit.png)

### How automation-audit decides

`scripts/repeats.mjs` counts what repeats in the session digest: commands run in many sessions
(with how often they failed and ran again), steps in the same order, whole command lines written out
again, and requests the person typed again. The agent then groups the requests by intent, reads 2 or
3 sessions of each candidate, and lists what the repository already has: make targets, package
scripts, skills, hooks and instruction lines.

A candidate stays only if it passes all four tests:

1. **Recurs**: 3 or more sessions on 3 or more days, or 2 or more people.
2. **Same steps**: only named inputs change, such as a PR number or a branch.
3. **Costs something**: 3 or more tool calls, a failure or retry, a correction, or a request typed again.
4. **Not already there**: if something exists and agents do not use it, the item is `exists`.

Each survivor takes the cheapest form that removes the cost: one instruction line, then a script
(a make target or package script), then a hook, then a skill. The agent writes the case against
each one before it decides. A pattern seen with 2 or more people goes into the repository; one seen
only on this machine stays personal. Every dropped candidate is listed as `rejected` with the test
it failed. Team evidence is counts only: commands cut to their first two words, and no prompt text.

## Commands and tools

| | |
| --- | --- |
| `/quesma:login [<dashboard address>]` | sign in, see above |
| `/quesma:logout` | end the token on the dashboard and forget it on this machine |
| `/quesma:status` | organization, dashboard, token expiry, table counts |
| `/quesma:ask <question>` | answer a question with a chart |
| `/quesma:pane [n\|list\|latest]` | open the Quesma pane: the last answer or report, the `n`th newest, or the history list |
| MCP `quesma` | `status`, `login_start`, `login_wait`, `logout`, `briefing`, `lake_query`, `metrics_query` |

`QUESMA_ORIGIN` in `.mcp.json` (production) is the dashboard `login_start` uses when it is given none.
`QUESMA_AGENT=codex` in `codex/mcp.json` adds `agent=codex` to the sign-in page's link, so the dashboard
names and counts a Codex login as Codex.
`/mcp` and Reconnect restart the MCP server after a change to `server/`; `/reload-plugins` reloads
commands, skills and the hooks module.

## How the drawing works

The hooks module (`hooks/`, state contract in `types/`) draws with Claude Code's own `Box` and
`Text` elements, in the dashboard's dark tokens (`hooks/tokens.ts`). Chat text and `!` output cannot
carry colour; render hooks can:

- a query result replaces the raw result under its call (`ToolResult`), or sits under the folded
  line "Called plugin:quesma:quesma N times" (`ToolGroup`); ctrl+o shows the raw result;
- when the turn ends and the answer names the query under `### SQL · <title>`, the chart moves
  below the answer and the call keeps one line;
- an audit report draws under the skill's Write call; the status block under the `status` and
  `briefing` calls of `/quesma:status`, as a hook's own MCP call is refused in auto mode;
- an answer with findings or recommendations ends with a brief (`$TMPDIR/quesma/brief.json`):
  figures, actions in order with their fix type, caveats; in the pane, `1`-`9` open the charts
  it cites as evidence;
- the pane (`/quesma:pane`) shows the last answer or report, and keeps the session's last 40
  answers and 20 reports; with the pane focused (ctrl+x tab), `p` and `n` step back and forward,
  `l` returns to the newest, `h` lists them all with `1`-`9` to open one; a view held back stays
  put when a new answer arrives; unasked, Claude Code places a pane from 144 columns.

Codex has no hooks module; the plugin brings Codex hooks instead (`codex/hooks.json`,
`codex/chart-hook.mjs`). After each `lake_query` and `metrics_query` a `PostToolUse` hook draws the
chart under the call, and when the turn ends a `Stop` hook draws every chart of the turn again below
the answer, as Codex folds a finished turn's calls away. The drawing is the hooks module's
(`scripts/chart-term.mjs`, importing the colours, formatting and series from `hooks/tokens.ts`,
`hooks/format.ts` and `hooks/series.ts`). Codex asks once to trust the plugin's hooks ("Hooks need review"), and again
after an update changes them; without that trust no chart shows. In the Codex app, `quesma:ask`
also runs `scripts/chart.mjs <result> --html <file>` and puts the `visualize{"path": …}` line it
prints under the SQL, so the app shows the chart inline (`scripts/chart-html.mjs`, same choices,
text and grid in the app's light or dark theme).

The Codex manifest points at its own MCP config (`codex/mcp.json`: Codex does not expand
`${CLAUDE_PLUGIN_ROOT}`, so the server starts from the plugin directory with `cwd`), its own hooks
(Codex cannot read the hooks module's `hooks/hooks.json`), and the `codex/skills/` that stand in
for `commands/`.

The scripts the skills run are plain Node, with no dependencies:

```sh
node scripts/rules.mjs --discover <repo>     # every rule with its file:line
node scripts/refs.mjs --missing <files…>     # paths, links, make targets, scripts that are gone
node scripts/sessions.mjs --project <repo>   # this machine's sessions, as a compact digest
node scripts/repeats.mjs <sessions.jsonl>    # steps, sequences and requests that repeat across them
node scripts/report.mjs <findings.json>      # an audit report as plain terminal text
node scripts/chart.mjs <result.json>         # a saved query answer in the terminal: as the hooks
                                             # module draws it on a colour terminal, else plain text
node scripts/chart.mjs <result.json> --html <out.html>   # the same, as an HTML fragment for Codex
node scripts/chart.mjs <result.json> --open <out.html>   # the chart, and the same as a page in the browser
```

`lake_query` and `metrics_query` save every answer to `~/.cache/quesma/results/` (owner-only,
under `$XDG_CACHE_HOME` when set, removed after a day), so a script can draw it without the rows
passing through the model again.

## Development

```sh
claude plugin validate .     # manifest, hooks module, what the engine would refuse
claude plugin test .         # tests/: every chart type, the audit report, status, sign-in flows
node --test tests/*.test.mjs # the MCP server, sign-in and the scripts' charts, in plain Node
```

A release sets the same version in `.claude-plugin/plugin.json`, `.claude-plugin/marketplace.json`
and `.codex-plugin/plugin.json`; CI fails when they differ. The MCP server reads it from
`.claude-plugin/plugin.json`.

The images in `docs/images/` are the hooks module's own output for sample data: the test harness
returns the drawn tree, which is laid out on a monospace grid and saved as PNG.

## Security

- The MCP server reads the token on each call and sends it in the `Authorization` header. It is
  never a tool argument or result, so it never reaches the model or the transcript; the briefing's
  examples are masked.
- The dashboard mints only on the person's click, and posts the token to
  `127.0.0.1` with the one-time state. A local process can open the page, but cannot press the
  button.
- The token goes only to an `https://` dashboard, or to plain `http://` on this machine
  (`localhost`, `127.0.0.1`) for a local one. Sign-in refuses any other address.
- The lake's judge still applies: transcript text is filtered and counted, never returned.
- A token dies after 30 days on macOS and 12 hours elsewhere, on `/quesma:logout`, when a new
  sign-in replaces it, and when its issuer loses access. The dashboard checks the issuer on every
  query.
- Questions and query results go from your agent to your own model provider, the same as anything
  else in the session. The token does not.
- To report a vulnerability, see [SECURITY.md](SECURITY.md).

## Next steps

- **Hooks that feed the analytics.** The same hooks that draw charts see every tool call, skill,
  subagent and turn end as it happens. They can send Quesma counts and timings (which skills ran,
  how long a turn took, which MCP servers answered, where a session was interrupted) in real time,
  next to the transcripts the shipper uploads. What a person typed stays out, as in the lake.
- **Enforced by the organization.** Claude Code's managed settings, which an MDM profile installs,
  can preinstall and enable the plugin for every developer in an organization and fix the
  dashboard it signs in to, so the connector and the audits are there without a manual install.
- **Optimisations in the session.** With the organization's data at hand, hooks can act while the
  work happens: suggest a smaller model where sizing marks a session as oversized, warn before a
  subagent fan-out repeats a known costly pattern, point to a skill or rule that already answers a
  recurring correction.
- **Access by scope.** Today a token reads the whole organization (`data:view_all`), in the
  aggregated or the raw tier. A token can instead carry the member's scopes: their own sessions,
  their teams, aggregates only. The dashboard already narrows a `data:view_own` member's reads; the
  connector routes would narrow each token's reads the same way, and the lake's judge would check
  the scope. This changes how the connector reads data, not what the plugin does.
- **Sign-in without a local browser.** On a remote host there is no way to sign this plugin in:
  `127.0.0.1` in the laptop's browser is not the machine that waits, and the pasted prompt that
  covered it is gone. The dashboard's MCP server is the other route to the same data, with no
  plugin: its address is on the Ask page (`claude mcp add --transport http quesma <address>`, then
  `/mcp`). That route has not been tried from a remote host. A device-code flow would bring the
  plugin there too.

## License

[Apache License 2.0](LICENSE). See [NOTICE](NOTICE) and [CONTRIBUTING.md](CONTRIBUTING.md).
"Quesma" and the Quesma logo are trademarks of Quesma Inc. and are not licensed under it (section 6).
