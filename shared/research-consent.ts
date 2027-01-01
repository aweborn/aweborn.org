/**
 * Taking part in research: the words a player agrees to, and their version.
 *
 * Alex, 2026-12-31: research gets its own switch, apart from 18+ content, "tuned the way
 * academia will expect it so we can publish", and open to adults only. This replaces
 * Phase 10 Q10b (2026-11-23), where turning on 18+ content made a research candidate.
 *
 * The points follow what US research rules ask a person be told before they agree
 * (45 CFR 46.116: that it is research and what it is for, what is done, risks, benefits,
 * confidentiality, a contact, that it is voluntary and can be stopped). No ethics board
 * has reviewed them yet; the text says so.
 *
 * The server records which version a player agreed to and when (research-consent.ts in
 * sync-service). **Change any word here and the version changes with it**, in the same
 * commit as public/privacy.html ("Taking part in research"), which says the same things.
 */
export const RESEARCH_CONSENT_VERSION = "2026-12-31";

export const RESEARCH_CONSENT_SUMMARY =
  "Aweborn is a non-profit that studies how people cooperate. If you take part, what you do in the game from now on is studied along with other players’. It is your choice, and the game is the same either way.";

export const RESEARCH_CONSENT_POINTS: readonly { title: string; text: string }[] = [
  { title: "What is studied", text: "How you play in matches (your team, your movements, the result), what you say in chat, and what you make with AI. Only from the moment you turn this on." },
  { title: "How it is kept", text: "Under a random research ID, never your name or email, with no end date. Findings are published only as patterns across many players. Your data is never sold." },
  { title: "Risks and benefits", text: "The risk is small: something you write could show who you are by what it says. There is no payment and no benefit to you, beyond helping people understand cooperation." },
  { title: "Stopping", text: "Turn this off whenever you like. What you did while it was on then leaves our research. Findings already published can’t be changed." },
  { title: "Review", text: "No research ethics board has reviewed this study yet. Nothing from it will be published until one has." },
  { title: "Questions", text: "Write to privacy@aweborn.org." },
];

export const RESEARCH_CONSENT_ADULT = "I am 18 or older.";
