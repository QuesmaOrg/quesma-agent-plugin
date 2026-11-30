---
name: ask
description: Answer questions about the organization's coding agents (sessions, spend, tokens, models, people, what agents did) from Quesma data through the quesma MCP tools, as a chart for a figure or as prose for an analysis. Use when the user asks about agent usage, cost or behaviour across the team, or asks to analyse, review or summarize how they or the team work with agents.
---

# Ask the lake

1. Call `status`. If not connected or expired, sign in here and carry on with the question; do not
   make the user ask it again. Never ask for a token in the chat.
   - Call `login_start`. When the token expired, pass the `origin` from `status`, so the user stays
     on the same dashboard; when not connected, pass none.
   - If a tool result says the quesma plugin drew the sign-in link, write nothing. Else write one
     line, `Sign in to Quesma to answer this: press **Connect Claude Code** in the browser, or open`,
     and the `url` alone on the next line.
   - Call `login_wait`. If it reports an error, say it in one line, tell the user to run
     `/quesma:login` (in Codex: the `login` skill) and stop.
2. Call `briefing` once per session. It names the tables, their columns and the rules for both
   endpoints. Follow it over anything here.
3. Pick the endpoint: `metrics_query` for spend, tokens, sessions and people as charted (fast,
   Postgres dialect); `lake_query` when the question needs what was typed or what the agent did,
   one row per transcript line (DuckDB dialect).
4. On the lake, filter and count; never select the text back. A refusal names the reason: rewrite
   the statement to return a count or a flag, do not try to get around the judge.

   **Then pick the form of the answer.** A question that asks for a figure, a ranking, a trend or a
   list gets a chart answer: steps 5 to 8. A question that asks to analyse, review, explain,
   summarize, or describe a style or a habit, or that asks why, gets prose: steps 5 and 6 still
   hold for its queries, and *An analysis, in prose* below replaces steps 7 and 8.
5. Give every query a `title` (the question, as a person would ask it) and a `graph_type` from the
   shape of the rows: `stat`, `bar`, `stacked_bar`, `line`, `time_stacked_bar` or `table`. Order
   the columns the way the type expects: label or time first, then the series, then the value.
   `metrics_query` refuses a query without them; on `lake_query` they only drive the chart.
6. The plugin draws each result in color under its tool call and in the Quesma pane, from the
   `title` and `graph_type`. Do not draw or paste a chart in the answer, and do not repeat the rows
   as a markdown table: the terminal draws those boxed and wrapped. When the answer is a list with
   several attributes per row (a top 10 with person, model, cost), use `graph_type: "table"` and
   select only the columns the reader needs, label first, figures last. Make the one query that
   answers the question the last one you run, so its chart sits next to your answer.

   In Codex the Claude Code hooks module does not run. `<plugin>` is two levels up from this
   skill's base directory; `<path>` is the result's `Saved for charting:` line.

   - **Codex app**: a writable root under `.codex/visualizations/` is listed. Run
     `node <plugin>/scripts/chart.mjs <path> --html <that directory>/<title-slug>.html`. It prints
     one line, `visualize{"path":"…"}`: put it, unchanged, on its own line under the SQL block.
     Codex draws the chart there. Draw the query that answers the question, and a second one only
     when the answer needs it.
   - **Codex CLI**: no such root. The plugin's Codex hook draws every query's chart under its call,
     in colour, as in Claude Code. Do not draw or paste a chart, and do not write `visualize{…}`:
     the terminal shows it as text.
7. When the answer has more than one finding, or recommends what to do, write a brief after the
   last query, with the Write tool, to `$TMPDIR/quesma/brief.json` (resolve `$TMPDIR` to an
   absolute path first; where it is unset, as on Windows, use `$TEMP`). The plugin draws it under the Write call and in the pane, where its
   evidence opens each chart. Do not repeat it in the chat.

   ```json
   {
     "kind": "brief",
     "title": "<the question answered, as a heading>",
     "scope": "<one line: what was read, the dates, anything that could not be read>",
     "endpoint": "metrics | lake",
     "figures": [{ "value": "1,044", "label": "risky commands", "note": "since Aug 3" }],
     "findings": ["<one line each, with the numbers>"],
     "actions": [{
       "title": "<the change, as an instruction>", "why": "<the numbers behind it>",
       "fix": "hook | deny rule | ask rule | rotate | setting | instruction | script | skill",
       "effort": "<10 min, small, a day>", "evidence": ["<a query title, exactly as sent>"],
       "first": true
     }],
     "caveats": ["<what changes the reading>"]
   }
   ```

   2-4 figures. Actions strongest first; `first: true` only on what to do before the rest. Every
   `evidence` entry is the `title` of a query you ran in this answer. Leave out `findings` when the
   actions say it, and `actions` when nothing is recommended.

   In Codex nothing draws the brief. Skip the file and put it in the answer, between the summary
   and the SQL: a `### Brief` heading, the figures on one line (`**1,044** risky commands since
   Aug 3 · …`), then the actions as a numbered list, each with its fix, effort and why, then the
   caveats as one short list.
8. Answer in this layout, nothing before or after it. With a brief, the summary is one sentence:

   ```
   ### Summary
   <the answer with its numbers, then the scope you chose and any caveat that changes the reading,
   as the briefing's "How to answer" says: as many sentences as that takes. End with "Metrics, as of
   the last pour." or "Lake, live." for the endpoint you used.>

   ### SQL · <the title you gave the query>
   <the SQL of the query whose chart answers the question, in a sql code block>
   ```

   In Codex, the chart from step 6 goes after the SQL block.

   If the user says no chart showed in Claude Code, run
   `node <plugin>/scripts/chart.mjs <path> --width 96` with Bash (`<plugin>` is two levels up from
   this skill's base directory; the path is the result's `Saved for charting:` line) and put its
   output in a plain fenced code block.

## An analysis, in prose

For "analyse my prompting style and write a summary", "why did spend jump in October", "how does
the team use plan mode". The reader wants the reading of the data, not the data.

1. **Whose data.** "I", "me" and "my" are the person asking: the briefing's *Who is asking* section
   gives the `install_id` filter for their machines, and every query for them carries it. When the
   briefing has no such section (an older dashboard), ask which person they are in the data, and
   filter on that. When it says no machine is theirs, say so and stop. Anything else is the whole
   organization.
2. **Read, then count.** Start from the tables that already describe the work in words. Read a
   sample of them (newest first, a `LIMIT` of 50 to 100, the columns you need and not `*`), then
   count what the sample suggests. For prompting: `intent` (what each prompt asked for, and where
   it was ambiguous), `compare` (whether the result matched what was asked, and how it deviated),
   `user_turns` and `turns` (length, interrupts, tools, errors), `turn_signals` and `findings`. The
   briefing lists the columns and is right where this differs. These are notes derived from the
   sessions, not the prompts: prompt text stays in the lake and never comes back. Every claim
   needs a number: the sample shows the pattern, a count says how often.
3. **The user's own words, for their own prompting.** This machine's sessions hold what they typed
   in full: `node <plugin>/scripts/sessions.mjs --days 30 --out $TMPDIR/sessions.jsonl`
   (`scripts/EVIDENCE.md`, "This machine"; the `user` and `correction` kinds; `<plugin>` is two
   levels up from this skill's base directory). Use it to quote two or three short examples of a
   pattern. It is only this user on this machine: never present it as the team's.
4. Queries still take a `title` and a `graph_type` (`table`, unless the rows fit another), and the
   plugin still draws each under its call: they are the evidence. Write no brief, and no
   `### SQL · <title>` heading: that heading moves a chart below the answer, and an analysis has no
   single chart.
5. Answer in this layout, in plain sentences:

   ```
   ### <the question, as a heading>
   <Two or three sentences: the conclusion first.>

   #### <a pattern, named in a few words>
   <A short paragraph: what the data shows, with its numbers, and what it means for the person.
   A quoted example where step 3 gave one.>

   #### What to change
   <Up to three changes, one sentence each, each tied to a pattern above.>

   Based on <what was read: the tables, how many prompts or sessions, the dates, whose; and what
   could not be read>.
   ```

   Two to four patterns, strongest first. "What to change" only when it was asked for, or when a
   pattern plainly costs something. No table of rows, no pasted chart, no list of every query. Say
   what the data cannot show; do not fill the gap.
