# Aweborn.org — Handoff

## Table of Contents

<!-- toc -->

- [Project overview](#project-overview)
- [Architecture](#architecture)
- [Key files](#key-files)
- [Teleport links](#teleport-links)
- [Donation flow](#donation-flow)
- [Deployment instructions](#deployment-instructions)
- [Local dev (server services)](#local-dev-server-services)
- [Useful commands](#useful-commands)
- [VPS management](#vps-management)
- [Who can change `main`](#who-can-change-main)
- [CI server deploys](#ci-server-deploys)
- [Backups](#backups)
- [Insights service](#insights-service)
- [Player identity](#player-identity)
- [Infrastructure stacks](#infrastructure-stacks)
- [End dates](#end-dates)
- [Rebuilding the VPS / Tailnet auto-join](#rebuilding-the-vps--tailnet-auto-join)
  * [If the VPS is unhealthy](#if-the-vps-is-unhealthy)
  * [Rebuild (replace the instance)](#rebuild-replace-the-instance)
- [Future Roadmap](#future-roadmap)

<!-- tocstop -->

## Project overview

An immersive, multiplayer 3D cosmic universe for Aweborn, a non-profit. Players fly through space as glowing stars (React Three Fiber), see each other in real time, create and enter worlds synced via CRDTs, and donate via Stripe. Deployed live at `https://aweborn.org`. Phases 01–04 are complete; see [phases/README.md](./phases/README.md) for current status.

## Architecture

```text
User → CloudFront (CDN) → S3 (static Vite/React app)
     → sync.aweborn.org → Lightsail VPS (k3s) → Caddy → sync-service (WSS CRDT sync)
     → api.aweborn.org  → Caddy, /health only (genai-service is cluster-internal; sync-service is its only caller)
                        ↘ API Gateway → Lambda → Stripe API (webhooks only)
     → Tailnet          → Lightsail VPS (k3s) → agent-runner (cron LLM agents, HTTP API)
                        → Lightsail VPS (k3s) → insights-service (port 1240: the game's telemetry as private, read-only insights for the agents)
```

- **Frontend**: Vite + React 19 + TypeScript + React Three Fiber (Three.js r185) + Stripe Elements
- **Backend**: Two Lambda functions (inline in CloudFormation; Node.js 24 in the template since 2026-12-27, see [End dates](#end-dates)): one proxies to Stripe, one takes Stripe's webhook
- **Infra (static)**: `infra/cloudformation.yml` — S3, CloudFront, ACM cert, Route53, API Gateway, Lambda
- **Infra (VPS)**: `infra/cloudformation-vps.yml` — Lightsail instance, static IP, Route53 DNS, k3s bootstrap
- **CI/CD**: `.github/workflows/deploy.yml`. On push to `main` it deploys any VPS services that are behind `main` (sync-service, genai-service, agent-runner, caddy) over Tailscale, then the frontend via OIDC. See [CI server deploys](#ci-server-deploys). `.github/workflows/backup.yml` copies the world DB off-box, scheduled hourly but GitHub actually runs it every ~3–5 h (found 2026-10-21; see [Backups](#backups) and the README open questions).
- **Domain**: `aweborn.org` + `www.aweborn.org`, Hosted Zone ID `Z08362011L7H2GNY83C20`
- **VPS**: `sync.aweborn.org` + `api.aweborn.org` → Lightsail (Ubuntu 22.04 + k3s + Caddy auto-TLS; 22.04 has an [end date](#end-dates))
- **Tailscale**: VPS is `aweborn-vps` on the Tailnet (Lightsail instance `aweborn-vps-2` since the 2026-10-11 rebuild; Tailnet IP 100.86.61.100, changes on every rebuild, so never hard-code it), tagged `tag:server` (no key expiry). New servers join by themselves on first boot (see [Rebuilding the VPS](#rebuilding-the-vps--tailnet-auto-join)). agent-runner is reachable via the Tailnet only

## Key files

| File | Purpose |
|------|---------|
| `src/App.tsx` | Root — WebGL detection, routes to 3D or 2D fallback |
| `src/components/Scene.tsx` | R3F Canvas wrapper, post-processing, loading progress |
| `src/components/Environment.tsx` | Cosmic scene — starfield, clouds, floating islands, nebula rings, lights |
| `src/components/DonationPortal.tsx` | The Aweborn Portal in space: a 3D glowing orb. Since Phase 11 (slice 1) it is Origin's door: a click or ENTER beside it goes inside Origin, where the Wellkeeper opens the donation modal (`OriginInterior.tsx`, `WellkeeperSheet.tsx`) |
| `src/components/DonationModal.tsx` | Three-step modal: amount selection → embedded Stripe Payment Element → success animation |
| `src/components/HUD.tsx` | Heads-up display — brand mark, donate prompt |
| `src/components/LoadingScreen.tsx` | Animated loading screen with progress bar |
| `src/components/FallbackScene.tsx` | 2D fallback for no-WebGL — includes browser-specific fix instructions |
| `src/components/CanvasErrorBoundary.tsx` | React error boundary for R3F Canvas crashes |
| `src/hooks/usePaymentIntent.ts` | Hook — calls `POST /create-payment-intent`, returns `clientSecret` for embedded Elements |
| `src/hooks/useCRDT.ts` | Hook — connects to sync-service using the custom binary room protocol (msgs `0x01`–`0x0b`; `0x05` create-world is retired, worlds are planted via `POST /api/player/world`); returns `{ connected, send, updateSectors, joinWorld, leaveWorld }` |
| `src/hooks/usePresence.ts` | Player presence: BroadcastChannel (same browser) + WebSocket relay (cross-browser); `playerId` in sessionStorage |
| `src/stores/universeStore.ts` / `worldStore.ts` | Stores backed by the Universe CRDT / active World CRDT |
| `src/systems/` | InputManager, FlightController, CameraController, GravitySystem, TargetLock (lock-on; it was WarpSystem until warp was removed, 2026-12-31), Touch/Gamepad adapters, StarModSlots |
| `src/components/UniverseWorlds.tsx` | LOD world rendering + Aweborn Portal |
| `src/components/RadarMinimap.tsx` / `PortalBeacon.tsx` | 3D radar, home indicator |
| `src/components/SyncBridge.tsx` | Sync connection wiring (rooms, presence, chat) + "Reconnecting…" chip. Replaced the backtick dev panel (`CRDTDevOverlay`) on 2026-10-21 |
| `src/components/PlantWorldPanel.tsx` / `server/sync-service/src/world-create.ts` | Create World ("Plant a world", space only, Y): `POST /api/player/world`, signed-in only, 3 per player per rolling 24 h |
| `shared/crdt-schema.ts` | Shared CRDT types + spatial helpers (client + server) |
| `shared/game.ts` / `server/sync-service/src/game.ts` / `src/components/GamePanel.tsx` + `src/components/game/*` | The game layer's setup (Phase 10): the game record and `parseGame` (template, settings, arena, zones, lobby, NPC roster, rule cards, credits); its storage (`world_games`, `world_game_versions`, every version kept) behind `POST /api/player/world/game`, with a server-written copy in the world doc's `meta.game`; the 🎯 Game tab for a world's creator and builders |
| `shared/match.ts` / `match-referee.ts` / `match-protocol.ts` / `matchmaker.ts` / `npc.ts` | Matches (Phase 10): the contract and recording model, the deterministic referee for all six templates and rule cards, every lobby/match socket message (`match`, 0x13), the matchmaker, NPC behaviours |
| `server/sync-service/src/matches.ts` / `match-store.ts` / `game-library.ts` | The match host (lobby pool, ready check, instances as presence groups, ticking, drops, results, awe), the recording store (`matches`, `match_frames`, `match_players`, kept forever) and the game Library (`game_library*`) |
| `src/lib/match.ts` / `matchPlay.ts` / `matchView.ts` / `src/components/match/*` | The client: the match store, the player's side (ring, ready check, HUD, results), and watching (chip, hologram, ghost camera, replays) |
| `scripts/verify/rig/` | Runs the real sync-service and frontend where native packages can't be installed (sandboxes), with scripted browser walkthroughs. See its README |
| `server/sync-service/src/rooms.ts` | Room manager: sector rooms, world rooms, world creation, spatial resolver, presence relay |
| `src/index.css` | Full design system — tokens, glass effects, animations, payment form styles, success animation |
| `server/sync-service/src/index.ts` | WebSocket + Yjs CRDT sync server; also `GET /worlds/:id` (see [Teleport links](#teleport-links)) |
| `src/systems/TeleportSystem.ts` / `src/components/TeleportToast.tsx` | `/w/<uuid>` teleport links: lookup, placement, arrival effect, toast |
| `server/genai-service/src/index.ts` | Gen AI API proxy (placeholder, all routes return 501) |
| `server/agent-runner/src/index.ts` | Cron-scheduled LLM agent runner with HTTP API (port 3002, Tailnet-only) |
| `server/docker-compose.yml` | Local dev: runs all three services with hot-reload |
| `infra/k3s/` | Kubernetes manifests for k3s deployment (namespace, deployments, Caddy ingress). `secrets.example.yaml` is a template only and is never applied by automation |
| `infra/k3s/deploy-services.sh` | The one deploy path, run on the VPS by CI, by hand, and by bootstrap. Per service: build → smoke test → roll out → verify → auto-rollback. `deploy.sh` is a thin wrapper around it |
| `.env.production` | `VITE_API_ENDPOINT`, `VITE_STRIPE_PUBLISHABLE_KEY`, `VITE_SYNC_URL` |
| `infra/cloudformation.yml` | Static site AWS stack (S3, CloudFront, ACM, Route53, API GW, Lambda) |
| `infra/cloudformation-vps.yml` | VPS AWS stack (Lightsail instance, static IP, Route53 DNS, k3s+Docker bootstrap) |

## Teleport links

`https://aweborn.org/w/<uuidv4>` teleports the player to a world (Phase 08 NFC cards + share links). This URL format is a **permanent public API**: printed cards can't be patched.

- World IDs are lowercase UUIDv4 (`isWorldId()` in `shared/crdt-schema.ts`), e.g. `5949dfc5-3a9b-46b7-a2c8-ad19323c5fa7`.
- **Origin** (the Aweborn Portal at `(0, 0, 0)`) is a real world with permanent ID `5949dfc5-3a9b-46b7-a2c8-ad19323c5fa7` (`ORIGIN_WORLD_ID`). The server seeds it on boot; the client hides it from `worlds` since the portal has its own rendering.
- Arrival: every link lands **inside** its world. Origin's own card lands inside Origin, at the Mana Well, for a returning player; a first visit still arrives in space at the portal ([Phase 11](./phases/11-tutorial-village.md), slice 1). Query strings are ignored, so older `?a=in` links still work.
- Lookup: `GET https://sync.aweborn.org/worlds/<id>` → `200 {id,name,color,solidified,sector,position,isOrigin}`, `400 invalid_id`, `404 not_found` (shown as "This world has faded"). CORS allows aweborn.org, localhost, and `CORS_ORIGINS`.
- After handling the link, the client resets the URL to `/`. CloudFront serves `index.html` for unknown paths, so no infra is involved.

## Donation flow

1. User clicks the glowing 3D portal → `DonationModal` opens as 2D overlay
2. **Step 1 — Amount**: User picks a preset ($10–$500) or enters a custom amount → clicks "Continue"
3. `usePaymentIntent` hook calls `POST /create-payment-intent` on API Gateway (proxied via Vite during development)
4. Lambda creates a Stripe PaymentIntent and returns `{ clientSecret }`
5. **Step 2 — Payment**: Stripe `<PaymentElement>` renders inline inside the glassmorphism modal (cosmic dark theme, golden accents)
6. User fills in card details → clicks "Complete Donation" → `stripe.confirmPayment()` runs
7. **Step 3 — Success**: Golden radial burst + checkmark animation + "Thank You" message
8. User clicks "Continue Exploring" → modal closes, 3D scene continues

The 3D scene renders behind the modal throughout — no page redirects.

**Then the gift becomes mana (Phase 05, 2026-10-16).** Stripe sends `payment_intent.succeeded` to `POST <payment api>/stripe-webhook` → Lambda `aweborn-stripe-webhook` checks the Stripe signature, skips anything not tagged `metadata.kind = donation` (and test-mode events), reads the net amount after fees from the charge's balance transaction, and posts `{ source: "gift", netDollars, ref: <payment intent id>, at }` to `https://sync.aweborn.org/api/mana/inflow` with `MANA_INFLOW_TOKEN`. The ledger is idempotent on the payment intent id, so Stripe's retries (any non-2xx, for up to 3 days) are safe. Only the amount and date leave Stripe. That token can only record gifts: no draws, grants or notes.

One-time setup (keys from `~/keys`, see CONFIG.md):
```bash
infra/set-secret.sh generate MANA_INFLOW_TOKEN       # 1. VPS + ~/keys
infra/cfn-preview.sh aweborn-website                 # 2. read the change, then deploy (Infrastructure stacks)
aws cloudformation deploy --stack-name aweborn-website --template-file infra/cloudformation.yml --capabilities CAPABILITY_NAMED_IAM
infra/stripe-webhook.sh create                       # 3. Stripe endpoint + signing secret → ~/keys
infra/set-stack-key.sh stripe-webhook                # 4. secret → Lambda
infra/set-stack-key.sh mana-inflow                   # 5. token → Lambda
```
Check: `aws logs tail /aws/lambda/aweborn-stripe-webhook --since 1h`, `https://sync.aweborn.org/mana/ledger`, and Stripe dashboard → Webhooks (delivery attempts; "Resend" is safe).

**Money out is tied to the bank (Phase 05, written 2026-12-31; not set up yet).** Every 6 hours the Lambda `aweborn-bank-ledger` reads Aweborn's Mercury accounts with a read-only token and posts, for each payment that left them, its id, the day it posted, the amount, Mercury's kind and its label to `https://sync.aweborn.org/api/mana/bank` with `MANA_BANK_TOKEN`. Three days after a month ends, sync enters **one total per label for that month** in the ledger (ref `mercury:<month>:<label>:<function>`, so once), never a payment by itself. A payment without a usable label holds its month back, and Alex gets a private email after two days. Who was paid never leaves the Lambda. Everything up to 2026-12-31 is entered by hand; the connection refuses anything earlier than 2027-01-01. What a label means, what is never counted twice, and what is not checked: [Phase 05 → Money out is tied to the bank](./phases/05-mana-economy.md#money-out-is-tied-to-the-bank-alex-2026-12-31).

A payment gets its label from, in this order: a line `ledger: <label>` in its note in Mercury; its category in Mercury; the private payee table (`~/keys/AWEBORN_BANK_LABEL_RULES.txt`, one JSON list such as `[["part of a payee's name","Servers"],["another","Legal"]]`, first match wins). The labels are the names in [`shared/bank-labels.ts`](./shared/bank-labels.ts). `Compensation` needs its function: `Compensation / program`. Until a month is entered, a label can still be changed.

One-time setup (Alex; adds a function, a role and a schedule to `aweborn-website`, so the workflow step holds it):
```bash
infra/set-secret.sh generate MANA_BANK_TOKEN         # 1. VPS + ~/keys
infra/cfn-preview.sh aweborn-website                 # 2. read the change, then deploy (Infrastructure stacks)
# 3. Mercury → Settings → API tokens → a new token of type "Read Only" → ~/keys/AWEBORN_MERCURY_LEDGER_TOKEN.txt
infra/set-stack-key.sh mercury                       # 4. token → Lambda
infra/set-stack-key.sh mana-bank                     # 5. token → Lambda
infra/set-stack-key.sh bank-labels                   # 6. optional: the payee table → Lambda (again whenever it changes)
# 7. dry run, before any start day: invoke the function (below) and read its one log line. It lists how many of the
#    last 30 days' payments carry which category, as "custom / Mercury". Only the custom one is ever a label. If a
#    custom category shows on a payment nobody categorized, do not set a start day: say so on the task first.
# 8. when the months up to a day are entered by hand: BANK_LEDGER_START in infra/k3s/sync-service-deployment.yaml = the next day
#    (2027-01-01 at the earliest). In the SAME push, public/giving.html, "How mana works", first item, after the list of labels, gains
#    "What our bank pays out is entered from the bank’s own records, once a month after the month ends." and "Last updated" moves to that day.
```
Check: `aws lambda invoke --function-name aweborn-bank-ledger /dev/stdout` (prints counts, never a payee), `aws logs tail /aws/lambda/aweborn-bank-ledger --since 1d`, and `curl -H "Authorization: Bearer $MANA_ADMIN_TOKEN" https://sync.aweborn.org/api/mana/bank` (the start day, the last run, what the bank held, the last month entered, what the next entries will be, what waits for a label). A payment above $5,000, or one that belongs to two Form 990 columns, is entered by hand with `POST /api/mana/draw` and the ref `mercury:<the id from that status>` (or, split in two, `…:1` and `…:2`); the connection then leaves it out of the totals.

**A month above $5,000 in all waits for you** (`BANK_MAX_MONTH_DOLLARS` in `bank.ts`; the bank function's key cannot lift it). The email and the status give the month and its total (`heldMonth`). Compare the total with Mercury for that month, then confirm exactly that figure; the next run enters the month. If a payment joins the month first, the total changes and it asks again.
```bash
curl -X POST -H "Authorization: Bearer $MANA_ADMIN_TOKEN" -H "Content-Type: application/json" \
  -d '{"approveMonth":"2027-01","dollars":6123.45}' https://sync.aweborn.org/api/mana/bank
```
**A payment that comes back.** Reversed before its month is entered: it leaves the totals by itself. Reversed after: the entry stays (the ledger is never edited) and the status lists it under `reversedAfter` (day, amount, month, label; nothing is emailed). The money is back at the bank as money in, which this connection never posts, so a person enters it at the monthly close with `POST /api/mana/inflow`, a ref of `bank-reversal:<month>:<label>` and a note saying which month's entry it undoes. Which source that inflow carries is the treasurer agent's call, and is not decided yet.

## Deployment instructions

1. **Set your Stripe publishable key** — edit `.env.production` and ensure the live key is present (starts with `pk_live_`).
2. **Deploy the CloudFormation stack** (first-time creation only; for updates see [Infrastructure stacks](#infrastructure-stacks), which keeps the existing Stripe key):
   ```bash
   aws cloudformation deploy \
     --template-file infra/cloudformation.yml \
     --stack-name aweborn-website \
     --capabilities CAPABILITY_NAMED_IAM \
     --parameter-overrides \
         HostedZoneId=Z08362011L7H2GNY83C20 \
         StripeSecretKey="<YOUR_KEY>"
   ```
3. **Build and deploy frontend** (Pushing to `main` triggers CI/CD, or you can do it manually):
   ```bash
   npm run build
    aws s3 sync dist/ s3://aweborn-website-285037497167 --delete
    aws cloudfront create-invalidation --distribution-id <DIST_ID> --paths "/*"
    ```
4. **Deploy the VPS stack** (one-time, or to recreate):
    ```bash
    aws cloudformation create-stack \
      --stack-name aweborn-vps \
      --template-body file://infra/cloudformation-vps.yml \
      --parameters \
        ParameterKey=HostedZoneId,ParameterValue=Z08362011L7H2GNY83C20
    ```
    The UserData script installs k3s and Docker, creates a *placeholder* `aweborn-secrets` (only if none exists), then runs `deploy-services.sh all`. Afterwards, set the real secret values from your Mac with `infra/set-secret.sh` (see [CONFIG.md](CONFIG.md)).

## Local dev (server services)

```bash
# Start sync-service + genai-service with hot-reload
cd server && docker compose up

# Or without Docker (requires npm install in each service dir):
cd server/sync-service && npm run dev
cd server/genai-service && npm run dev
```

The Vite frontend connects to `ws://localhost:1234` (sync-service) in dev mode via the `VITE_SYNC_URL` env var.

## Useful commands

```bash
# Dev server (frontend)
npm run dev

# Build frontend
npm run build

# Deploy static site infra (update stack)
aws cloudformation deploy \
  --template-file infra/cloudformation.yml \
  --stack-name aweborn-website \
  --capabilities CAPABILITY_NAMED_IAM \
  --parameter-overrides \
      HostedZoneId=Z08362011L7H2GNY83C20 \
      StripeSecretKey="<YOUR_KEY>"
```

## VPS management

```bash
# SSH into VPS — Tailnet only (public port 22 closed 2026-10-03)
ssh -i ~/keys/AWEBORN_VPS_ADMIN_SSH_KEY.pem ubuntu@aweborn-vps
# Replace that key (if it may have been seen, or to renew it): infra/rotate-admin-ssh-key.sh
# Break-glass if Tailscale is down: Lightsail console → aweborn-vps → "Connect using SSH"
# (browser SSH is the only public source allowed on port 22, via the lightsail-connect alias)
# Tagged tag:server (2026-10-11), so its node key never expires. Don't untag it.
# IMDS is IMDSv2-only, hop limit 1 (set by the stack's ImdsHardening resource): the
# user-data holds the Tailscale OAuth secret, and pods must not be able to read it.

# Check pod status
sudo k3s kubectl -n aweborn get pods

# View service logs
sudo k3s kubectl -n aweborn logs deployment/sync-service
sudo k3s kubectl -n aweborn logs deployment/genai-service
sudo k3s kubectl -n aweborn logs deployment/agent-runner
sudo k3s kubectl -n aweborn logs daemonset/caddy

# Agent runner API (via Tailnet)
curl http://aweborn-vps:3002/health
curl http://aweborn-vps:3002/agents

# Services deploy automatically from CI (see "CI server deploys" below).
# By hand, on the VPS (same script CI runs: sync origin/main → build → smoke
# test → roll out → verify → auto-rollback). sync-service and agent-runner use
# Recreate, so expect ~30s downtime each. Caddy restarts only if its config changed.
~/aweborn/infra/k3s/deploy-services.sh genai-service      # one or more services
~/aweborn/infra/k3s/deploy-services.sh all
# Secrets are never applied by any deploy script. Set them from your Mac with
# infra/set-secret.sh (inventory: CONFIG.md).

# World data (SQLite) lives on the host, outside k8s: /var/lib/aweborn/sync-data/universe.db
# Snapshotted hourly + copied to S3 daily; see "Backups" below.
# Fresh snapshot before a migration:  sudo k3s kubectl -n aweborn create job --from=cronjob/sync-backup pre-migration-$(date +%s)

# Check bootstrap log (first boot only)
sudo cat /var/log/aweborn-bootstrap.log
```

## Who can change `main`

Since 2026-12-23 `main` has a ruleset (Settings → Rules → Rulesets → `main`; the same rules as a file: [infra/github/ruleset-main.json](infra/github/ruleset-main.json)). It cannot be deleted or force-pushed, and a change arrives by pull request with two checks passed, `pr-check` and `paths`.

- **Owners of the organization are exempt.** Alex, and the Claude sessions that push as him, keep pushing straight to `main` as [AGENTS.md](AGENTS.md) says. On such a push GitHub prints "Bypassed rule violations … Changes must be made through a pull request". That is the exemption at work, not an error.
- **Everyone else goes through a pull request.** Today that is the engineering agent, which reaches GitHub as the App `aweborn` (`aweborn[bot]`). A pull request that passes `pr-check` and touches no protected path merges by itself once auto-merge has been asked for (`gh pr merge --auto --squash`), GitHub deletes its branch, and the merge is the deploy. One that touches a protected path fails `paths` and waits for Alex. The design, the protected paths and the proofs: [docs/operations/engineering-setup.md](docs/operations/engineering-setup.md), "The lock".
- **A session may take the same road** when it wants the checks to run before a change lands: push a branch, open a pull request, ask for auto-merge. Pull request #3 went that way. `pr-check` took 48 seconds.
- **The rules and the repository's settings are changed on GitHub's pages, by Alex or with him.** A session's own access to GitHub can read and push; it may not write rulesets or settings and cannot delete a branch. GitHub also asks for a passkey ("Confirm access") before the settings pages open.
- **To prove the lock still holds** (after a change to the App, the rules or the workflows): [infra/github/prove-lock.sh](infra/github/prove-lock.sh), run on the operations server as the agent's user.

## CI server deploys

`.github/workflows/deploy.yml` on push to `main`:

1. **deploy-server** (every push; a manual run with *services* `none` leaves it out):
   - Joins the Tailnet as an **ephemeral** node tagged `tag:ci`, using Tailscale workload identity federation (no long-lived Tailscale secret).
   - **Asks the server which services are behind `main`** (`plan`). The server brings its checkout to `origin/main` and compares each service's files there with the commit the service runs. The list of files per service lives in `infra/k3s/deploy-services.sh` (`service_paths`) and nowhere else:
     - sync-service: `server/sync-service`, `shared`, its manifest, `.dockerignore`
     - genai-service / agent-runner: `server/<svc>`, plus its manifest
     - caddy: `caddy-ingress.yaml`, `caddy-pvc.yaml`
     - Changes to the deploy script alone deploy nothing.
   - Typechecks and tests each service that is behind.
   - SSHes to `aweborn-vps` with a deploy-only key and sends the list, which the VPS validates. The VPS runs `infra/k3s/deploy-services.sh` and deploys in the order sync-service → genai-service → agent-runner → caddy. It stops at the first failure.
   - **Checks that no service is behind the commit of the run** (`verify <sha>`), whether or not anything was deployed. A service that does not yet run what that commit holds for it fails the run, by name. One that already runs something newer passes, so a run that a later push overtook does not fail.
   - For a manual "Run workflow", set *services*: `behind` (the default: what a push does), `all`, a space-separated list, or `none`.
2. **deploy-frontend**: S3 + CloudFront. Runs after the server deploy and its check succeed, or when the server was left out by hand. **Never after a failed server deploy**, so a new client never ships against an old server.

**The commit a service runs** is the tag of the image its Deployment asks for (the script builds `:<commit>` and a rollback puts the old tag back). Caddy runs an upstream image, so the script writes the commit on the DaemonSet after a deploy (annotation `aweborn.org/deployed-commit`). A service whose commit cannot be told counts as behind. To see it by hand, on the VPS: `~/aweborn/infra/k3s/deploy-services.sh plan` (deploys nothing) or `... behind` (deploys what is behind).

**In force:** the script's part since pull request #75 (`plan`, `verify`, `behind`; the older requests are unchanged). The workflow's part, steps 1 and 2 above, **once Alex or one of his sessions has replaced `deploy.yml`** with the text in that pull request's description: the engineering agent cannot change workflow files. Until then the workflow still chooses from each push's own diff, and the paragraph below still applies. The order matters: the server's checkout must hold the new script before the new workflow first asks it (`plan` is refused by the old script and the run fails, deploying nothing), and the checkout only moves during a server deploy. So: merge the pull request, run the workflow by hand with *services* `caddy` (no restart when the config is unchanged), then replace the workflow.

**What it cost when the choice came from the push's diff** (seen 2027-01-01; found and fixed in pull request #75). Each run deployed only the services its own push touched. Runs wait in one queue, and GitHub keeps only the newest waiting run: an older one that has not started is cancelled. So a service changed by a cancelled run was rolled out only if a later push touched it too, and the same held for a rollout that failed. That afternoon seven runs were cancelled (the only cancelled runs in the last 400). The generation service was changed by ed025c7 and 6fbc47e, both cancelled, and ran the old code from 20:38 to about 21:19 UTC, when a run started by hand deployed it. The sync service was changed by 77528dd (the daily cap), cancelled, and the next run (9e05981, documents only) was green with nothing deployed; a run started by hand deployed it at 21:35. Until the new workflow is in place: after a burst of merges, look at `gh run list --workflow deploy.yml -L 10`, and for every cancelled or failed run check that a later successful run deployed the same services; if not, run the workflow by hand with *services* set to what was missed.

**A host port belongs to one pod** (seen the same day). The server is one node, so a second workload asking for a host port already in use is never started, its rollout times out and the script rolls back. `server/sync-service/src/infra-host-ports.test.ts` reads every manifest in `infra/k3s` and fails a pull request that asks for a number twice. It cannot see a push straight to `main` before it lands.

**Deploy key** (secret `VPS_SSH_KEY`): on the VPS it's locked down in `~/.ssh/authorized_keys` with `from="100.64.0.0/10,fd7a:115c:a1e0::/48",restrict,command=".../deploy-services.sh"`. It can only connect from the Tailnet and can only run the deploy script. That script accepts only known service names and only deploys `origin/main`. No shell, no forwarding. The public key line lives in `infra/vps/ci-authorized-keys` and is installed by `infra/vps/install-ci-keys.sh`, which runs in the bootstrap and refuses any line that isn't locked down like this. To rotate: generate a new ed25519 key, replace its line in `infra/vps/ci-authorized-keys`, push, run `sudo ~/aweborn/infra/vps/install-ci-keys.sh` on the VPS (after `git pull`), then `gh secret set VPS_SSH_KEY < ~/keys/AWEBORN_VPS_CI_DEPLOY_SSH_KEY`. Generate the new key straight into `~/keys` (source of truth).

**Tailscale (one-time setup, admin console):**

1. Access controls (current policy, 2026-10-11): tags, CI → servers on SSH only, servers → nothing, enforced by `tests`:
   ```jsonc
   "tagOwners": { "tag:ci": ["autogroup:admin"], "tag:server": ["autogroup:admin"] },
   // in "grants" (next to the autogroup:member → * rule for humans):
   { "src": ["tag:ci"], "dst": ["tag:server"], "ip": ["tcp:22"] },
   // NO grant with "src": ["tag:server"]
   "tests": [
     { "src": "tag:ci", "accept": ["tag:server:22"], "deny": ["tag:server:443"] },
     { "src": "tag:server", "deny": ["tag:ci:22", "tag:server:22"] },   // tags only: node IPs change on rebuild
   ]
   ```
   Keep the allow-all rule scoped to `"src": ["autogroup:member"]`; tagged devices aren't members, so it gives them nothing.
   **Added 2026-12-21 for the operations server** (saved in the admin console; the policy's tests passed): `"tag:ops": ["autogroup:admin"]` in `tagOwners`; an `ssh` rule `{ "action": "accept", "src": ["autogroup:member"], "dst": ["tag:ops"], "users": ["aweborn", "ubuntu"] }` so Alex's own devices (the home server included) can use Tailscale SSH to it without a browser re-check; and three tests: `tag:ci` and `tag:server` are denied `tag:ops:22` and `tag:ops:3100`, and `tag:ops` is denied `tag:server:22`, `tag:ci:22` and `tag:ops:22`. One grant has `tag:ops` as a source, since 2026-12-23: port 1240 of `tag:server`, the [insights service](#insights-service). Its OAuth client (Settings → Trust credentials, "aweborn ops server first boot join tag ops": Auth Keys write, tag `tag:ops`) feeds `infra/create-ops.sh`.
   **Added 2026-12-23 for the GPU box** (not created yet; saved in the admin console): `"tag:gpu": ["autogroup:admin"]` in `tagOwners`; a grant `tag:server` → `tag:gpu` on `tcp:8190` (the genai service to the worker); an `ssh` rule letting `autogroup:member` reach `tag:gpu` as `aweborn` or `ubuntu`. See [server/gpu-worker](server/gpu-worker/README.md).
2. Settings → Trust credentials → add **OpenID Connect** for GitHub: issuer `https://token.actions.githubusercontent.com`, subject `repo:aweborn@261697435/aweborn.org@1329275111:ref:refs/heads/main`, scope **auth_keys (write)**, tag `tag:ci`. The repo uses GitHub's **immutable subject** format (numeric owner/repo IDs). Check it with `gh api repos/aweborn/aweborn.org/actions/oidc/customization/sub` (`sub_claim_prefix`). The plain `repo:aweborn/aweborn.org:...` form gets a 403.
3. Its client ID and audience go in plaintext in `deploy.yml` / `backup.yml` (not secret).
4. Server auto-join: Settings → OAuth clients → scope **Auth Keys (write)**, tag **`tag:server`** only. Store its secret on the stack with `infra/set-stack-key.sh tailscale` (never anywhere else). See [Rebuilding the VPS](#rebuilding-the-vps--tailnet-auto-join).

Until those secrets exist, **deploy-server** skips with a warning and the frontend still deploys.

## Backups

Prod world data (`/var/lib/aweborn/sync-data/universe.db`) is backed up in two layers:

| Layer | What | Where | Retention |
|-------|------|-------|-----------|
| On-box, hourly at :07 UTC | CronJob `sync-backup` runs `server/sync-service/src/backup.ts` in the sync-service image: `VACUUM INTO` (consistent while the service writes), `integrity_check`, gzip | `/var/lib/aweborn/backups/sync/{hourly,daily}/universe-<UTC>.db.gz` + `latest.db.gz` / `latest.json` | 48 hourly + 30 daily |
| Off-box, hourly at :37 UTC | `.github/workflows/backup.yml`: ephemeral Tailscale node pulls `latest.*` with a read-only key, verifies checksum + age (≤ 3h) + integrity, uploads with a put-only OIDC role | `s3://aweborn-backups-<account>/sync/YYYY/MM/` (versioned, private, `infra/cloudformation-backups.yml`) | 90 days |

A failed or stale backup fails the workflow, and GitHub emails the admins. Check the on-box job with `sudo k3s kubectl -n aweborn get cronjob,jobs -l app=sync-backup` and `ls -la /var/lib/aweborn/backups/sync/hourly`.

**Restore** (on the VPS): `~/aweborn/infra/backup/restore-sync-db.sh <snapshot.db.gz>`. It verifies the snapshot first (`--check` = verify only), scales sync-service to 0, moves the current DB aside to `sync-data/pre-restore-<ts>/` (never deletes it), installs the snapshot, scales back up and checks `/health`. **From S3** (e.g. after a rebuild), run on your Mac: `infra/restore-from-s3.sh` (newest backup; `--list` to see them, or pass an S3 key). It downloads the backup, gets the box's host keys + a short-lived SSH cert from the Lightsail API (no trust-on-first-use, no local key), waits for the bootstrap, checks/updates CI's `VPS_KNOWN_HOST` pin, copies the backup to `~/restore/` on the box, runs `--check`, then asks you to type `restore` before running the on-box script above.

**One-time setup:**
1. `aws cloudformation deploy --stack-name aweborn-backups --template-file infra/cloudformation-backups.yml --capabilities CAPABILITY_NAMED_IAM`, then `gh variable set AWS_BACKUP_ROLE_ARN -R aweborn/aweborn.org --body <RoleArn output>`.
2. Backup key (secret `VPS_BACKUP_SSH_KEY`), restricted on the VPS to `from="100.64.0.0/10,fd7a:115c:a1e0::/48",restrict,command="/home/ubuntu/aweborn/infra/backup/backup-fetch.sh"`. It can only stream `latest.*`. Its line lives in `infra/vps/ci-authorized-keys` (installed by `infra/vps/install-ci-keys.sh`). To rotate: new ed25519 key, replace its line there, push, `git pull` + `sudo ~/aweborn/infra/vps/install-ci-keys.sh` on the VPS, `gh secret set VPS_BACKUP_SSH_KEY`.
3. Reuses `TS_OAUTH_CLIENT_ID` / `TS_AUDIENCE` and the `tag:ci` → `tag:server:22` grant.

GitHub disables scheduled workflows after 60 days without repo activity. If commits ever pause that long, re-enable it under Actions → Backup.

## Insights service

What the game's telemetry says about the game, for the company's agents: do people stay, do they come back, how did it run on their device. Private: none of it is in this repository, and the service has no public route. Fields, tables and the pipeline: [docs/telemetry](./docs/telemetry/README.md).

| Piece | What | Where |
|-------|------|-------|
| CronJob `insights-build`, hourly at :17 UTC | `server/sync-service/src/insights-db.ts` in the sync-service image: reads the :07 snapshot (`latest.db.gz`), rebuilds the insights database with the player and session ids left behind, keeps each day's report and headline numbers | `/var/lib/aweborn/insights/insights.db` on the VPS |
| Deployment `insights-service` | `insights-server.ts`, same image: read-only answers from that file | Port 1240 on the VPS, a hostPort. Tailnet only |
| Deployment `gpu-operator` (2026-12-29) | `server/genai-service/src/operator-server.ts`, the genai image: Alex's page for trying models on the GPU box ([server/gpu-worker/README.md](./server/gpu-worker/README.md#the-operators-page)) | Port 1241 on the VPS, a hostPort. Tailnet only; keeps nothing |

Both are in `infra/k3s/sync-service-deployment.yaml`, so a sync-service deploy rolls them. Their pods are labelled `app=insights-service`; the deploy script's health check does not look at them, so they can never roll the game back.

```bash
curl -s http://aweborn-vps:1240/health          # from a device on the Tailnet: when it was built, is it stale
curl -s http://aweborn-vps:1240/report          # the latest report
ops/tools/staff-insights report                 # the same, as the agents read it
sudo k3s kubectl -n aweborn get cronjob,jobs,pods -l app=insights-service     # on the VPS
sudo k3s kubectl -n aweborn create job --from=cronjob/insights-build insights-now   # build now
```

**Why it is private.** Port 1240 is not among the ports `infra/cloudformation-vps.yml` opens (80 and 443), and Caddy has no route to it. Keep it that way. Check from outside the Tailnet after any firewall change: `curl -m 5 http://sync.aweborn.org:1240/health` must time out.

**Who can reach it.** Alex's own devices, by the Tailnet policy's rule for members, and the agents' server (`tag:ops`), by a grant of its own. **Added 2026-12-23** in the Tailscale admin console (Access controls → JSON editor); the policy's tests passed on save:

```jsonc
// grants: the agents' server may ask the insights service questions, and reach nothing else on the game server
{ "src": ["tag:ops"], "dst": ["tag:server"], "ip": ["tcp:1240"] },
// tests
{ "src": "tag:ops", "accept": ["tag:server:1240"], "deny": ["tag:server:22", "tag:server:443", "tag:server:3002"] },
{ "src": "tag:ci",  "deny": ["tag:server:1240"] },
```

It is the only grant with `tag:ops` as a source. Checked 2026-12-23: the service answers `/health` from Alex's Mac over the Tailnet. Not yet run from the operations server itself (the browser SSH console asked for Alex's Google sign-in): `ops/tools/staff-insights health` there is the check.

**Not backed up.** The sessions in the insights database are rebuilt from the game's database every hour, so they need no backup. The history of daily reports and headline numbers exists only in that file: a rebuilt VPS starts that history again from the day it is rebuilt.

**A second private port, 1242, is the facts reader (1241 is the operator page's; two pods cannot hold one host port, which stopped two rollouts on 2027-01-01)** (2026-12-29): the facts of a flagged file or a reported account, for the chief of staff's report sheet. It is in the sync-service pod itself, off until `REPORT_FACTS_TOKEN` is in `aweborn-secrets`, and the Tailnet policy does not let anything reach it yet. What it is and how to switch it on: [docs/operations/report-facts.md](./docs/operations/report-facts.md). The check from outside is the same: `curl -m 5 http://sync.aweborn.org:1241/health` must time out.

## Player identity

Anonymous-first player identity (Phase 08 I1), served by **Better Auth inside sync-service** at `https://sync.aweborn.org/api/auth/*`.

- **Boot:** the client (`src/lib/player.ts`) reuses its session or silently calls `signIn.anonymous()`, then opens the universe socket. On the upgrade the server reads the session cookie (trusted origins only) and tags the socket with the player's `playerId`. World `creator` is always set by the server (client value ignored).
- **IDs:** `playerId` (UUID, public: presence + `creator`) is our own column on Better Auth's `user` table. Better Auth's `user.id` changes when an anonymous player links a real sign-in; `playerId` is carried over (`onLinkAccount` in `server/sync-service/src/auth.ts`).
- **Data:** tables `user`, `session`, `account`, `verification`, `passkey` live in **`universe.db`**, so the hourly/S3 backups and DR restore cover them. Migrations run automatically at boot.
- **Sessions:** httpOnly cookie on `sync.aweborn.org` (same-site with `aweborn.org`), 1 year, refreshed daily; one per device.
- **Everyone is welcome:** if auth is unreachable (offline, cookies blocked, 5 s timeout) the client plays as a per-tab `guest-…`; guest worlds get `creator = "guest"`.
- **Secret:** `BETTER_AUTH_SECRET` in `aweborn-secrets`. **Keep a copy in the keys folder.** Losing it, or replacing it by hand, signs everyone out, and anonymous players then lose their identity for good. To rotate it safely, run `infra/set-secret.sh rotate-auth`: the old value stays as `BETTER_AUTH_SECRET_PREVIOUS` for a year, and sync-service renews each player's cookie on their next visit. If it's missing, weak, or the `REPLACE_ME` placeholder in production, sync-service still runs but **auth is disabled** (everyone is a guest; `/api/auth/*` returns 503; loud `[auth] ✖` log line).

The source copy is `AWEBORN_BETTER_AUTH_SECRET.txt` in the keys folder (see [CONFIG.md](CONFIG.md)). After a rebuild, restore it with `infra/set-secret.sh push BETTER_AUTH_SECRET`, and check it with `infra/set-secret.sh status`. Set 2026-10-11.

One-off: `server/sync-service/scripts/migrate-legacy-creators.ts` reassigns pre-identity `p-xxxxxx` creators to `"system"` (stop sync-service first; `--dry-run` supported; backs up first).

### Saving a player (sign-in methods)

Every method attaches to the **same** `playerId`. UI: `src/components/PlayerAccount.tsx` ("Save your player" chip under the brand, account panel, and a gentle nudge after the first world created or ~10 min of play, at most once a day; rules in `src/lib/onramp.ts`). The client asks `GET /api/auth/methods` which buttons to show.

- **Passkeys** (`@better-auth/passkey`): on by default, nothing to configure. RP ID `aweborn.org` (override `PASSKEY_RP_ID`), so passkeys belong to the site players see even though auth runs on `sync.aweborn.org`. Adding one to an anonymous player flips `isAnonymous` to false (same user row). Signing in with one from an anonymous device switches to the saved player.
- **Google**: shown only when `GOOGLE_CLIENT_ID` + `GOOGLE_CLIENT_SECRET` exist in `aweborn-secrets` (both `optional` in the deployment). Anonymous players `signIn.social` (a new Google account becomes this player; an existing one switches to it); saved players `linkSocial`.
- **Email** (`emailOTP` plugin + email & password): a **6-digit code**, not a magic link. A link signs in whichever browser opens the mail, which breaks "save on this device" across devices; a link that binds the requesting device enables login hijacking. Codes last 10 min, 5 attempts, stored hashed. Password is an optional secondary path (min 10 chars, HIBP-checked, verification required; signing up with a taken email sends the owner a notice instead of revealing it). Shown only when SES creds (`AWS_ACCESS_KEY_ID`/`AWS_SECRET_ACCESS_KEY`, both `optional`) exist in `aweborn-secrets`. Mail goes out from `Aweborn <hello@aweborn.org>` (`server/sync-service/src/email.ts`), and replies reach a real person (hello@ is forwarded). Never use a no-reply address. Local dev prints mail to the console; `DEV_FIXED_OTP=424242` pins the code (ignored in prod). The new user inherits the anonymous player's `playerId` in `user.create.before`, because `/sign-up/email` with required verification returns no session.
- **Freshness:** Better Auth's built-in "session < 1 day" check is off (`freshAge: 0`) because anonymous players can never re-authenticate. Our `hooks.before` enforces it for saved players only on sensitive routes (add/delete passkey, link/unlink, change email, delete user).

**Google setup (once):** Google Cloud Console → APIs & Services → OAuth consent screen (External; app name Aweborn; support email; authorized domain `aweborn.org`; scopes: `openid`, `email`, `profile`; publish to Production) → Credentials → Create credentials → OAuth client ID → **Web application**:

- Authorized JavaScript origins: `https://aweborn.org`
- Authorized redirect URIs: `https://sync.aweborn.org/api/auth/callback/google` (and for local dev `http://localhost:1299/api/auth/callback/google`)

Then download the client JSON and run `infra/set-secret.sh google ~/Downloads/client_secret_….json` from your Mac. Delete the JSON afterwards.

**SES sender key (once, or to rotate):** `infra/set-secret.sh ses`. It creates a key for the `aweborn-mail-sender` IAM user (mail stack, send-as `hello@aweborn.org` only), stores it, restarts sync-service, then deletes the old keys.

## Infrastructure stacks

The repo is the source of truth for AWS. Everything runs in Aweborn's own account `285037497167` (moved from Alex's personal account Nov 21 to Dec 1, 2026; record: [docs/aws-move.md](docs/aws-move.md)). Stacks made during the move were created with `ManageDnsRecords=false` (website, assets, VPS) or `ManageSharedRecords=false` (mail): their DNS records are kept by hand in the zone, and a plain `aws cloudformation deploy` keeps those settings. Every stack maps to one template:

| Stack | Template | Notes |
|-------|----------|-------|
| `aweborn-website` | `infra/cloudformation.yml` | S3, CloudFront, ACM, Route53, Stripe Lambda + API. `StripeSecretKey` is NoEcho |
| `aweborn-vps` | `infra/cloudformation-vps.yml` | Lightsail VPS. **Check for replacement before any apply**: a replaced instance loses the hostPath world DB. `TailscaleOAuthSecret` is NoEcho (set it only with `infra/set-stack-key.sh tailscale`). `ImdsHardening` custom resource (+ Lambda/role) keeps IMDS v2-only |
| `aweborn-backups` | `infra/cloudformation-backups.yml` | Backup bucket + put-only role for the scheduled workflow; a put-only user for the operations server; the alarm `aweborn-ops-backup-missing`, which emails through `aweborn-mail-alerts` when that server has reported no successful backup for 26 hours. Apply with `infra/apply-stack.sh aweborn-backups` |
| `aweborn-assets` | `infra/cloudformation-assets.yml` | Asset library bucket + CDN (assets.aweborn.org) |
| `aweborn-redirect` | `infra/cloudformation-redirect.yml` | aweborn.com → aweborn.org (301 from a CloudFront Function; its own zone and certificate). Set up with `infra/setup-aweborn-com.sh`. Not in the automatic check |
| `aweborn-ci` | `infra/cloudformation-ci.yml` | The roles GitHub's workflows use: the site deploy, the read-only role for the infra check below, and (applied 2026-12-28) the role for the apply step below. Apply with `infra/apply-stack.sh aweborn-ci` (previews, asks once, refuses a replacement) |
| `aweborn-mail` | `infra/cloudformation-mail.yml` | SES domain identity for aweborn.org (DKIM + SPF + DMARC `p=none` records in Route53, plus a custom MAIL FROM `mail.aweborn.org` so SPF aligns too). Inbound forwarding of `hello@` and `privacy@aweborn.org` → private inbox, plus-tagged per address (`you+aweborn-hello@…`, `you+aweborn-privacy@…`, so Gmail can filter): S3 raw copy kept 30 days → Lambda rewrites From to `forwarder@aweborn.org`, original sender as Reply-To. `ForwardTo` is a deploy parameter kept out of the repo (`ForwardTo="$(cat ~/keys/AWEBORN_MAIL_FORWARD_TO.txt)"`). Add addresses via `Recipients`. IAM user `aweborn-mail-sender` sends sign-in codes (key created out-of-band, see Saving a player). Deploy needs `CAPABILITY_NAMED_IAM`. **After first deploy:** `aws ses set-active-receipt-rule-set --rule-set-name aweborn-inbound`. SES production access granted 2026-10-12 (50k/day, 14/s) |
| `aweborn-staff` | `infra/cloudformation-staff.yml` | One entry per agent role: a mailbox `<role>@aweborn.org` (inbound kept in S3, copy forwarded to Alex) and an IAM user under `/staff/` that can send only as that address and only to the role's allowed recipients. Deploy with `infra/deploy-staff.sh`; keys with `infra/set-staff-key.sh <role>`. [docs/operations/staff-mail.md](docs/operations/staff-mail.md) |
| `aweborn-ops` | `infra/cloudformation-ops.yml` | The operations server: a Lightsail instance for Paperclip and the agents, no public ports, joins the Tailnet as `tag:ops`. Created once with `infra/create-ops.sh` (reads the OAuth secret from `~/keys`). **Replacing the instance loses Paperclip's database** (stack policy blocks it; nightly dump in Drive). See [docs/operations/paperclip-to-aws.md](docs/operations/paperclip-to-aws.md) |
| `aweborn-ops-test` | same template | Exists only while `infra/test-ops-rebuild.sh` runs: a throwaway copy of the operations server for the rebuild drill. If it is still there, the drill was interrupted, or it was run with `KEEP=fail` and did not pass; delete it with `infra/test-ops-rebuild.sh --delete` |
| `aweborn-gpu` | `infra/cloudformation-gpu.yml` | **Not created yet (2026-12-27). The GPU limit is granted** (8 vCPUs, AWS case 179807678500807, approved 2026-12-24, as the 2026-12-27 mail digest reports it; not read from the account), so creating it is Alex's choice now: [what is left and what it costs](server/gpu-worker/README.md#before-the-box-is-created-alex-or-a-session-at-his-word). One EC2 machine with a graphics card for Aweborn's own models, stopped unless a player is in a world; joins the Tailnet as `tag:gpu`; a private bucket for the weights; a user that may only start that machine; a daily stop as a backstop. Create with `infra/create-gpu.sh`. Changing `ImageId` replaces the machine (it holds nothing that cannot be fetched again). Not in the automatic check until it exists. What runs on it: [server/gpu-worker](server/gpu-worker/README.md) |

**Automatic, read-only check** (`.github/workflows/infra.yml`, runs `infra/cfn-preview.sh`):
- On every push to `main` that touches a template, it validates each template and previews a change set (repo vs deployed). The change sets are deleted, never executed. (The apply step further down has its own role and is the only thing that executes one.)
- Mondays (and on demand), it also detects **drift**: edits made in the console or CLI behind CloudFormation's back.
- For `aweborn-vps` it also checks the live IMDS setting is `required` / hop limit 1 (🛑 otherwise; fix by bumping `ImdsHardening.Revision` and applying).
- ✅ in sync → pass. 🟡 undeployed in-place changes → pass with a warning. 🛑 a pending **replacement/removal**, or drift → **fail** (GitHub emails you). ❌ invalid → fail.
- Its role is explicitly denied `ExecuteChangeSet` / `UpdateStack` / `DeleteStack`, object reads, and Lambda config reads. So drift on the Lambdas (Stripe, IMDS hardener) is not checked.
- **What drift detection can and cannot see (2026-12-22).** The role sees all eight stacks and reads the settings of every `aweborn-` bucket. Until the evening of 2026-12-22 it could not read IAM users, SES, SNS, CloudWatch alarms or the assets CORS policy, so drift on those went unchecked: most of `aweborn-mail` and `aweborn-staff`. Alex chose to widen it ("1. yes"); the template now grants exactly what CloudFormation's reader of each of those resource types needs, on `aweborn-` users and topics. Applied by Alex on 2026-12-22 at about 19:20 Eastern; the run that followed (51207149270) found everything in sync and read the backups, mail and assets stacks in full, the Lambda functions aside. It still could not read the five staff users, because their path `/staff/` is part of their ARN and the first version of the statement left it out. That was fixed in the template and applied by Alex at about 20:08 the same evening; the run after it (51215581501) found all eight stacks in sync and read the staff users. Only the six Lambda functions stay unchecked, by design. With it the role can read the staff users' send policies (the `BoardRecipients` addresses), the receipt rules and the address the alert topic emails; the report prints property paths, never values. When something cannot be read the report says "Partial check" and names the resources. A bucket whose settings the role cannot read shows up as drift with every setting "removed": that is a missing permission in `infra/cloudformation-ci.yml`, not a change to the bucket (seen on mail, staff and assets that day; first clean run with drift detection: 51193622357). NoEcho values are never printed (CloudFormation shows them as `****`, verified in stack events and drift records 2026-10-11).

**A pull request shows what it would change, and a merge applies maintenance (Alex, 2026-12-28; in force since that day, see "First real runs" below).** Alex: *"I would really like you to be able to test all this and deploy if it's maintenance related. The things I don't want you to do are add resources that cost money"*, and *"test before merge is great idea"*.

- **On a pull request** that changes a template, the job `preview` runs the same read-only preview against the pull request's templates and puts the report in a comment on the pull request, with a line per stack saying what the apply step would do after a merge. It runs `main`'s copy of the scripts and takes only the template files from the pull request (as they would be after the merge), so a pull request's code never runs with AWS credentials. The read-only role trusts pull requests of this repository for that (`GitHubPullRequestSubject` in `infra/cloudformation-ci.yml`); a pull request from a fork gets no AWS token from GitHub.
- **After a merge** that changes a template, the job `apply` runs `infra/cfn-apply.sh` for `aweborn-website`, `aweborn-mail` and `aweborn-staff`. For each it makes a change set, has `infra/cfn-classify.mjs` read it, and executes that same change set only when **every** change is a Modify, in place, of a Lambda function that already exists, or a row that only follows such a function. A following row is a resource that holds the function's address (an API integration, a mail receipt rule): CloudFormation lists it, the receipt rules as "replacement: Conditional", because it does not know the address is unchanged until the function is updated, and a function changed in place keeps its address. It is let through only when the change set says every detail of it is "Dynamic" and caused by the name or the Arn of a function that this same change set changes in place; a row with any change of its own holds (added 2026-12-28, after the real change sets of [End dates](#end-dates) showed that every runtime change has such rows; Alex: *"you should update the PR with the feedback"*). Anything else and nothing is applied for that stack; the job summary says why (a resource added, removed, replaced, one that may be replaced, a resource of another type, a changed deletion policy). `aweborn-vps` is never applied, and neither are `aweborn-ci` (it holds the roles themselves) and `aweborn-ops`. The read-only check then runs as before and reports what is still not deployed.
- **What holds it to that.** CloudFormation makes each change with the apply role's own permissions (`InfraApplyRole`, `aweborn-github-infra-apply`). That role can execute a change set on those three stacks and update their four functions; it has no action that creates or deletes a resource and none that writes IAM, so a change set that adds something fails on AWS's side and rolls back, whatever a script decided. The workflow also pins `infra/cfn-apply.sh` and `infra/cfn-classify.mjs` by checksum: the engineering agent can change files under `infra/` but not a workflow file, so a change to either script stops the apply job until Alex has read it and updated the pin (`sha256sum infra/cfn-apply.sh infra/cfn-classify.mjs`).
- **What to know.** The role can read and update the two Stripe functions, and with that their environment, the Stripe key included; updating a function cannot be had without it. A template merged to `main` that changes a function's code is applied by this step: that is the reach Alex gave, and it is the same reach a merged change to the game server's code already has. Only Lambda functions to start with, because a change in place to an IAM role or a bucket policy can widen access. To add a type: its update permissions in the role, the type in `APPLY_TYPES`, the new pin.
- **Tests, without AWS:** `node --test infra/test/*.test.mjs` (the rule against written-out change sets, and the apply script against a stand-in for the `aws` command). The change sets in `infra/test/change-sets/` were written by hand from AWS's description of the call, not recorded from the account.
- **Not checked (2026-12-28): nothing here has run on AWS or on GitHub.** The engineering agent has no way into either. Not seen: the subject GitHub puts in a pull request's token (the default in the template follows the form of the `main` one), whether the Lambda permissions in the role are enough for a real update (they are the registry schema's list, less what our functions do not use), the workflow file itself, and that none of the three stacks has a service role attached (with one, CloudFormation would make the changes as that role and the apply role's limits would not be the limit; none of the repository's scripts passes one. To see: `aws cloudformation describe-stacks --query 'Stacks[].[StackName,RoleARN]' --output text`).

How it was put in force (done 2026-12-28, by Claude sessions of Alex's with his sign-in):

```bash
AWS_PROFILE=aweborn infra/apply-stack.sh aweborn-ci    # expect: InfraApplyRole added, InfraPreviewRole's trust policy modified, nothing else
gh variable set AWS_INFRA_APPLY_ROLE_ARN -R aweborn/aweborn.org \
  --body "$(aws cloudformation describe-stacks --stack-name aweborn-ci --query "Stacks[0].Outputs[?OutputKey=='ApplyRoleArn'].OutputValue" --output text)"
# .github/workflows/infra.yml is already in place (2026-12-28, by a Claude session of Alex's, from pull request #33's description)
```

**First real runs (2026-12-28).** Alex: *"please apply instead of waiting on the next push"*, so the job was started by hand (`gh workflow run infra.yml -f apply=true`). The rule let all three stacks through on their real change sets (the functions' `Runtime` in place, the two integrations in place, the six receipt rules "Conditional"). What failed was the apply role, three times, each on a read CloudFormation makes while executing; each time the stack rolled back and nothing was left changed. Run 52386131624: `iam:GetRole` on the functions' roles (website, staff) and `route53:GetHostedZone` (mail, a template parameter of that type). Run 52390015533: mail and staff applied; website denied `apigateway:GET` (the output `ApiEndpoint`). Run 52392416903: website denied reading the CloudFront distribution's `DomainName` (an output). Run 52399400888: website applied, all jobs green. The three read-only additions are in `InfraApplyRole`, each approved by Alex before it was applied. No receipt rule was replaced and both integrations kept their ids. **For a new stack or a new output:** every attribute a template's Outputs look up needs its read permission in the role, or the update rolls back after changing the functions (the two Stripe functions were on Node.js 24 and back three times, about 12 seconds each). Checked afterwards: all four functions `nodejs24.x`, Active; a mail to `hello@` forwarded; a mail from an allowed sender to `chief-of-staff@` logged `accepted`; the checkout answered the 50-cent request with its minimum error and the webhook answered a junk body with `bad signature`. Not seen yet: a real gift recorded as `recorded pi_…` in the webhook's log.

**Everything else is applied by hand, deliberately:**
```bash
infra/cfn-preview.sh aweborn-website            # 1. read exactly what will change (same report as CI)
aws cloudformation deploy --stack-name aweborn-website \
  --template-file infra/cloudformation.yml --capabilities CAPABILITY_NAMED_IAM
# 2. No --parameter-overrides: deploy keeps every current parameter value,
#    including the Stripe key. Only pass a parameter you mean to change.
```
Fix drift by putting the live value into the template (then apply), or by reverting the manual change. Don't leave drift in place.

## End dates

Things a provider will switch off, and what of ours depends on them. Add a row when a notice arrives; strike it through when the last step is done. The notices below came in the mail digest of 2026-12-27 (Gmail label "aweborn"); the rows quote that digest, nobody opened the mails. Lambda's dates were also read on [AWS's runtime page](https://docs.aws.amazon.com/lambda/latest/dg/lambda-runtimes.html) on 2026-12-27.

| What ends | When | What of ours | State |
|---|---|---|---|
| Lambda **Node.js 20** | Unsupported since **2026-04-30** (already past) | `aweborn-stripe-checkout` and `aweborn-stripe-webhook`, stack `aweborn-website` (`infra/cloudformation.yml`): the donation and card-order money path | Template says `nodejs24.x` since 2026-12-27, merged 2026-12-28 (pull request #30). **Applied 2026-12-28** by the apply step (run 52399400888); both functions on `nodejs24.x` |
| Lambda **Node.js 22** | Support ends **2027-05-30**. AWS's page: no new functions on it from 2027-07-29, no updates to existing ones from 2027-08-31 | The mail forwarder (`Forwarder`, stack `aweborn-mail`) and the staff mail gate (`InboundGate`, stack `aweborn-staff`) | Template says `nodejs24.x` since 2026-12-27. **Applied 2026-12-28** by the apply step (run 52390015533) |
| Lightsail **Ubuntu 22.04** blueprint | Removed **2027-05-31**. Running instances keep running; new ones need 24.04 | The game server: `BlueprintId: ubuntu_22_04` in `infra/cloudformation-vps.yml`. After that day a rebuild ([Rebuilding the VPS](#rebuilding-the-vps--tailnet-auto-join), `infra/rebuild-vps.sh`, `infra/recover.sh`) cannot create its instance, and neither can `infra/test-dr-restore.sh`, `infra/test-tailscale-join.sh` or `scripts/loadtest/throwaway-vps.sh`. The operations server is already on 24.04 | **Open, Alex's** (the `aweborn-vps` stack). The template is unchanged on purpose: changing that line replaces the instance. Steps below |
| ~~Meshy **API v1**~~ | Stops **2027-03-15** | ~~The genai service's 3D models, rigs and animation clips~~ | **Done 2026-12-22**: every call is on v2 (`server/genai-service/src/meshy.ts`; its test fails if a v1 route is called). Same key |

Node.js 24 is supported on Lambda until 2028-04-30 (Node.js 26 until 2029-04-30). 24 was chosen because the four functions' code could be run on it before the change: it is the Node on the operations server.

**Applying the Lambda runtimes (Alex; read the preview first).** What the preview really shows was seen on 2026-12-28, in the infra check that ran when the change was merged (run 52371877355). It is more than the `Runtime` lines, which corrects what this section said on 2026-12-27 ("Runtime … nothing else"):

| Stack | Functions (in place, `Replacement: False`) | Also listed |
|---|---|---|
| `aweborn-website` 🟡 | `StripeCheckoutFunction`, `StripeWebhookFunction`: `Runtime` | `PaymentApiIntegration`, `StripeWebhookIntegration`: `IntegrationUri`, in place |
| `aweborn-mail` 🛑 | `Forwarder`: `Runtime` | `ForwardRule` (SES receipt rule): `Rule`, replacement "Conditional" |
| `aweborn-staff` 🛑 | `InboundGate`: `Runtime` | The five `…Inbound` receipt rules: `Rule`, replacement "Conditional" |

- The "also listed" resources point at a function's address. CloudFormation lists them because it will not know that address is unchanged until it has updated the function; a runtime change does not change a function's address, so they are expected to stay as they are. That is the reading of the report, not something seen: nobody has applied these yet.
- **The infra check on `main` stays red (🛑) until `aweborn-mail` and `aweborn-staff` are applied**, because it counts "Conditional" as a replacement. Nothing is broken by that; it is the check saying these are waiting.
- A receipt rule that were replaced would be made again from the template, with a short gap in which mail to that address is not handled. So apply mail and staff at a quiet hour and send the test mails straight after.

```bash
infra/cfn-preview.sh aweborn-website     # expect the rows above
aws cloudformation deploy --stack-name aweborn-website --template-file infra/cloudformation.yml --capabilities CAPABILITY_NAMED_IAM
infra/cfn-preview.sh aweborn-mail        # expect the rows above; then deploy it the way the stacks table says (ForwardTo stays as it is)
infra/deploy-staff.sh                    # expect the rows above
```

Then check each one, without moving money:

- Checkout: `curl -s -X POST "$(aws cloudformation describe-stacks --stack-name aweborn-website --query "Stacks[0].Outputs[?OutputKey=='ApiEndpoint'].OutputValue" --output text)/create-payment-intent" -H 'content-type: application/json' -d '{"amount":50}'` answers `{"error":"Minimum donation is $1.00"}`.
- Webhook: the same address with `/stripe-webhook` and any body answers `bad signature` (400). The next real gift shows as `recorded pi_…` in the function's log.
- Mail: a message to `hello@aweborn.org` arrives in the private inbox; a message from an allowed sender to a staff address is accepted (`accepted` in the gate's log).
- To go back: put the old `Runtime` line back and deploy again. AWS may refuse to set a runtime it no longer supports, so do the website stack at a quiet hour and check it straight away.

**Moving the game server to Ubuntu 24.04 (Alex; before 2027-05-31, sooner is safer because a rebuild is the recovery path):**

1. `BLUEPRINT=ubuntu_24_04 infra/test-tailscale-join.sh` (a nano box for about 10 minutes, cents): does the first part of the bootstrap work on 24.04?
2. `BLUEPRINT=ubuntu_24_04 infra/test-dr-restore.sh` (a small box for about 30 minutes, cents): the whole bootstrap, k3s, every service and a restore, on 24.04. Fix in the template's UserData whatever it trips on. Neither test touches `aweborn-vps`.
3. Change `BlueprintId` in `infra/cloudformation-vps.yml` to `ubuntu_24_04`. The three scripts above read that line, so they follow. The infra check will then report a pending replacement (🛑) until step 4 is done; that is expected.
4. Rebuild as in [Rebuild (replace the instance)](#rebuild-replace-the-instance): about 10 minutes without sync and gen-AI, the backup taken first.

Not tried: nobody has booted the game server's bootstrap on 24.04 (2026-12-27).

## Rebuilding the VPS / Tailnet auto-join

> **Start with `infra/recover.sh`** (`--check` first). It runs the steps below in order from `~/keys` + the repo, and also recreates missing stacks after a bigger loss. The manual steps stay documented here for when you need to go step by step.

A server built from `infra/cloudformation-vps.yml` joins the Tailnet **by itself** on first boot, as a persistent `tag:server` node named `TailnetHostname` (default `aweborn-vps`, which is what CI and SSH target). That name is separate from the Lightsail `InstanceName`. It uses the Tailscale OAuth client secret stored in the stack (NoEcho `TailscaleOAuthSecret`). After joining, the bootstrap deletes every on-disk copy of the user-data. The stack's `ImdsHardening` resource makes IMDS v2-only with hop limit 1 seconds after the instance exists, so pods can't read the user-data either. An empty or invalid secret aborts the bootstrap loudly (`/var/log/aweborn-bootstrap.log`). The bootstrap also installs the restricted CI keys, k3s, and deploys every service (with placeholder secrets).

**Why persistent, not ephemeral:** an ephemeral node is deleted once it's been offline a while. After a long outage the server couldn't rejoin, because the secret is scrubbed from the box, and CI deploys + backups would be locked out. Persistent nodes also keep their name and Tailnet IP. Test nodes (`infra/test-tailscale-join.sh`) *are* ephemeral, so they clean themselves up.

**Nothing on the disk is relied on** (by design, no disk snapshots). The world DB is copied off-box by `backup.yml` (scheduled hourly at :37, but GitHub's scheduler really runs it every ~3–5 h, measured 2026-10-21), so losing the box can cost **up to ~5 h** of world edits until that's fixed (README → Open Design Questions). Every key comes from `~/keys` (see CONFIG.md); LLM calls go through `OPENROUTER_API_KEY`.

### If the VPS is unhealthy
1. Lightsail console → `aweborn-vps` → **Reboot**; if that doesn't help, **Stop** then **Start** (moves it to new hardware; disk and static IP stay). Tailscale, k3s and the pods all come back by themselves.
2. Check `https://sync.aweborn.org/health`, `https://api.aweborn.org/health`, `tailscale ping aweborn-vps`. No Tailnet? Use the Lightsail browser SSH console.
3. Still broken (won't boot, disk/OS damaged)? Rebuild.

### Rebuild (replace the instance)
The website (S3/CloudFront) stays up throughout; sync and gen-AI are down until the new box is ready.
1. *(Optional, ~10 min)* Prove the join still works: `infra/test-tailscale-join.sh`.
2. If the old box still runs, take a fresh off-box backup: `gh workflow run backup.yml`, and **wait until it passes** (`gh run watch`). It reaches the box over the Tailnet, so do it **before** step 3; after the node is deleted it fails. `rebuild-vps.sh` shows the newest backup's age and makes you type `lose-data` if it's 2 h or older. genai's data no longer needs carrying (2026-11-10): every model, picture and sound is in S3 and served by the CDN, and genai uploads its Library catalogue `jobs.db` to `archive/backups/jobs.db.gz` every hour (30 days of versions). *(Optional, for the very latest catalogue: `infra/genai-carry.sh save`.)*
3. **Delete the old `aweborn-vps` node** in the Tailscale admin console (Machines). Otherwise the new box joins as `aweborn-vps-1` and CI can't find it.
4. `infra/rebuild-vps.sh aweborn-vps-2` (any new name; add a bundle to resize too, e.g. `infra/rebuild-vps.sh aweborn-vps-3 medium_3_0` for 4 GB, since Lightsail can't resize in place; CloudFormation can't replace a named resource under the same name). It previews the plan, refuses anything except replacing `VPSInstance` (+ its IMDS custom resource), shows the latest S3 backup, and asks you to type the old name. Then it applies with the one-update `infra/cloudformation-vps.rebuild-policy.json` (the static IP stays protected, so the IP and DNS don't change). CloudFormation creates the new instance, moves the static IP, then **deletes the old instance and its disk**.
5. Wait for the bootstrap (~10–15 min). Watch it from the Lightsail browser console: `sudo tail -f /var/log/aweborn-bootstrap.log`.

**After the box is up:**
6. **Update the pinned host key.** CI pins the box's ed25519 host key in the repo variable `VPS_KNOWN_HOST` (read by `deploy.yml` + `backup.yml`; admin-only, changes are in the audit log). After a rebuild it still holds the old key, so CI fails closed until it's updated (correct behaviour; never switch to trust-on-first-use). `infra/restore-from-s3.sh` (step 8) takes the new key from the Lightsail API (AWS-authenticated, not a network scan) and sets the variable after you answer `y`. No commit needed. By hand: `gh variable set VPS_KNOWN_HOST -R aweborn/aweborn.org --body 'aweborn-vps ssh-ed25519 AAAA...'`. To trust the new box on your Mac: `ssh-keygen -R aweborn-vps && gh variable get VPS_KNOWN_HOST -R aweborn/aweborn.org >> ~/.ssh/known_hosts`.
7. The restricted CI keys (deploy + backup) were installed by the bootstrap from `infra/vps/ci-authorized-keys`. Check with `sudo ~/aweborn/infra/vps/install-ci-keys.sh --check`.
8. Set the real k8s secrets from your Mac with `infra/set-secret.sh` ([CONFIG.md](CONFIG.md) lists them). **`BETTER_AUTH_SECRET` must be the same value as before** (from the keys folder: `infra/set-secret.sh push all`), or every player is signed out and anonymous players lose their identity (see [Player identity](#player-identity)). Restore the world DB: `infra/restore-from-s3.sh` on your Mac (see [Backups](#backups)). It also does step 6 (sets the host key pin variable). Run it in a real terminal: it asks three things (pin y/N, type `restore`, the on-box y/N). Without a terminal, piped answers don't reach the on-box y/N; run that step on the box instead: `echo y | ~/aweborn/infra/backup/restore-sync-db.sh ~/restore/<file>`. **Check it really worked:** `sudo cat /var/lib/aweborn/backups/sync/latest.json` after the next snapshot (or a manual `sync-backup` job) should show the backup's world count, not `"worlds": 0`.
9. Restore genai's catalogue: `infra/restore-genai-db.sh` (latest hourly snapshot; `--list` for older ones). Or, if you carried it in step 2, `infra/genai-carry.sh restore ~/restore/genai-data-<ts>.tgz`.
10. Verify: both `/health` endpoints, `infra/cfn-preview.sh aweborn-vps` (in sync, IMDS hardened), `gh workflow run backup.yml` passes.

**Done for real on prod 2026-11-10** (`aweborn-vps-2` → `aweborn-vps-3`, resize to `medium_3_0` 4 GB). **Two mistakes, now guarded:** (1) the old Tailnet node was deleted *before* the pre-rebuild `backup.yml`, so that run failed (`Could not resolve hostname aweborn-vps`) and the rebuild went ahead on the 19:07 UTC backup. Edits from 19:07 to 00:23 UTC were lost (no disk snapshots). (2) The world DB restore (`printf 'y\nrestore\n' | restore-from-s3.sh`) never installed anything: the on-box y/N read end of input and `set -e` exited with no message. The box ran on an empty DB until 02:07 UTC (one owner noticed their saved account was gone), and its empty snapshot became S3's newest backup. It was restored on 2026-11-11 at 02:07 UTC from `sync/2026/11/universe-20261110T190702Z.db.gz` (5 worlds, 78 players; the empty DB is kept in `sync-data/pre-restore-20261111T020739Z/`), then `backup.yml` was re-run. The scripts now fail loudly on an unanswered prompt, `restore-from-s3.sh` won't pick a newest backup under half the size of the one before, and `rebuild-vps.sh` warns about stale backups. Steps as run: old Tailnet node deleted, `echo aweborn-vps-2 | infra/rebuild-vps.sh aweborn-vps-3 medium_3_0`, `restore-from-s3.sh` (pin; DB silently skipped, see above), `set-secret.sh push all`, `restore-genai-db.sh` **right after the secrets** (genai uploads its own backup 2 min after start, so restore before that), then deploy + `backup.yml`. On a fresh box `backup.yml` fails until the first on-box snapshot exists: `sudo k3s kubectl -n aweborn create job --from=cronjob/sync-backup sync-backup-manual-$(date +%s)`.

**Rehearsed on prod 2026-10-11** (`aweborn-vps` → `aweborn-vps-2`, ~10 min of sync/gen-AI downtime): pre-rebuild snapshot + `backup.yml`, old node deleted in Machines, `rebuild-vps.sh`, `restore-from-s3.sh` (pin updated from the Lightsail API, restored DB fingerprint == backup), Caddy got real certs on the first try, pin committed, `backup.yml` + Deploy green, `cfn-preview.sh` in sync. Before that, `infra/test-dr-restore.sh` **passed 2026-10-11** on a throwaway box (re-run it after bootstrap/deploy changes). Earlier note, kept for history: the rebuild path was first dry-run against the live stack (preview + refusal, answered "no"); `restore-from-s3.sh` was run against the live box up to the final prompt (download, API host keys, pin check, copy, `--check`; answered "no"); the join was tested on throwaway instances.

**Rotate the OAuth secret** (yearly, or at once if user-data or the stack parameters might have leaked): Tailscale admin → Settings → OAuth clients → create a new client (Auth Keys write, `tag:server`), run `infra/set-stack-key.sh tailscale` with it, then revoke the old client. Running servers are unaffected (they use their node keys, not the secret).

**If the secret leaks**, the holder can add `tag:server` nodes, and nothing else. Those nodes can't reach any device (no grants from `tag:server`), and CI won't talk to an impostor because the host key is pinned. Rotate as above and delete any unknown `tag:server` nodes.

## Future Roadmap

The roadmap for multiplayer/mesh networking has been moved to [ROADMAP.md](ROADMAP.md).

For the actionable, phased implementation plan (with session protocol for picking up where you left off), see [phases/README.md](./phases/README.md).
