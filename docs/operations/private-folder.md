# The private folder

**Status (2026-12-18): layout proposed; the `ops` folder is created in Drive, empty.** Parent: [Operations roadmap](./README.md).

## Why (Alex, 2026-12-18)

> *"The repo will hold publicly relevant personas, rules, memories while keeping all private data inside the aweborn folder, either directly inside or by maintaining a nice hierarchical and pattern based file structure in my google drive that can be audited and understood by later agents."*

Public: this repository ([ops/company/](../../ops/company/README.md)). Private: the `aweborn` folder in Alex's Google Drive. This file is the map of the private side, so a later agent or person can find and audit anything without being told where it is.

## Layout

```text
aweborn/                         Alex's existing folder. Nothing here is moved.
├── finance/  governance/  irs/  cards/  …      existing records, kept as they are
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
2. **Nothing is deleted.** A superseded file gets `status: superseded` and a link to what replaced it. Drive's version history is the undo.
3. **Restricted material** (a person's pay, conflict-of-interest disclosures, signed originals) stays in the existing folders, outside `ops/`.
4. **A new kind of file gets a line here first.** If the layout has no place for something, add the place in this file before writing it.

## Open

- How the agents on the server reach this folder, and as whom ([plan](./agent-organization.md), question 8). The safest answer is an identity of their own, shared on `ops/` and on the listed existing folders read-only.
- How long recordings and transcripts are kept.
