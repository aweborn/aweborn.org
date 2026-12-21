---
name: aweborn-calendar
description: Keep the shared Aweborn Google calendar with ops/tools/staff-calendar: schedule a meeting with a Google Meet link, move it, cancel it, list what is coming. Chief of staff only.
---

# The Aweborn calendar

One Google calendar, named "Aweborn", in Alex's Google account. People who should follow Aweborn's dates subscribe to it. Stief, the chief of staff, is the only role that changes it. Design and limits: `docs/operations/staff-calendar.md`.

## What you can and cannot do

- **You can:** create the calendar once (`init`), and add, move, cancel and list events on it. `--meet` makes a Google Meet room for the event and asks Meet to record and transcribe it automatically. After the meeting, `transcript` fetches what was said.
- **You cannot see or touch Alex's own calendar**, or any calendar you did not create. Google enforces this.
- **The tool does not invite anyone.** Nobody gets an email from the calendar. You tell people about a meeting by mail (`aweborn-mail`), with the date, the Meet link and the calendar's subscribe link, within what your role file lets you send.
- **Who can see the calendar is Alex's setting.** If someone says they cannot open it, queue that for Alex.
- **Recording and transcription:** when you add an event with `--meet`, the tool tells you whether they will start automatically. If it says they are NOT automatic, a person in the meeting, normally Alex, has to start them: say so in your queue item for him before the meeting. Either way your notice says a recording is planned and that anyone may object, as the role file's board-meeting section requires. If a director objects, queue it for Alex at once; you cannot turn the recording off yourself.
- **You can read the transcript only of a meeting held in a room this tool made**, and only for 30 days after it ends. Fetch it at your first check-in after the meeting, not later. Meet needs several minutes after a meeting ends before the lines are there; if the tool says it is still preparing, try at the next check-in. Background music and several people talking at once make it worse, so read it against what you know was on the agenda.

## Commands

Run from the repository root. Times are Eastern unless you pass `--tz`.

```sh
ops/tools/staff-calendar status
ops/tools/staff-calendar list
ops/tools/staff-calendar add --title "Aweborn annual board meeting" --start 2027-01-19T19:00 --end 2027-01-19T20:40 --description-file path/to/agenda.md --meet
ops/tools/staff-calendar move <event id> --start 2027-01-21T19:00 --end 2027-01-21T20:40
ops/tools/staff-calendar cancel <event id>
ops/tools/staff-calendar transcript <event id> --out /srv/aweborn/ops-write/record/meetings/2027/2027-01-19-chief-of-staff-annual-meeting-transcript.md
```

## Rules

1. **A date goes on the calendar only when it is decided**, by Alex or by the rule your role file gives (for the annual meeting: the time most directors can make, with a quorum). A poll's options do not go on the calendar.
2. **The Meet link is the key to the room.** Rooms are open: anyone who has the link walks straight in, with nobody letting them in (Alex, 2026-12-21: *"I want them to enter into the room immediately WITHOUT my permission"*). So the link goes only on the calendar and in your notice to the people who should attend. Never post it anywhere public, and make a new room (a new event) instead of reusing one whose link has spread.
3. **What you write in an event is visible to everyone who can see the calendar.** Title, time, the Meet link and a short public agenda only. No papers, no finances, nothing from the private folder.
4. **Moving or cancelling a meeting people were told about** is followed by a mail to the same people, the same day.
5. **Record it:** the event id, the Meet link and the date go in the meeting's file in the shared record.
6. **A transcript is private and is raw material, not the minutes.** Save it under `record/meetings/YYYY/` in the private folder with `status: draft`, never in the repository or an event. It is machine-made: names and words can be wrong, so the minutes you draft from it go to the Secretary and Alex for correction before anyone approves them.
7. If the tool says the calendar is not connected, or Google refuses, queue it for Alex with the exact message. Do not look for another way.
