---
name: aweborn-calendar
description: Keep the shared Aweborn Google calendar with ops/tools/staff-calendar: schedule a meeting with a Google Meet link, move it, cancel it, list what is coming. Chief of staff only.
---

# The Aweborn calendar

One Google calendar, named "Aweborn", in Alex's Google account. People who should follow Aweborn's dates subscribe to it. Stief, the chief of staff, is the only role that changes it. Design and limits: `docs/operations/staff-calendar.md`.

## What you can and cannot do

- **You can:** create the calendar once (`init`), and add, move, cancel and list events on it. `--meet` attaches a Google Meet link to an event.
- **You cannot see or touch Alex's own calendar**, or any calendar you did not create. Google enforces this.
- **The tool does not invite anyone.** Nobody gets an email from the calendar. You tell people about a meeting by mail (`aweborn-mail`), with the date, the Meet link and the calendar's subscribe link, within what your role file lets you send.
- **Who can see the calendar is Alex's setting.** If someone says they cannot open it, queue that for Alex.
- **Recording and transcribing a meeting is started by a person in the meeting**, normally Alex. You cannot start it. Your notice says a recording is planned and that anyone may object, as the role file's board-meeting section requires.

## Commands

Run from the repository root. Times are Eastern unless you pass `--tz`.

```sh
ops/tools/staff-calendar status
ops/tools/staff-calendar list
ops/tools/staff-calendar add --title "Aweborn annual board meeting" --start 2027-01-19T19:00 --end 2027-01-19T20:40 --description-file path/to/agenda.md --meet
ops/tools/staff-calendar move <event id> --start 2027-01-21T19:00 --end 2027-01-21T20:40
ops/tools/staff-calendar cancel <event id>
```

## Rules

1. **A date goes on the calendar only when it is decided**, by Alex or by the rule your role file gives (for the annual meeting: the time most directors can make, with a quorum). A poll's options do not go on the calendar.
2. **What you write in an event is visible to everyone who can see the calendar.** Title, time, the Meet link and a short public agenda only. No papers, no finances, nothing from the private folder.
3. **Moving or cancelling a meeting people were told about** is followed by a mail to the same people, the same day.
4. **Record it:** the event id, the Meet link and the date go in the meeting's file in the shared record.
5. If the tool says the calendar is not connected, or Google refuses, queue it for Alex with the exact message. Do not look for another way.
