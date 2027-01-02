# The website for Google Ad Grants (2026-12-30 to 2027-01-01)

Google declined Aweborn's Ad Grants request on 2026-12-30. Its one reason: the website does not
meet the [Ad Grants website policy](https://support.google.com/grants/answer/1657899). It named
no part of the policy. The request can go in again once the site is changed. This note records
what was wrong, what was changed, and the PageSpeed readings.

**Status (2027-01-02): all of it is live.** Nothing here waits for anyone. The other Ad Grants
note is about counting: [the click code](../2026-12-ad-grants-click-code/README.md).

## What was wrong (live site, 2026-12-30)

| Found | What the policy asks |
| --- | --- |
| `aweborn.org` is the game. The home page's own HTML held 266 characters of text and no link. The mission line was on the loading screen, then only inside the "Save · Sign in" panel | "Feature your mission statement prominently, often on the homepage or a dedicated 'About Us' page" |
| No About page, no menu | "key pages (Homepage, About Us, Mission, Programs/Services, Contact)"; "a clear and logical navigation menu" |
| Any address that does not exist answered 200 with the game's page | "All links should work correctly" |
| **The text pages had lost their colours.** Since 2026-12-23 a leftover line in `public/legal.css` made browsers drop the `:root` block: giving, Terms, Privacy, the event guide and the order page showed black text on white, and each page's title was invisible | Pages a reviewer can read |

Which of these Google's reviewer saw is not known.

## What is live

- **2026-12-30, pull request #51:** the text pages have their colours and titles again.
- **2027-01-01, commit `3fa1787`** (a session of Alex's): `about.html`, `programs.html`
  ("What we do") and `contact.html`; a menu of About, What we do, Giving, Contact on those
  pages and on giving; links to them in the home page's own HTML, on the loading screen and in
  the player panel; `robots.txt` and `sitemap.xml`. No street address is shown. The wording is
  that commit's; the engineering agent's draft About page (the first version of pull request
  #52) was dropped for it.

- **2027-01-01, pull request #64:** the giving page's link to the BBB standards leads to the page
  again (give.org had moved it). Every other outside link on the text pages answered.
- **2027-01-01, pull request #52** (merged by Alex, 21:16 UTC, `2f95ccf`), with the
  `aweborn-website` stack applied: the five things in the next section.
- **2027-01-01, the welcome** (`854676b`, a session of Alex's): the home page shows the menu,
  Play, Give, What's new and the mission line, and the 3D world starts at the first touch.
  See [the load speed note](../2027-01-load-speed/README.md).

## What pull request #52 added

Seen on the live site on 2027-01-02: `/nope`, `/nope.png` and `/assets/nope.js` answer 404 with
the "not found" page; `/about`, `/programs` and `/contact/` are sent on (301); `/w/<id>`, `/j`,
`/link` and `/proto` answer 200 with the game; Terms carries the menu; after Play, a new visitor
at 390 × 844 sees "A 501(c)(3) non-profit. About Aweborn" beside the stick and at 1440 × 900
the whole line under the chips (headless Chrome).

1. **A real "not found".** `public/404.html`, served with status 404 for an address that has
   no file. Before, a missing address answered 200 with the game. The game's own addresses
   (`/w/<id>`, `/j`, `/link`, `/proto`) have no file either, so a CloudFront function names
   them and sends them to the game (`infra/cloudformation.yml` → `SiteRoutesFunction`; its
   test: `infra/test/site-routes.test.mjs`). The six text pages without `.html` (`/about`, …)
   are sent on to the page. **A new address for the game has to be added to that function**,
   or it answers 404. The function is free for the first 2,000,000 calls a month, then $0.10
   a million.
2. **The same menu on Terms, Privacy and the "not found" page.** They had a one-link header.
3. **The menu stays on one row on a phone.** At 390 and 360 px wide "Contact" fell to a row of
   its own beside the name; the menu now takes its own row under it.
4. **The game's first screen.** The loading screen has the links; once the game is up, nothing
   on screen says what Aweborn is. A first-time visitor with no card lands in Firstlight's
   first step. For that step only, a small strip carries the mission line and a link to the
   About page (`AboutStrip.tsx`): beside the stick on an upright phone, along the bottom on a
   phone on its side, under the chips at a desk. It goes when the step is done. After that the
   wordmark (top left) leads to the About page, with the word "About" beside it at a desk, and
   on a phone ••• More has "About Aweborn". The page shown without 3D carries the four links.
   All open in a new tab, so a slip of the thumb does not end a game.
5. The service worker no longer keeps a plain file opened in the address bar (`robots.txt`) as
   the game's offline page.

**The strip on a phone is the short form (decided 2027-01-01).** The first build showed the
whole mission line at every size; with it, card + strip + stick + top row covered 24% of the
screen at 390 × 844, 30% at 360 × 740 and 25% at 844 × 390, over the design standard's quarter
on a small phone. Asked on the task (AWE-144), the answer was "Shorter on a phone", entered by
a session of Alex's as its own reading (*"not Alex's word; he is told and can change it"*),
with: bring every phone size to 25% or under. A phone now shows "A 501(c)(3) non-profit." and
the link "About Aweborn"; a desk keeps the whole line. Measured in the game's font:

| Size | Card + strip + stick + top row | The strip alone |
| --- | --- | --- |
| 390 × 844 | 20.6% | 3.8% |
| 360 × 740 | 23.7% | 4.0% |
| 844 × 390 | 18.8% | 3.2% |

`check-about.mjs` holds each phone size to a quarter.

## PageSpeed Insights, mobile

Read through pagespeed.web.dev (the API refuses for quota).

| Page | When (UTC) | Performance | Accessibility | Best practices | SEO |
| --- | --- | --- | --- | --- | --- |
| `/` | 2026-12-30 21:38 | 66 | 100 | 96 | 91 |
| `/` | 2027-01-01 13:17 | 65 | 100 | 96 | 100 |
| `/about.html` | 2027-01-01 13:16 | 100 | 100 | 100 | 100 |
| `/programs.html` | 2027-01-01 13:18 | 100 | 100 | 100 | 100 |
| `/contact.html` | 2027-01-01 13:18 | 100 | 100 | 100 | 100 |
| `/giving.html` | 2026-12-30 21:40 | 99 | 100 | 100 | 92 |
| `/` (with the welcome: the world starts at the first touch) | 2027-01-02 13:14 | 100 | 100 | 96 | 100 |

Home page, 2027-01-01: first paint 0.8 s, largest paint 0.8 s, layout shift 0.001, speed index
5.7 s, **total blocking time 26,630 ms**.

**Why the home page scored 65, and what it would take** (written 2027-01-01; the first of the
three ways was built that day as the welcome, and the home page now reads 100, with 30 ms of
blocking time). The page appears fast (the boot
splash, 0.8 s). The whole loss is blocking time: the test's slow phone spends about half a
minute starting the 3D world, and the tool counts that against the page. Nothing was started
on this. Three ways, smallest first:

1. Start the 3D world after the first tap instead of on arrival: the home page becomes the
   splash with the mission line, the menu and a button to enter. Blocking time falls to almost
   nothing and a reviewer's first screen is a page of text. It adds a tap for everyone, so
   cards (`/w/<id>`) would keep starting at once.
2. Keep starting at once, and break the start-up into smaller pieces so the page stays
   responsive while it loads. Helps real phones; the score would move some, not to green.
3. A separate text home page with the game at its own address. Printed cards already point at
   `/w/<id>`, so they would not change; everything else that says "aweborn.org is the game" would.

## Checked, and not

- `scripts/verify/rig/check-about.mjs`, all four sizes (390 × 844, 360 × 740, 844 × 390,
  1440 × 900), headless Chrome on the operations server: the menu on all seven text pages,
  links, the first screen, the strip leaving after the first step, ••• More, the loading
  screen. Twice the first screen at a phone size did not come up within two minutes and the
  checks for it failed (the second time three other runs were working on the server); the
  check now waits five minutes, and the runs after passed. The server draws the 3D scene slowly.
- `node --test infra/test/*.test.mjs`: the routing function, taken out of the template.
- Typecheck, lint, build; `check-firstlight.mjs` at phone size as a regression check.
- **Not checked:** a real phone or a desktop browser other than headless Chrome; Safari;
  1728 × 998; what Google's reviewer opened. The CloudFront change was not tried before it was
  applied (no access to AWS); its answers on the live site were read afterwards (above).
