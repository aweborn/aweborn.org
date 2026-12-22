# The private folder

**Status (2026-12-20): layout proposed; the `ops` folder is created in Drive, empty. Agents on the server can read the whole `aweborn` folder and write under `ops/` (see "On the server").** Parent: [Operations roadmap](./README.md).

## Why (Alex, 2026-12-18)

> *"The repo will hold publicly relevant personas, rules, memories while keeping all private data inside the aweborn folder, either directly inside or by maintaining a nice hierarchical and pattern based file structure in my google drive that can be audited and understood by later agents."*

Public: this repository ([ops/company/](../../ops/company/README.md)). Private: the `aweborn` folder in Alex's Google Drive. This file is the map of the private side, so a later agent or person can find and audit anything without being told where it is.

## Layout

```text
aweborn/                         Alex's existing folder. Nothing here is moved.
├── finance/  governance/  irs/  cards/  …      existing records, kept as they are
├── grants/                      the Aweborn Grant Kit of 2026-11-17, copied from the Claude project on 2026-12-22. Read-only to agents
├── claude-handoffs/             session handoff notes of 2026-11-20 to 2026-11-24, copied the same day. Read-only to agents
└── ops/                         everything the agents write
    ├── README.md                this layout, in short
    ├── queue/YYYY/              one file per thing waiting on Alex
    ├── digest/YYYY/             one file per digest
    ├── record/                  the shared record
    │   ├── meetings/YYYY/       notice, agenda, minutes, transcript per meeting
    │   ├── decisions/YYYY.md    the decisions log, one file a year
    │   ├── actions.md           who owes what by when
    │   └── corrections/YYYY.md  what turned out wrong, and what it corrects
    ├── facts/                   facts-and-terms and other things every role reads
    ├── inbox/                   what comes in from outside Paperclip; the chief of staff routes it
    │   ├── mail/                scans of paper mail (Alex's phone, or a session filing for him)
    │   ├── requests/            work for an agent, written when nobody is at the dashboard
    │   └── handled.md           what was routed, to whom, when (kept by the chief of staff)
    ├── backups/paperclip/       nightly copy of Paperclip's database; written by the server, not by a role
    └── roles/<role>/
        ├── notes/               what the role has learned (private memory)
        └── work/YYYY/           drafts and working files
```

## Naming

- **Dated files:** `YYYY-MM-DD-<role>-<short-slug>.md`. Example: `queue/2026/2026-12-20-grants-templeton-loi-approval.md`.
- **Lower case, hyphens, no spaces.** Slugs are the same role slugs as in `ops/company/agents/`.
- **Plain Markdown with a header** wherever the content is text: `date`, `type`, `role`, `status`, `links`. A person reads it on a phone; an agent finds things without guessing.
- **One home per fact.** Link to a record; don't copy it.
- **Status lives in the header, not the file name**, so a file never has to be renamed: `open`, `approved`, `declined`, `done`, `superseded`.

## Rules

1. **Agents write only under `ops/`.** The existing folders are read-only to them, and only the ones a role's `AGENTS.md` lists.
2. **Nothing is deleted.** A superseded file gets `status: superseded` and a link to what replaced it. Drive's version history is the undo. One exception: `backups/paperclip/` keeps 30 days, and older copies go to Drive's trash.
3. **Restricted material** (a person's pay, conflict-of-interest disclosures, signed originals) stays in the existing folders, outside `ops/`.
4. **A new kind of file gets a line here first.** If the layout has no place for something, add the place in this file before writing it.

## On the server (2026-12-20)

How an agent on `aweborn-ops` reaches this folder. Two paths, one folder:

| To | Use | What it is |
| --- | --- | --- |
| **Read** anything in `aweborn/` | `/srv/aweborn/drive/` (this layout starts at `/srv/aweborn/drive/ops/`) | Read-only. Sees everything, including what Alex adds from his phone. New files show up within about a minute |
| **Write** under `ops/` | `/srv/aweborn/ops-write/` (the same `ops/` folder) | Writable. Shows **only files the agents created**, so `README.md` and anything Alex added are not listed here |

- **Writing a file:** `mkdir -p /srv/aweborn/ops-write/digest/2026` then write `/srv/aweborn/ops-write/digest/2026/2026-12-20-chief-of-staff-first-digest.md`. A moment later it is in Drive at `aweborn/ops/digest/2026/` and readable at `/srv/aweborn/drive/ops/digest/2026/`.
- **Check before creating:** look in `/srv/aweborn/drive/ops/` first, because a folder or file Alex made by hand is invisible on the write path, and creating the same name again makes a duplicate in Drive.
- **Editing a file Alex created** is not possible on the write path. Write a new file that links to it.
- **By command instead of the paths:** `rclone lsf aweborn:ops` (read), `rclone copy <file> aweborn-write:<folder>` (write).
- **As whom:** reading is the service account `aweborn-ops@aweborn.iam.gserviceaccount.com` (Viewer on `aweborn`, Editor on `ops`). Writing is Alex's own account through the app client "aweborn-ops rclone" with Google's `drive.file` permission, which reaches only files that client created. Files the agents write are owned by Alex.
- Google Docs, Sheets and Slides show up on the read path as exported Office files.

## Not a store: the Claude project (Alex, 2026-12-22)

> *"copy them into drive and stop using claude as an artifact repo."*

Nothing the company needs lives only in a Claude project, Claude Doc or artifact. Private material goes in this folder; everything else goes in the repository. The grant kit and the handoff notes were moved here for that reason, after the grants agent could not find them on its first run.

## Open

- Whether every role should read the whole `aweborn` folder, or only the folders its `AGENTS.md` lists. Today the one identity can read all of it.
- How long recordings and transcripts are kept.
