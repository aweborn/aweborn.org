# Facts records: what the service writes down when a file is flagged or an account is reported

**Status (2026-12-29): written by the engineering agent for task AWE-130, in a pull request that waits for Alex. Nothing here is in force until he merges it, and the staff reader stays off until he switches it on (below). The counsel agent reviewed the field list on 2026-12-29 (task AWE-131, for AWE-53) and its eight changes are made; what it left for Alex is under "For Alex to decide". The counsel agent is not a licensed attorney, and no lawyer has reviewed this.**

Alex wants the chief of staff to prepare the NCMEC report so that he only decides and submits ([reporting runbook](../legal/reporting-runbook.md), Part A; skill `aweborn-report-prep`). She cannot read accounts, IP addresses, file hashes or the place where blocked files are kept, and must not. So the service itself writes the facts down, from its own tables, and she copies them into the sheet. Nobody opens the file.

The code is `server/sync-service/src/report-facts.ts`. This page is the one home for what a record holds; the code's `FactsRecord` matches it.

## When a record is written

| When | Who starts it | Runbook |
| --- | --- | --- |
| The output check stops a finished file on the under-18 hard line (the rater's category `minor`) and the generation service has it as blocked | The service, with no person | Steps 1, 3 and 5 |
| A report that reached privacy@ names an account | The chief of staff's tool, or Alex, by account reference: `staff-report-facts account <player id, account id or e-mail> --source gmail:<message id> --role reported` | Step 5 |

Each record gets a name like `F-20261229-1a2b3c4d`. A file has one record however often the check meets it. Records by account are capped at 10 a day in total.

**A record by account says whose account it is:** `reported` (the account the report is about) or `affected` (the account of the person it happened to). A report about a child can name the child's own account, and the sheet must never present that account as the person reported. The role has to be given; without it no record is made.

## What a record holds

As far as the service has it. What it does not have is written in the record's last section in words, so the sheet says "not held" instead of showing a blank.

| Runbook step 5 asks for | The record gives | From |
| --- | --- | --- |
| How Aweborn came to know, and when | What led to the record: "automatic check" with the check's name (for example `out:image:18`), or "report" with the message id. The time the file was flagged, or the record was made. **That time is not "when Aweborn knew":** under the runbook Aweborn knows when Alex decides (step 4), the 24 hours run from there, and that time is his to write | The output check; the caller |
| The account: ID, email, sign-in name | Account ID; saved player or guest; the e-mail when it is a real one, and whether verified; the name on the account if a way in gave one; each way in (Google with its id for this person, password, how many passkeys); each character's player ID and chosen name; when the account was made | Better Auth's tables, `character` |
| IP addresses with the time each was seen | One line per address: first and last time a session from it was seen | `session` (only sessions that still exist) |
| When and how the content was uploaded, sent, made or found | "made by Aweborn's AI maker at the player's request"; when it was asked for, made and stopped; the job's id | `creations`, the generation service's catalogue |
| The file's hash | SHA-256, with the file's name, kind and size | The catalogue |
| Where the file is preserved | The bucket keys under `archive/blocked/`, as text, and whether the move off every public path is confirmed | The catalogue |
| Whether it was made by AI or is a drawing | Made by AI: yes, and which maker | The catalogue |
| The world and place | The world's id, when the job was asked for in an 18+ world. Not its name (below) | `creations` |

## What a record never holds

- No picture, no sound, no file of any kind, and no link that opens one. The reader has no route to a file.
- No chat line, and not the words a file was made from.
- Not a world's name. A player wrote it, that player may not be the one the record is about, and in an 18+ world a name can describe content. The id finds the world; Alex reads the name on the admin page if the form wants it. Character names are in the record: they are the name the person goes by here.
- No description of content, and not the check's reason in words. That a record exists says which rule stopped the file; nothing more is written.
- No password hash, passkey, session token or browser name.
- The source of a report is a message id. Anything that looks like a sentence is refused.

The mail to Alex, the server's log and the list of records carry a record's name, time and state, and nothing about the account or the file. A new field is Alex's decision, with the counsel agent's reading.

## Who is told, who can read

- **Alex is mailed** once per record (runbook step 3): that a file was stopped or a record was made, when, and the record's name. To `REPORT_ALERT_TO`, which is `hello@aweborn.org` unless set. So every record made by account reference is seen by him.
- **Alex reads and closes** with the admin token: `GET /api/admin/report-facts`, `GET /api/admin/report-facts/<name>`, `POST /api/admin/report-facts/<name>/close` with `{"outcome": "not_reportable" | "filed" | "destroyed"}`.
- **The chief of staff reads** through `ops/tools/staff-report-facts` (`list`, `read`, `account`). It talks to a reader on port 1242 of the game server that only the Tailnet reaches, with a token only she holds. She cannot close or empty a record.
- **She reads an open record only.** Once Alex closes one, filed included, her reader gives its state and no record: preparing the report is over, and the law limits access to preserved material to what keeping it needs (18 U.S.C. § 2258A(h)(3)). The list of names, dates and states stays open to her.
- **Every read is written down** with the time and whether it was the admin route or the staff reader. Alex sees the list with a record.
- No other agent has the token. Engineering does not, and wrote this without ever reading a real record.

## How long

- **Open:** until Alex decides.
- **Not reportable:** closing it empties the record. The account, the addresses and the hash go; the name, the dates and the outcome stay.
- **Filed:** kept. The law's year of preservation runs from the day of the report (runbook step 6); the service counts it from the moment the record is marked filed, so mark it on the day of the report. Deleting the player does not reach the record (`erase-player.test.ts`: `report_facts` is "keep"). **A filed record can only be closed as destroyed**: marking it not reportable by mistake is refused, because that would empty what the law says to keep.
- **Destroyed:** at one year, or sooner if law enforcement asks, Alex closes it as destroyed and it is emptied (step 9). Nothing does this by itself: an automatic delete could destroy what law enforcement asked to keep. **When a filed record turns a year old the service mails Alex its name, once,** saying it is due. The date also belongs in his register.

### The report sheet is a second copy

The chief of staff writes the facts into a sheet under `reports/` in the private folder, which is in Google Drive and which every agent can read. After a report is filed that sheet is the report's contents outside the record. **Once Alex says a matter is filed or not reportable, the sheet is removed and only the record and his register remain.** She cannot delete on her own, so the `aweborn-report-prep` skill (pull request 49, not this one) needs a line saying who removes it: Alex, or she at his word. Until that line exists nothing removes a sheet.

The [Privacy page](../../public/privacy.html#report-facts) says all of this in the same pull request.

## Switching the staff reader on (Alex)

The pull request puts the port in `infra/k3s/sync-service-deployment.yaml`, and nothing listens on it until there is a token. Three steps, none of them in the repository:

1. Make a long random token straight into the game server's secrets as `REPORT_FACTS_TOKEN` (`infra/k3s/set-secret.sh`, as for the others) and into Paperclip's secrets for the chief of staff only. It can be reissued: a row for the server runbook.
2. In the Tailnet policy, let `tag:ops` reach `tag:server` on `tcp:1242`, beside the grant for 1240 ([HANDOFF.md](../../HANDOFF.md#insights-service)). Every agent's user on the operations server can then reach the port; the token is what keeps the others out.
3. From outside the Tailnet, `curl -m 5 http://sync.aweborn.org:1242/health` must time out. From the operations server, `ops/tools/staff-report-facts health` must say it is on.

Then two lines in the `aweborn-report-prep` skill (pull request 49): for its item 5, run `ops/tools/staff-report-facts read <name>` and copy what it prints, in place of the task to Engineering; and who removes the sheet once the matter is closed (above).

## What existed before, and what this adds

| Runbook step | Before | Added |
| --- | --- | --- |
| 1. Refuse and lock away | The output check rates a file `blocked`; it is never served again, and the generation service copies it to `archive/blocked/` and deletes the public copy (`quarantineBlocked`, since 2026-11-10; 18+ files since 2026-12-23) | Nothing. The record states where the file went and whether the move is confirmed |
| 1. Pause the account | **Does not exist.** Nothing pauses an account's uploads, creations or chat | Nothing. Not built here |
| 3. Tell the person who files | **Did not exist.** A blocked file was a line in the server's log | The mail above |
| 5. The facts | Spread over three tables and another service; nobody without database access could collect them | The record |

## Not covered

- **An 18+ picture refused on Aweborn's own box.** Since 2026-12-29 an 18+ picture is made and checked on the GPU box, and one its check refuses is dropped there and its job fails (`server/gpu-worker`, README: "the picture is dropped on the box"). No file reaches the Library, so the output check here never meets it: no record, no mail. Today this is the commonest way the under-18 line is met. That check refuses on any doubt and holds a wide margin (the youngest-looking figure must be judged 30 or older), so most of its refusals are not matters for a report. A record is written only for an 18+ file that the game's own rater stops: kinds rated by their words, and pictures from any other maker. What the law requires for a picture Aweborn's own model made and its own check stopped is question 39 for a licensed attorney.
- **Pictures made in worlds for everyone.** The check there has no under-18 category: it answers "sexual" for anything sexual, and a "sexual" stop writes no record. Only files made as 18+ go through the rater that names the hard line. Adding the category to the all-ages picture check is the next piece; it changes a safety prompt and needs a run against the real model first.
- **Requests in words** that the rater refuses on the under-18 line. The request is refused and logged for review as before (`safety_flag`); no record and no mail. Reporting one is optional under the law (18 U.S.C. § 2258A(a)(1)(A)(ii): "may"). The person reviewing refused requests can make a record by account reference with the flag's id as the source (`--source flag:<id>`). Privacy does not yet say a refused request can lead to a record, and has to before that route is used.
- **Whether a player was served the file before it was stopped.** Today the answer is always no: a record is written only for 18+ files, which are handed out after the check. When the all-ages check gains the under-18 category the sweep will meet files that were public; the record needs that field, and the mail's "Nobody has seen it" has to change, in that same piece.
- **Chat.** No automatic check reads chat for this. A chat matter arrives as a player's report or at privacy@, and gets a record by account reference. The record does not hold "the complete conversation" that step 5 asks for: that is chat text, which no record may hold. Alex takes it from the admin page.
- **The address of the request that made the file.** Only the addresses sessions were opened from are kept. Keeping an address with every creation would be new collection.
- **Encryption with its own key, one reader** (step 6). Records sit in the game's database and its backups, which are kept up to 90 days. The quarantine home with its own key is not built ([Phase 07](../../phases/07-genai-creation.md)). An emptied record leaves the backups within those 90 days.
- **The second person who files** is not named, so the mail goes to one address.

## For Alex to decide

From the counsel agent's review (AWE-131). Its advice is what the pull request does; either can be turned round.

1. **The world's name:** out of the record (its advice, and how it is built), or in.
2. **Refused requests in words, and 18+ pictures refused on our own box:** no record (its advice, and how it is built), a count mailed to Alex with no words and no record ("3 refusals on this line from one account today"), or a record.

For the attorney list, added by the counsel agent to question 39: is an AI agent reading the facts of a report, before or after it is filed, a "disclosure" under § 2258A(g)(4)? She runs on an outside company's servers, so what she reads passes through them. It is the reason her reading is kept short, early, and ended when a record is closed.

## After the merge (2027-01-01)

Alex had pull request 50 merged on 2027-01-01 (ed025c7).

- **The merge stopped the sync service from deploying, twice.** The pull request gave the reader host port 1241. The GPU operator's page, added to `main` on the day this was written, already had it, and a host port belongs to one pod: the sync service's new pod was never started, the rollout timed out and the deploy script put the last good version back (the runs that rolled out ed025c7 and 7960224). The game stayed up on the version from before the merge, and nothing merged in those minutes reached the sync service. A Claude session of Alex's moved the reader to 1242 (0c3d5e3) and that deploy succeeded. The engineering agent had looked for port numbers in the sync service's manifest and not in the others. A test now fails any pull request that asks for a host port twice (`server/sync-service/src/infra-host-ports.test.ts`).
- **Checked after that deploy, from outside:** the game's `/health` answers; `GET /api/admin/report-facts` with no token answers 401, so the new code is the one running; port 1242 gives no answer from the internet.
- **The generation service does not have its half yet.** Its deploy runs were cancelled in the queue ([HANDOFF.md](../../HANDOFF.md#ci-server-deploys)), so `GET /library/:sha/facts` and the job id in the sweep's list are not live. Until it is deployed, a record is still written and Alex is still mailed, but it has no size, maker or place of preservation, and a file stopped by the background sweep has no account (the sweep finds the maker through the job id). The missing file facts fill in at the next read once the service answers; the account does not. **One manual run of the deploy workflow with *services* `genai-service` closes this.** The engineering agent cannot start one.
- **Still off:** the staff reader, until its token and the Tailnet grant for 1242 exist (above).
- **Not checked:** a real record. None can be made without a file the check stops or the admin token.
