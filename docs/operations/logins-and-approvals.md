# Website logins and the one approval

**Status: decided 2026-12-22, first use not yet done (MyTax.DC.gov).** Parent: [Operations roadmap](./README.md). Machine keys are a separate matter and stay as [CONFIG.md](../../CONFIG.md) describes: `~/keys` (Alex's mounted Drive folder) is the source, and the `infra/` scripts move them without printing them.

Alex, 2026-12-22: *"I should be able to hit a single button when EVERYTHING is ready to submit and you should summarize the submission so I can, again, hit a single approve button or text a number or text my claude chat or something to approve."*

## The two kinds of secret

| Kind | Examples | Where it lives | Who handles the value |
| --- | --- | --- | --- |
| Machine key | API keys, tokens, SSH keys | `~/keys`, or straight into Paperclip's secrets (policy of 2026-12-21) | Scripts in `infra/`. No agent or session reads it aloud or types it |
| Website login | MyTax.DC.gov, DC's business portal, LegalZoom, a registrar | Google Password Manager, in Alex's Chrome (Mac and Android) | Chrome creates it, saves it and fills it. A Claude session never types, reads or copies a password, and does not open `~/keys` to sign in |

Why logins are not put in a folder the agents can read: the agents read letters, mail and web pages written by strangers. One folder holding every login would make one well-worded letter enough to lose all of them.

## How a sitting goes

1. A Claude session on Alex's Mac opens the site and fills every field that is not a secret.
2. At a new-account password field, Alex accepts Chrome's suggested strong password (one click); Chrome saves it. At a sign-in, Chrome fills the saved one.
3. Codes sent by mail or text are Alex's to enter.
4. The session takes every form to its last button and stops.
5. **One summary** goes to Alex in the chat: each thing to be submitted, to whom, what it commits Aweborn to, whether it can be undone, and any account that was created on the way.
6. Alex answers "approve" (from his phone is fine). The session presses the buttons and reports what was sent.

Accounts are created only when a task needs one, and each is named in the summary.

## Not checked

- That Chrome's password suggestion and fill work while a session is driving the tab. First test: the MyTax.DC.gov sign-up.
- Google Password Manager is tied to Alex's own Google account, so Aweborn's logins sit with him personally. Fine for one officer; a question for the board if a second person ever needs them.
