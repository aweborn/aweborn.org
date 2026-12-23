/**
 * Where turning on 18+ content takes more than the switch (Phase 07, decision 3; settled
 * 2026-12-23: docs/research/2026-12-minors-and-age-check/README.md).
 *
 * The 18+ door is a toggle (Alex, 2026-11-24). In the places listed here the law does not
 * accept a self-declared age for sexual content, so adult content additionally needs a
 * passed age check. Until a check vendor is wired in, adult content is simply not served
 * to players in these places. A player whose place can't be worked out is treated the
 * same way (fail closed).
 *
 * This is a list of where WE are careful, not a statement of what each law says. Sources
 * and the date each was checked are in the note above. Re-check it before every change
 * to what 18+ worlds can hold, and at least each quarter.
 */

/** ISO 3166-1 alpha-2 country codes. */
export const AGE_CHECK_COUNTRIES: ReadonlySet<string> = new Set([
  "GB", // Online Safety Act: self-declaration fails "highly effective age assurance"
  "AU", // Age-Restricted Material Codes cover AI companions that can produce sexual material
  "FR", // SREN / Arcom standard
  "IT", // AGCOM rule
  "BR", // ECA Digital: self-declaration not accepted
  "DE", // JMStV closed user group (unverified; listed out of caution)
]);

/** US states and DC, by postal code. 27 adult-site laws (list checked 2026-11-23) plus New York's companion law. */
export const AGE_CHECK_US_STATES: ReadonlySet<string> = new Set([
  "AL", "AZ", "AR", "FL", "GA", "ID", "IN", "IA", "KS", "KY", "LA", "MS", "MO", "MT", "NE", "NC", "ND",
  "OH", "OK", "SC", "SD", "TN", "TX", "UT", "VA", "WV", "WY",
  "NY", // S.9051B (signed 2026-10-28, per trackers): age verification before romantic or sexual AI companion features
]);

/** Where a player is, as far as the server can tell. `undefined` fields mean "couldn't tell". */
export interface Place { country?: string; region?: string }

export type AdultAccess =
  | { ok: true }
  | { ok: false; reason: "door_closed" | "place_unknown" | "age_check_needed" };

/** Does this place need a passed age check before adult content? Unknown places do. */
export function needsAgeCheck(place: Place | null | undefined): boolean {
  const country = place?.country?.toUpperCase();
  if (!country) return true;
  if (AGE_CHECK_COUNTRIES.has(country)) return true;
  if (country !== "US") return false;
  const region = place?.region?.toUpperCase();
  return !region || AGE_CHECK_US_STATES.has(region);
}

/**
 * May adult content (the rater's 18+ tier, adult-capable models, 18+ minds) be served to
 * this player? The one question every step of the 18+ build asks. The door alone still
 * decides who may enter, make and see into an 18+ world; this decides what may be made
 * and shown there.
 */
export function adultAccess(opts: { doorOpen: boolean; place: Place | null | undefined; ageCheckPassed?: boolean }): AdultAccess {
  if (!opts.doorOpen) return { ok: false, reason: "door_closed" };
  if (opts.ageCheckPassed) return { ok: true };
  if (!opts.place?.country) return { ok: false, reason: "place_unknown" };
  if (needsAgeCheck(opts.place)) return { ok: false, reason: "age_check_needed" };
  return { ok: true };
}
