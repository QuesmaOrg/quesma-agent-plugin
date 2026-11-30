---
name: status
description: Show whether the Quesma connector is connected, and to which organization. Use when the user asks for the Quesma status or connection.
---

The Codex form of `/quesma:status` (`commands/status.md`).

Call the `status` tool of the `quesma` MCP server. If it is not connected or expired, tell the user
to sign in with the `login` skill and stop.

Otherwise call `briefing`, and answer with this block, filled from the two results. Count the
tables listed under each endpoint's part of the briefing; do not query anything.

```
◆ Quesma  connected
  org        <organization id from the briefing title>
  dashboard  <origin>
  token      valid until <expires_by as a date, with HH:MM UTC when under a day away> (<days or hours left> left)
  lake       <n> tables · DuckDB · live
  metrics    <n> tables · Postgres · as of the last pour
```

Then one line: `Ask about usage or spend, or run the instruction-audit or doc-audit skill.`
