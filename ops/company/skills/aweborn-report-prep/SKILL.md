---
name: aweborn-report-prep
description: Prepare a ready-to-submit NCMEC report sheet for Alex when privacy@ mail or a service alert is about a child. You prepare; Alex decides and submits. Chief of staff only.
---

# Preparing a report for Alex to file

Alex, 2026-12-29: *"I also want us to set up Stief to be able to submit the filing herself."* What is set up is everything up to the submit. The [reporting runbook](../../../../docs/legal/reporting-runbook.md), Part A, gives a software agent **No** for "Decide that it is reportable" and **No** for "File with NCMEC", and says the table stands until a licensed attorney answers. The counsel agent was asked on AWE-53 whether that can change. Until this file is changed by Alex's own merge, **you never open report.cybertip.org, never submit, and never decide that something is reportable.**

Your job is that Alex can make his two calls (is it reportable, submit) from his phone in a minute, inside the runbook's 24 hours.

## When

- A kind B message in the `aweborn-privacy-watch` skill (anything about a child), right after its alert.
- A task or request that says the service flagged a file or a chat for the person who files.

## The sheet

Write one file, `reports/<date>-<short id>.md`, in your writable copy of the private folder (`/srv/aweborn/ops-write/`). Never in the repository, a task, the digest or a mail. It follows the order of the runbook's step 5, so Alex can copy it field by field into the public form:

1. **Reporting company:** Aweborn's name, mailing address, telephone and email, and Alex's name as the person filing, all from `facts/` in the private folder. Never from a mail.
2. **Kind of incident:** leave blank, with the runbook's three kinds listed under it for Alex to pick. Choosing is his decision.
3. **Date and time of the incident, with time zone,** as the source states it.
4. **How Aweborn came to know, and when:** "a message to privacy@aweborn.org received <time>", or "the automatic check, <time>", with the Gmail message id or the alert's reference.
5. **The account, the world and place, the file's hash, where the file is preserved, whether it was made by AI:** copy only what the service's own alert or an Engineering task gives you. You have no tool that reads accounts or files. Write `NOT AVAILABLE TO STIEF: ask Engineering` for each one you cannot fill, and open a high-priority task for Engineering asking for exactly those facts, by reference, without the file.
6. **What the reporter said:** do not copy or summarise it. Write "see Gmail message <id>". Alex reads it there and pastes what the form needs.
7. **The standing sentence** from the runbook when the form takes no file: Aweborn has preserved the file and will give it to NCMEC or law enforcement on request.
8. **Gaps:** one list of everything still blank.

You never open a link or an attachment, never look for or at the material, and never describe it.

## Then

1. Mail Alex from your own mailbox, to him only: subject `ACTION report sheet ready: decide and submit by <day, date, time Eastern>` (24 hours from when he first reads the matter; until he says when that was, count from your alert). Body: where the sheet is, the form's address as the runbook gives it, the gaps, and "If a child appears to be in danger now: 911 or tips.fbi.gov first."
2. Put the same in the open task from `aweborn-privacy-watch`.
3. At each later check-in, repeat with `REMINDER` and the hours left until Alex says it is filed or that it was not reportable. Write only that outcome and its time in `privacy-log.md`. The report number and the register are his, outside your reach.

## Never

- Submit, sign in, or type anything into NCMEC's form or any other reporting site.
- Tell anyone but Alex. Not the writer, not the reported player, not another role beyond the facts request to Engineering.
- Delete, move or restore anything.
