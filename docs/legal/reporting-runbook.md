# Reporting runbook: child sexual exploitation, and removal of intimate images

**Status: Part B adopted by Alex on 2026-12-28; Part A is a draft, not adopted. Neither is reviewed by a lawyer.** Written by the counsel agent, which is not a licensed attorney. It becomes Aweborn's procedure when Alex merges it.

**Decided (Alex, 2026-12-28): Aweborn does not register with the CyberTipline ahead of time.** *"I decline to register and if anything is reported we file through the public form."* Registering ahead is voluntary; reporting is not (18 U.S.C. § 2258A(a)(1)).

**Reviewed:** every December, with the compliance calendar, and after any report is filed.

This page is public because the procedure is nothing to hide. No report, name or case is ever written in this repository.

## What this covers

| Part | The law | Read on |
| --- | --- | --- |
| A. Reporting apparent child sexual exploitation to NCMEC | [18 U.S.C. § 2258A](https://www.govinfo.gov/link/uscode/18/2258A), [§ 2258B](https://www.govinfo.gov/link/uscode/18/2258B), as amended by the REPORT Act (Pub. L. 118-59) | 2026-12-24 |
| B. Removing a real person's intimate image within 48 hours | [47 U.S.C. § 223a](https://www.law.cornell.edu/uscode/text/47/223a) (TAKE IT DOWN Act, Pub. L. 119-12) | 2026-12-24 |

## Part A. Reporting to NCMEC

### What is reported

Anything from which it appears that one of these happened on Aweborn (§ 2258A(a)(2)(A)):

1. **A picture or video of child sexual abuse**: made, held, sent or received. This includes a computer-made picture that an ordinary person would take for a real minor, and any picture changed to show an identifiable real minor.
2. **Sex trafficking of a minor.**
3. **Enticing a minor** into sexual activity, for example in chat.

Aweborn may also report signs that one of these is planned (§ 2258A(a)(2)(B)), such as a player asking a model to make such a picture.

**When in doubt, it is treated as reportable** and goes to the person who files.

### When the clock starts, and how fast

The duty starts when Aweborn has **actual knowledge**: a person on the team has read a report or seen a flag and it appears to be one of the three things above. The law says "as soon as reasonably possible" and gives no number.

**Aweborn's own rule: the report is filed within 24 hours of that moment.** If a child appears to be in danger now, the person who files also calls 911 or the FBI (tips.fbi.gov) at once.

### Who does what

| Step | Software, with no person | A software agent (AI) | The person who files |
| --- | --- | --- | --- |
| Refuse and lock away a flagged file | Yes | No | |
| Open or look at the file | Never | **Never** | Only as far as filing needs |
| Collect the facts of the event (account, times, addresses, hashes) | Yes | May assemble them from logs, without the file | Checks them |
| Decide that it is reportable | No | No | **Yes** |
| File with NCMEC | No | **No** | **Yes** |
| Keep the report record | | No | Yes |

- **The person who files is the President (Alex Medeiros).** A second person is named by the board before 18+ pictures are switched on, so that a report never waits on one person's absence.
- Whether an agent may ever prepare more than the table allows is a question for a licensed attorney (question 39 in [the legal note](./2026-11-game-layer-pages.md)). Until it is answered, the table stands.

### The steps

0. **Before anything happens:** the person who files knows this page and where the public form is: [report.cybertip.org](https://report.cybertip.org). Aweborn holds no CyberTipline login (decided 2026-12-28).
1. **Contain.** The file is refused, never shown to any player, and moved off every public path to the private home (`archive/blocked/` in the asset bucket today; the quarantine home with its own key and logged reads when built). The account's ability to upload, create and chat is paused. Nothing is deleted.
2. **Do not look, do not share.** Nobody opens the file to check or out of curiosity. It is not sent to any outside service, model or person, not attached to mail, not pasted into a chat, and not described in a task or in this repository. Aweborn may disclose it only to NCMEC, to law enforcement, or in answer to legal process (§ 2258A(g)(4)).
3. **Tell the person who files,** by the alert the service sends. The alert says that a file or a chat was flagged, when, and where to find the facts. It carries no picture and no chat text.
4. **Decide.** The person who files looks only as far as needed to tell whether it appears to be one of the three things above, and writes down the time of that decision. That time is when the 24 hours start.
5. **File the report** through NCMEC's public form at [report.cybertip.org](https://report.cybertip.org), as Aweborn, giving Aweborn's mailing address, telephone, email and the name of the person who files (the law requires these with the report, § 2258A(a)(1)(B)(i)). Save the confirmation and the report number. A report holds, as far as Aweborn has it (§ 2258A(b)):
   - the kind of incident, and the date and time with time zone (NCMEC requires these two);
   - the account: its ID, email, sign-in name, and the IP addresses with the time each was seen;
   - when and how the content was uploaded, sent, made or found, and how Aweborn came to know;
   - the file's hash, where the file is preserved, and whether it was made by AI or is a drawing. **If the form takes no file,** the report says in words that Aweborn has preserved the file and will give it to NCMEC or law enforcement on request, and the file is sent to nobody until they ask;
   - for chat, the complete conversation the messages were part of;
   - the world and place it appeared in.
6. **Preserve.** Everything in the report, and whatever else Aweborn can reasonably reach that gives context about the material or the person, is kept for **one year from the day the report is filed** (§ 2258A(h)(1), (2)): encrypted, in the private home, readable only by the person who files, every read logged (§ 2258A(h)(3), (6); § 2258B(c)). Ordinary deletion is switched off for it: the account's own erasure request does not reach preserved material until the year ends.
7. **Record.** One line in the report register (below).
8. **Act on the account** under the Terms. The player is **not** told that a report was made.
9. **At one year:** the preserved material is permanently destroyed, unless law enforcement has asked for it to be kept longer, and the register line is closed. If law enforcement asks for a file to be destroyed sooner, it is (§ 2258B(c)(2)).

### The report register

Kept by the person who files, outside this repository and outside the agents' reach. One line per report:

- NCMEC's report ID and the date and time filed
- the kind of incident
- when Aweborn knew, and how (a player's report, the automatic check, a hash match)
- where the preserved material is, by reference only
- the date preservation ends, and the date it was destroyed
- any contact from law enforcement

The register holds no picture, no chat text and no description of the content. The count of reports filed goes in the quarterly report ([Phase 07](../../phases/07-genai-creation.md), decision 12).

### If the public form is not enough

The public form is made for anyone, not for companies. If it cannot take what a report needs, or NCMEC answers that a provider must use its provider channel, the person who files applies for a login that day at [esp.ncmec.org/registration](https://esp.ncmec.org/registration) and tells NCMEC in the public report that the application is in. The report is not held back to wait for the login.

### What our own models make

A picture Aweborn's own model made, which Aweborn's own check stopped before any player saw it, is not yet covered by this runbook. What the law requires there (report, keep or destroy) is question 39 for a licensed attorney. **Until that question is answered and this section is written, no model that makes 18+ pictures is switched on.** The request that led to the picture is still handled under "What is reported".

**Decided (Alex, 2026-12-29): 18+ pictures are switched on without waiting for that answer.** *"you could switch it on anyway."* The sentence above was the counsel agent's caution; it is kept as written and no longer holds. Question 39 stays open for a licensed attorney. Until it is answered and this section is written, the handling is the one below.

**What happens today (corrected by the counsel agent, 2026-12-30, to match the product; not a lawyer's reading).** The note first written here said such a picture is contained and not deleted. The product does something else: a picture the box's own check refuses is **dropped on the box**. It is never handed to the genai service, never stored, and no person sees it ([worker.ts](../../server/gpu-worker/src/worker.ts): "anything but a clear pass, and the picture is dropped here"; [README](../../server/gpu-worker/README.md): "Nothing is kept on the box"). So there is nothing to contain, open, share or delete, and steps 1 and 2 have nothing to act on.

- **A refusal is not a finding.** The check refuses on any doubt: an adult who looks under 30, a look it reads as photo-real, an answer it cannot read. Most refusals are not pictures over the hard line.
- **The counsel agent's reading:** the duty to report starts with "actual knowledge" of an apparent violation (§ 2258A(a)(1)). A picture dropped by a cautious automatic check, which nobody saw, does not obviously give Aweborn that knowledge, and dropping it means Aweborn holds nothing. Whether that is right, and whether dropping is better than keeping, is exactly question 39. Nobody accountable has confirmed it.
- **If a person does see one,** Part A applies in full from that moment: for example on the private page for trying models, in testing, or because a picture passed the check, reached a player and was reported. Contain, do not delete, do not share, and the person who files decides within 24 hours.
- **Do not start keeping refused pictures** "for review" or to tune the check before question 39 is answered. That would create the very store of material the question is about.

## Part B. A real person's intimate image: removal within 48 hours

Aweborn does not allow sexual or nude pictures of real, identifiable people, made by a camera or by a computer ([Phase 07](../../phases/07-genai-creation.md), decision 7). If one is published anyway, the person in it, or someone acting for them, can ask for it to be removed (47 U.S.C. § 223a).

### A valid request has

1. a signature, typed or drawn, of the person in the picture or of someone authorized to act for them;
2. enough to find the picture: a link, the world's name, or the card;
3. a short statement that they believe in good faith the picture was published without their consent;
4. a way to reach them.

### The steps

1. **Receive.** Requests come to the address the Terms name. The time it arrives is written down. That is when the 48 hours start. *(Alex, 2026-12-29: the chief of staff agent reads that address at every check-in, four times a day, and alerts Alex at once with the deadline and the message's id, never its content: the `aweborn-privacy-watch` skill in `ops/company/skills/`. She removes nothing and replies to nobody on her own.)*
2. **Remove first.** If the request has the four things above, the picture comes off every public path **as soon as possible and within 48 hours**. Aweborn does not ask the person to prove who they are beyond the request itself, and does not wait to hear the uploader's side. Removing in good faith is protected even if the request later proves mistaken (§ 223a(a)(4)).
3. **Find the copies.** Reasonable effort to find and remove identical copies: the same file hash in the Library, duplicates, cards and thumbnails made from it.
4. **If the person looks under 18,** Part A applies as well.
5. **Reply** to the person: what was removed and when.
6. **Record** the request, when it came, what was removed and when, outside this repository.
7. **If the request is missing something,** reply the same day saying what is missing. A picture that plainly breaks Aweborn's rules is removed anyway.

A software agent may sort incoming mail and draft the reply. A person removes, or confirms the removal, and sends the reply.

### The notice the site carries

The law requires "a clear and conspicuous notice" of this process on the platform, in plain language. Approved by Alex on 2026-12-28 and in the [Terms](../../public/terms.html), under Reporting (`/terms.html#intimate-images`):

> **If an intimate picture of you is on Aweborn without your consent,** write to privacy@aweborn.org. Tell us where it is (a link, or the world's name), say that you did not consent to it being published, sign with your name, and tell us how to reach you. Someone acting for you can write instead. We remove it, and identical copies we can find, within 48 hours. You don't need an account.

## Not checked

- State laws on either subject, and the laws of other countries.
- The NIST Cybersecurity Framework that § 2258A(h)(6) points to; "encrypted, one reader, every read logged" is this draft's reading of it.
- Whether the public form takes a file. The form's main script, read 2026-12-28, shows no upload field, and one outside write-up says it takes none; not confirmed by NCMEC.
- Whether a report made on the public form counts in every respect as a provider's report under § 2258A, for the one-year preservation (§ 2258A(h)) and the protection in § 2258B. The statute speaks of "a report to the CyberTipline" and names no channel; a lawyer has not confirmed it.
