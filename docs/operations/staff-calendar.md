# The Aweborn calendar

**Status (2026-12-21): working.** The "Aweborn" calendar exists in Alex's Google account and is shared, view only, with the other three directors. Stief can add events with a Meet room that records and transcribes automatically. Not yet seen: a real meeting's transcript coming back. Parent: [Operations roadmap](./README.md). Related: [staff mail](./staff-mail.md).

## Why (Alex, 2026-12-21)

> *"We just need to wire paperclip to a google calendar, preferably an aweborn calendar or something that other can subscribe to."*

He also confirmed that recording a Google Meet works on his account.

## What it is

- **One secondary Google calendar, "Aweborn", in Alex's Google account**, created and kept by Stief, the chief of staff.
- **Others subscribe to it.** Alex sets who can see it in Google Calendar (specific people, or public). The tool's `status` prints the subscribe link.
- **Meetings carry a Google Meet link** made with the event.
- **The tool:** [`ops/tools/staff-calendar`](../../ops/tools/staff-calendar). **The rules for agents:** skill [`aweborn-calendar`](../../ops/company/skills/aweborn-calendar/SKILL.md).

## Limits, and who enforces them

| Limit | Enforced by |
| --- | --- |
| The agents can read only meetings held in Meet rooms this connection created | Google (the `meetings.space.created` permission) |
| The agents can reach only calendars this connection created; never Alex's own calendar | Google (the `calendar.app.created` permission: "Make secondary Google calendars, and see, create, change, and delete events on them") |
| Nobody is invited or emailed by the calendar; notices go out as Stief's own mail, under her mail limits | The tool (no attendees; `sendUpdates` is always none) |
| Who can see the calendar | Alex, in Google Calendar's sharing settings. The connection cannot change sharing |
| Only Stief changes the calendar | The rules. All agents share one Linux user on the server ([audit](./paperclip-audit.md), risk 1), so this is not technical yet |
| Recording and transcription | Started by a person in the meeting. The agents cannot start it |

## Why not a service account or an invitation from Alex

- A service account can write events to a calendar shared with it, but Google does not let it create Meet links or invite people without a Workspace domain.
- Invitations sent by the calendar would go out in Alex's name from his account. Keeping the calendar silent and letting Stief send the notice keeps one voice, and nothing is sent as Alex.

## Setup

Once, on the server, as the user `aweborn`: `ops/server/calendar-auth.py`. It prints a local link; open it in the server's browser, choose Alex's account, approve the one permission. It reuses the OAuth client "aweborn-ops rclone" (project `aweborn`, Calendar API enabled 2026-12-21). The token is kept in `~/.config/aweborn/calendar-token.json` on the server. It can be reissued by running the script again, so it is not copied anywhere ([secrets policy](../../ops/server/README.md)).

Then Stief runs `ops/tools/staff-calendar init`, and Alex shares the new calendar with whoever should see it.

## Meet rooms and transcripts (added 2026-12-21)

Alex wanted recordings and transcripts to reach Stief without a script running in his Google account or a share of his Drive:

> *"I don't love the idea of creating resources or scripts that run outside of cloud stuff or paperclip."*

So Stief reads the transcript straight from Google Meet:

- `add --meet` creates the Meet room through Meet's API and asks for automatic recording and transcription. If the account does not allow that setting, the tool says so and a person starts them in the meeting.
- `transcript <event id>` reads the transcript entries of the meeting held in that room and writes them out as text.
- **Limit, enforced by Google:** the `meetings.space.created` permission covers only rooms this connection created. It cannot read any other meeting of Alex's.
- **30 days:** Meet keeps transcript entries for 30 days after a meeting ends. Stief fetches at her first check-in after the meeting.
- The recording (video) and the Google Doc transcript still go to Alex's own Drive, where the agents cannot read them. The text Stief fetches can differ slightly from that Doc.

## Not done

- **A real transcript has not been fetched yet.** Checked against Google on 2026-12-21: a Meet room is created, Google accepts the automatic recording and transcription setting on Alex's account, and asking for the transcript of a room nobody has met in answers "No meeting has been held in this room yet." Still to see: an actual meeting's transcript coming back.
- **Joining:** nobody is invited to the event, so depending on the room's defaults directors may have to be let in by Alex when they join.

## History

| Date | Change |
| --- | --- |
| 2026-12-21 | Calendar shared by Alex's instruction with the three other directors, view only ("See event details"). Google emailed each of them the share |
| 2026-12-21 | Meet rooms and transcripts added to the tool (Meet API enabled); second sign-in approved by Alex; room creation with automatic recording confirmed |
| 2026-12-21 | Designed and written; Calendar API enabled; sign-in approved by Alex; calendar created; test event with a Meet link made and cancelled |
