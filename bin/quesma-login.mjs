#!/usr/bin/env node
// Stores a connector token so the plugin's tools can use it. The fallback for the MCP sign-in
// tools, which /quesma:login uses: run it in your own terminal, not through the agent.
//
//   node bin/quesma-login.mjs            open the Ask page and wait for Connect Claude Code (as /quesma:login)
//   node bin/quesma-login.mjs --logout   end the stored token on its dashboard and forget it
//
// Nothing it prints contains the token.

import { signOut, startLogin } from "../server/login.mjs";

const args = process.argv.slice(2);

if (args.includes("--logout")) {
  const out = await signOut();
  const unended = out && !out.revoked ? ` The dashboard could not be told, so that token stays valid there until ${out.still_valid_until}.` : "";
  console.log(!out ? "No token was stored."
    : out.replaced ? `Not signed out: another sign-in stored a new token meanwhile, and it is kept. Run this again to end it too.${unended}`
    : out.revoked ? "Signed out: the token is ended on the dashboard and forgotten here."
    : `Forgot the stored token.${unended}`);
  process.exit(0);
}

try {
  const started = await startLogin();
  console.log(started.opened
    ? "A browser window opened: press Connect Claude Code there."
    : "No browser opened by itself.");
  console.log(`Not the browser you are signed in with? Open this link there:\n\n${started.url}\n`);
  const result = await started.finished;
  console.log(`Connected to ${result.origin}`);
  console.log(`Briefing: ${result.briefing}`);
  console.log(`Stored in ${result.stored_in}. Valid until ${result.expires_by}.`);
  if (result.replaced_token && !result.replaced_token.revoked) {
    console.log(`The token this sign-in replaced could not be ended on ${result.replaced_token.origin}: it stays valid there until ${result.replaced_token.still_valid_until}.`);
  }
} catch (e) {
  console.error(e instanceof Error ? e.message : String(e));
  process.exit(1);
}
