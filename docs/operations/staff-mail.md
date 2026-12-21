# Staff mail: a mailbox for each agent role, in our own AWS

**Status (2026-12-21): live for the chief of staff.** Its first message went to Alex alone and reached his inbox (Paperclip task AWE-9). Inbound works too (a director's reply arrived). Not tested yet: a message from a sender who is not on the allowlist being dropped. The other four roles have mailboxes but no keys. Parent: [Operations roadmap](./README.md). Stack: [`infra/cloudformation-staff.yml`](../../infra/cloudformation-staff.yml).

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
| The chief of staff writes only to the directors, anyone Alex has added, and `@aweborn.org` addresses | AWS (IAM condition on every recipient) |
| Every other role writes only to `@aweborn.org` addresses, until its role file says otherwise | AWS, same way |
| A mailbox accepts mail only from the allowlist, and only when the message passes DMARC for the sender's domain (so a forged From line is not enough) | AWS (a small Lambda that runs first in each rule) |
| Mail from anyone else is dropped: not stored, not forwarded, not bounced | Same |
| A role reads only its own mail | AWS (IAM, by S3 prefix) |
| Alex hears about every message that reaches a staff mailbox | Stief's digest lists them. (A forwarded copy to Alex's inbox was removed 2026-12-21: when a director replied to all, he got the message twice) |
| Every sent message is kept under `sent/<role>/` | The tool. An agent that bypassed the tool could skip this; SES still logs the send |
| Each message says it is from an AI agent working for Alex | The tool |

The allowlists are not in this public repository. They are deploy-time values read from `~/keys` on Alex's Mac:

- `AWEBORN_BOARD_RECIPIENTS.txt`: the directors, comma-separated. Who the chief of staff may write to, and (unless the next file exists) who the mailboxes accept mail from.
- `AWEBORN_STAFF_INBOUND_ALLOWLIST.txt`: optional. A different inbound list.
- `AWEBORN_CHIEF_OF_STAFF_EXTRA_RECIPIENTS.txt`: optional. People besides the directors the chief of staff may write to.

To change either list: edit the file, run `infra/deploy-staff.sh`. The agents' copy of who is on the inbound list, and how to treat each sender, is in Drive at `ops/facts/mail-allowlist.md`. Being able to write to a mailbox does not mean the agent may write back: that is the other list. The agents' copy of the directors' addresses is in Drive at `ops/facts/directors.md`.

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

Then, in Paperclip, give the chief of staff access to those two secrets (each secret's page → Add agent). The tool reads the role from the secret's name. On the server: `apt-get install python3-boto3`. Other roles get a key only when their role file gives them a reason to send.

## Not done, and known gaps

- **Sending works; receiving is untested.** The template passes `cfn-lint`; the tool's message building and the allowlist logic were tested offline. The first real send and the first real reply are the test.
- **The agents share one Linux user on the server** ([audit](./paperclip-audit.md), risk 1), so one agent could read another's mail key. The per-role limits above hold fully only once that is fixed.
- **Dropped mail is silent.** A director writing from an address that is not on the list gets no bounce. The drop is logged (domain and reason only) in the Lambda's log.
- **No attachments** in either direction through the tool yet.
- **Meeting invitations:** scheduling a Google Meet needs a calendar, which this does not provide.

## History

| Date | Change |
| --- | --- |
| 2026-12-21 | Forwarded copies to Alex removed at his request; the digest reports inbound mail instead. First real inbound test passed: a director's reply-all reached Stief's inbox |
| 2026-12-21 | The chief of staff is named Stief and is the only role that communicates outside (Alex: *"the tunnel between public and the internal company"*). Her mail is signed "Stief, Chief of Staff, Aweborn" and still says she is an AI agent |
| 2026-12-21 | The chief of staff may write back to the one non-director on the inbound list (Alex: *"He can write back!"*); what it may say to her is in its role file |
| 2026-12-21 | Inbound list widened beyond the directors at Alex's request (one person whose ideas he wants to reach the company); names are in the private folder only |
| 2026-12-21 | Chief of staff's key created by Alex; first message sent and delivered |
| 2026-12-20 | Stack deployed by Alex (`infra/deploy-staff.sh`); server prepared |
| 2026-12-20 | Designed and written: stack, tool, skill, deploy and key scripts. Inbound allowlist added the same evening at Alex's request |
