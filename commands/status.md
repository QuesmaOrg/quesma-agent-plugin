---
description: Show whether the Quesma connector is connected, and to which organization
---

Call the `status` tool of the `quesma` MCP server. If it is not connected or expired, tell the user
to run `/quesma:login` and stop.

Otherwise call `briefing`. If a tool result says the quesma plugin drew the status block, write only
the closing line below. Else answer with this block, filled from the two results. Count the tables
listed under each endpoint's part of the briefing; do not query anything.

```
◆ Quesma  connected
  org        <organization id from the briefing title>
  dashboard  <origin>
  token      valid until <expires_by as a date, with HH:MM UTC when under a day away> (<days or hours left> left)
  lake       <n> tables · DuckDB · live
  metrics    <n> tables · Postgres · as of the last pour
```

Then one line: `Ask about usage or spend, or run /quesma:instruction-audit or /quesma:doc-audit.`
