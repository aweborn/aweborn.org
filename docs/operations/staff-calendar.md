# The Aweborn calendar

**Status (2026-12-21): working, tested with a real meeting.** The "Aweborn" calendar exists in Alex's Google account and is shared, view only, with the other three directors. Stief can add events with a Meet room that records and transcribes automatically, and fetch the transcript afterwards. Parent: [Operations roadmap](./README.md). Related: [staff mail](./staff-mail.md).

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
| Who can enter a meeting | Anyone with the link, straight in, no admission (Alex's choice, 2026-12-21). The link is on the shared calendar and in Stief's notice only |
| Recording and transcription | Set to start automatically when the room is made; the agents cannot start or stop them during a meeting |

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

## Tested with a real meeting (2026-12-21)

Alex joined a room the tool had created, spoke for a minute, and left. Recording and transcription started without anyone pressing anything (Meet showed him a notice to confirm). Fetching the transcript returned his words with his name and the time of each line.

- **It is not instant.** For about five minutes after the meeting ended the transcript existed but had no lines. The tool now says "still preparing" in that window.
- **It is machine-made.** "Aweborn" came back as "all born", with music playing in the background. Minutes drafted from a transcript need a person's correction, which the rules already require.

## Not done

- **Open rooms with a second person** have not been tried: the setting is accepted by Google, but nobody other than Alex has joined one yet.

## History

| Date | Change |
| --- | --- |
| 2026-12-21 | Rooms made open: people with the link enter without being admitted (Alex) |
| 2026-12-21 | Real test passed: Alex's one-minute meeting came back as a transcript with his name and times |
| 2026-12-21 | Calendar shared by Alex's instruction with the three other directors, view only ("See event details"). Google emailed each of them the share |
| 2026-12-21 | Meet rooms and transcripts added to the tool (Meet API enabled); second sign-in approved by Alex; room creation with automatic recording confirmed |
| 2026-12-21 | Designed and written; Calendar API enabled; sign-in approved by Alex; calendar created; test event with a Meet link made and cancelled |
