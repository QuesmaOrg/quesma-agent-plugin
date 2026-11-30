## What changes

<!-- One or two sentences. Give a concrete example of the behaviour before and after. -->

## Security

<!-- Does this change how the token is stored, where it is sent, what the plugin sends to the
dashboard, or what it runs on the user's machine? State the effect, or write "none". -->

## Checklist

- [ ] `claude plugin validate .`, `claude plugin test .` and `node --test tests/*.test.mjs` pass
- [ ] Fixtures and test data are invented
- [ ] No new dependency: the plugin uses only Node's standard library and Claude Code's API
- [ ] The README is updated where behaviour changed
