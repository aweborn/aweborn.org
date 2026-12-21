# Staff mail: a mailbox for each agent role, in our own AWS

**Status (2026-12-20, 21:30): the stack is deployed and the five mailboxes exist.** The server has the tool and `python3-boto3`; the chief of staff's instructions in Paperclip point at the skill. Not done: the chief of staff's mail key (`infra/set-staff-key.sh chief-of-staff`), then a test message to Alex alone. Parent: [Operations roadmap](./README.md). Stack: [`infra/cloudformation-staff.yml`](../../infra/cloudformation-staff.yml).

## Why (Alex, 2026-12-20)

> *"Let's setup a connector ourself and use AWS cause that way it'll be in the infra and everything which establishes each employee of the company and their email as entries in the infra which sounds nice."*

> *"Ensure the agent email inboxes only accept mail from an allowlist that we'll setup. It should be initialized with all the board member emails and maybe keep it to that to start."*

Paperclip's built-in choice, AgentMail, was turned down: it would put board mail with an outside company. Paperclip's Gmail connection can only read and draft in Alex's own mailbox.

## What it is

| Piece | What | Where |
| --- | --- | --- |
| The staff list | One IAM user per role under `/staff/`, tagged with the role and its address | `aweborn-staff` stack |
| Addresses | `chief-of-staff@`, `grants@`, `engineering@`, `treasurer-agent@`, `counsel-agent@aweborn.org` | Same domain identity as `hello@` (stack `aweborn-mail`) |
| Sending | Amazon SES, through the same safeguards as the site's sign-in mail (suppression list, bounce and complaint alarms) | |
| Receiving | An SES receipt rule per role in the existing rule set; mail is kept in S3 under `inbox/<role>/` | Bucket `aweborn-staff-mail-<account>` |
| The tool | [`ops/tools/staff-mail`](../../ops/tools/staff-mail): `send`, `list`, `read`, `whoami` | Runs on the operations server |
| The rules for agents | Skill [`aweborn-mail`](../../ops/company/skills/aweborn-mail/SKILL.md) | |

## The limits, and who enforces them

| Limit | Enforced by |
| --- | --- |
| A role sends only as its own address | AWS (IAM condition on the From address) |
| The chief of staff writes only to the directors and to `@aweborn.org` addresses | AWS (IAM condition on every recipient) |
| Every other role writes only to `@aweborn.org` addresses, until its role file says otherwise | AWS, same way |
| A mailbox accepts mail only from the allowlist, and only when the message passes DMARC for the sender's domain (so a forged From line is not enough) | AWS (a small Lambda that runs first in each rule) |
| Mail from anyone else is dropped: not stored, not forwarded, not bounced | Same |
| A role reads only its own mail | AWS (IAM, by S3 prefix) |
| Alex gets a copy of every message that reaches a staff mailbox | AWS (the `aweborn-mail` forwarder; arrives plus-tagged `aweborn-<role>`) |
| Every sent message is kept under `sent/<role>/` | The tool. An agent that bypassed the tool could skip this; SES still logs the send |
| Each message says it is from an AI agent working for Alex | The tool |

The allowlists are not in this public repository. They are deploy-time values read from `~/keys` on Alex's Mac:

- `AWEBORN_BOARD_RECIPIENTS.txt`: the directors, comma-separated. Who the chief of staff may write to, and (unless the next file exists) who the mailboxes accept mail from.
- `AWEBORN_STAFF_INBOUND_ALLOWLIST.txt`: optional. A different inbound list.

To change either list: edit the file, run `infra/deploy-staff.sh`. The agents' copy of the directors' addresses is in Drive at `ops/facts/directors.md`.

## To turn it on

On Alex's Mac, signed in to AWS (`aws login`):

```sh
# 1. The directors' addresses, once (copy the line from Drive: ops/facts/directors.md)
printf '%s' 'a@example.org,b@example.org' > ~/keys/AWEBORN_BOARD_RECIPIENTS.txt
# 2. Create the stack
infra/deploy-staff.sh
# 3. A key for the chief of staff, pasted into Paperclip's secrets (the script walks you through it)
infra/set-staff-key.sh chief-of-staff
```

Then, in Paperclip, the chief of staff gets `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY` from those two secrets and the plain variable `STAFF_MAIL_ROLE=chief-of-staff`, and the `aweborn-mail` skill. On the server: `apt-get install python3-boto3`. Other roles get a key only when their role file gives them a reason to send.

## Not done, and known gaps

- **Deployed, but no message has been sent or received yet.** The template passes `cfn-lint`; the tool's message building and the allowlist logic were tested offline. The first real send and the first real reply are the test.
- **The agents share one Linux user on the server** ([audit](./paperclip-audit.md), risk 1), so one agent could read another's mail key. The per-role limits above hold fully only once that is fixed.
- **Dropped mail is silent.** A director writing from an address that is not on the list gets no bounce. The drop is logged (domain and reason only) in the Lambda's log.
- **No attachments** in either direction through the tool yet.
- **Meeting invitations:** scheduling a Google Meet needs a calendar, which this does not provide.

## History

| Date | Change |
| --- | --- |
| 2026-12-20 | Stack deployed by Alex (`infra/deploy-staff.sh`); server prepared |
| 2026-12-20 | Designed and written: stack, tool, skill, deploy and key scripts. Inbound allowlist added the same evening at Alex's request |
