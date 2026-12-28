# Change sets for the tests

Each file has the shape of `aws cloudformation describe-change-set --output json`.

**They were written by hand from AWS's description of that call, not recorded from Aweborn's account** (the engineering agent has no way into AWS, 2026-12-28). The names in them are the real logical names from the templates; the physical names of the mail and staff functions are made up. When someone with access next runs a real change set, saving its JSON here would make these better: `aws cloudformation describe-change-set --stack-name <stack> --change-set-name <name> --output json`. A real one holds no secret values (a NoEcho parameter shows as `****`), but read it before committing it.

Run the tests: `node --test infra/test/*.test.mjs`

**The three `modify-in-place-runtime-*` files** are modelled on the real change sets of 2026-12-28 (the infra check that ran when pull request #30 merged, run 52371877355): a `Runtime` change lists the function and also every resource that holds the function's address, the API integrations in place and the mail receipt rules as "replacement: Conditional". The rows, names, types and replacement values are the ones that run reported. **The detail fields of the following rows (`Evaluation`, `ChangeSource`, `CausingEntity`, `RequiresRecreation`) were not in that report**; they are written from AWS's description of a change caused by another resource's attribute. If the real ones differ, the rule holds the stack and the report prints what they were. The `follower-*` files are the same rows with one condition broken, and must not apply.
