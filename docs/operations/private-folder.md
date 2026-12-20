# The private folder

**Status (2026-12-20): layout proposed; the `ops` folder is created in Drive, empty. Agents on the server can read the whole `aweborn` folder; they cannot yet create files in `ops/` (see "On the server").** Parent: [Operations roadmap](./README.md).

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

## On the server (2026-12-20)

How an agent on `aweborn-ops` reaches this folder:

- **Read:** the `aweborn` folder is at `/srv/aweborn/drive` (so this layout starts at `/srv/aweborn/drive/ops/`). Same thing by command: `rclone lsf aweborn:ops`, `rclone cat aweborn:ops/README.md`. Google Docs, Sheets and Slides show up as exported Office files.
- **As whom:** the service account `aweborn-ops@aweborn.iam.gserviceaccount.com`, in Alex's Google Cloud project `aweborn`. It is a Viewer on `aweborn` and an Editor on `aweborn/ops`. It sees nothing else in Alex's Drive.
- **Write: not working yet.** Google gives a service account no storage of its own, so creating a file in `ops/` fails with `storageQuotaExceeded` ("Service Accounts do not have storage quota"). The mount is read-only so that a failed write is loud, not silent. Until this is fixed, **an agent that needs to write a digest, a queue item or a record says so in its task comment and puts the text there**; it does not write private material into this repository.
- **The fix, waiting on Alex:** a second connection that signs in as Alex with Google's "only files this app created" permission, used for writing. Details in [ops/server/README.md](../../ops/server/README.md), "Drive access".

## Open

- How the agents write to `ops/` (reading is solved, above).
- Whether every role should read the whole `aweborn` folder, or only the folders its `AGENTS.md` lists. Today the one identity can read all of it.
- How long recordings and transcripts are kept.
