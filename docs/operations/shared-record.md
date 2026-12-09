# The shared record

**Status (2026-12-08): draft. A format proposal; nothing is set up.** Parent: [Operations roadmap](./README.md).

## Why (Alex, 2026-12-08)

> *"...produce the minutes - all in a format that the other agents can read. That way, the treasurer or legal or whatever can be on top of things as time passes and they encounter knowledge updates, and mistakes, and corrections, and model updates, etc."*

Agents forget between runs, get replaced by newer models, and make mistakes. People change their minds. The shared record is the one place every role reads to learn what is true now, and how it came to be true. It lives in the agents' Drive folder (private), not in this public repository. Decisions that Aweborn publishes still go in this repository, in the usual Decisions tables.

## What is in it

| Part | What | Who writes it |
| --- | --- | --- |
| **Meetings** | One file per meeting: notice, agenda, attendance, minutes, the transcript beside it | Chief of staff drafts; the President keeps the record (Bylaws 5.3); the board approves minutes |
| **Decisions log** | One entry per decision by the board or by Alex: date, who decided, the words, what it replaces | Chief of staff, from minutes, consents and Alex's messages |
| **Action items** | Who owes what by when, and its state | Chief of staff |
| **Corrections** | One entry each time something in the record turned out wrong | Whichever role found it; chief of staff files it |
| **Role notes** | What each role has learned that the next run needs | Each role, in its own folder |

## Rules

1. **Plain text with a fixed header.** Markdown files with a small block at the top (date, type, people, status, links), so a person can read them on a phone and an agent can find things without guessing.
2. **Nothing is rewritten silently.** A correction is a new dated entry that points at what it corrects, and the old entry gets a one-line pointer to the correction. Approved minutes are never edited; they are corrected by the board at a later meeting.
3. **Draft and approved are different states.** Minutes are "draft" until the board approves them. A role may read a draft but must say it relied on a draft.
4. **Every claim says where it came from:** a timestamp in the transcript, a document, a message.
5. **The transcript is evidence, the minutes are the record.** Minutes say what was decided and who voted how. They don't quote the conversation.
6. **Some of it is restricted.** Minutes or consents about a person's pay or personal matters, conflict-of-interest disclosures and signed originals are kept where only the roles that need them can read ([governance/README.md](../governance/README.md#what-gets-published-and-what-doesnt)).
7. **A new model starts from the record.** When a role's model changes, its first run reads its role file, the decisions log and its own role notes before doing anything else, and notes in the digest that the model changed.

## Open

- Folder layout and the exact header fields.
- How long recordings and transcripts are kept. The Bylaws keep minutes permanently (7.4); they say nothing about recordings.
- Which roles can read restricted parts.
