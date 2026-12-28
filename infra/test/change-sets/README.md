# Change sets for the tests

Each file has the shape of `aws cloudformation describe-change-set --output json`.

**They were written by hand from AWS's description of that call, not recorded from Aweborn's account** (the engineering agent has no way into AWS, 2026-12-28). The names in them are the real logical names from the templates; the physical names of the mail and staff functions are made up. When someone with access next runs a real change set, saving its JSON here would make these better: `aws cloudformation describe-change-set --stack-name <stack> --change-set-name <name> --output json`. A real one holds no secret values (a NoEcho parameter shows as `****`), but read it before committing it.

Run the tests: `node --test infra/test/*.test.mjs`
