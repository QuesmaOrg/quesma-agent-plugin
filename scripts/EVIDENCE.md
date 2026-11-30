# Evidence, reports and changes

The steps `instruction-audit`, `doc-audit` and `automation-audit` share. Write intermediate files to `$TMPDIR`, never
into the user's repository. Where `$TMPDIR` is unset, as on Windows, use `$TEMP` wherever this or a skill says `$TMPDIR`. The scripts named here sit beside this file.

## This machine

```sh
node <plugin>/scripts/sessions.mjs --days 30 --out $TMPDIR/sessions.jsonl
```

One JSON line per event; the kinds are listed at the top of `sessions.mjs`. Search the digest with
`grep`/`jq`: find the sessions where the trigger fires, then look for the check. `correction`
events are the strongest signal: a user pushing back right after an action names a rule that was
skipped, a rule that is missing, or a doc that sent the agent the wrong way.

## The whole team (needs `/quesma:login`)

Call `status`, then `briefing` once. Then one `lake_query` per check, written as a COUNT: sessions
where the trigger fired, and of those, how many show the check. The lake judge refuses any
statement that returns transcript text; only counts, flags, timestamps and session ids come back.
Never try to read the text back. Prefer a few broad queries over one per session.

If the lake refuses every statement (signed out, or its judge is down), say so in the scope and use
what the metrics hold: `bash_commands` (the commands agents ran, by session and person) and
`tool_calls` answer most command and tool triggers as counts. They cannot show what a person typed,
so a check that needs a prompt ("the user approved it first") stays local-only.

## Report

Write the findings with the Write tool to `$TMPDIR/quesma/<kind>.json` (resolve `$TMPDIR` to an
absolute path first), in the shape at the top of `report.mjs`:

- `scope`: one line: the files, rules or docs, the sessions and their dates, and anything that
  could not be read.
- `detail`: counts, not adjectives: "skipped in 3 of 11 commits".
- `evidence`: session ids (first 8 characters), or the source `file:line` that proves it.
- `next`: the one thing to do next.

The plugin draws the report in color under the Write call and in `/quesma:pane`. Do not repeat it
in the chat. If the user says no report showed, give
`! node <plugin>/scripts/report.mjs <absolute path to the json>`.

In Codex nothing draws the report. Write the JSON all the same, then put the report in the answer
as Markdown: the tally and the next step, then each item that needs action under its status, with
Found, Why, Change, Trade-off and Evidence as short labelled lines; followed, not exercised and
rejected items as one line each with a count.

## Changes

Change nothing until the user says which items to apply. Then make exactly those edits, show the
diff, and do not commit unless asked.
