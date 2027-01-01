/**
 * The session report (Alex, 2026-12-23: "a really good starting baseline is just retention …
 * fps data … how long players stay in the game over a session").
 *
 * One report describes one opening of the game on one device, from page load until the tab
 * is closed or hidden for good. The client sends it again every so often with the numbers so
 * far, so a tab that dies still leaves a row; the server keeps the latest per `sid`.
 *
 * It holds how the session went, never what the player did in detail: how long the page was
 * visible, how long the first load took, how smooth the frames were, how far through the first
 * minute the player got. No positions, no text, no names. The device is described coarsely
 * (screen size, touch or not, core count) so a slow phone can be told from a slow build.
 *
 * `cleanSessionReport` is the only way a report enters the server: every field is optional,
 * clamped and typed, unknown fields are dropped. Read by server/sync-service/src/play-sessions.ts,
 * written by src/lib/sessionTelemetry.ts. The fields are described for people in
 * docs/telemetry/README.md, and for players on the Privacy page.
 */
import { GUIDES, GUIDE_TOOLS, type GuideTool } from "./guides.js";

export const SESSION_REPORT_VERSION = 1;

/**
 * How a session started: one of our ads on Google (its link carried a click code; this says so
 * and never holds the code), a world link (every card is one), or the plain address.
 */
export type SessionEntry = "ad" | "world-link" | "direct";
/** The 3D scene: it drew, the device has no WebGL, or it crashed into the fallback. */
export type SessionGl = "ok" | "none" | "crashed";
/** The first-time controls guide: still showing, finished by doing, closed with ×, or done on an earlier visit. */
export type OnboardingState = "showing" | "completed" | "dismissed" | "before";

export interface SessionReport {
  v: number;
  /** Random per page load. Not a player or device id. */
  sid: string;
  /** The build of the game that ran (short commit), so one version can be compared with the next. */
  build: string;
  /** Which visit this is on this browser, counted from 1. */
  visit: number;
  entry: SessionEntry;
  /** Opened from the home screen as an installed app. */
  standalone: boolean;
  /** A scripted browser (our own checks). Left out of every report. */
  automated: boolean;
  device: {
    touch: boolean;
    /** Viewport in CSS pixels. */
    vw: number;
    vh: number;
    dpr: number;
    /** `navigator.hardwareConcurrency`; 0 = unknown. */
    cores: number;
    /** `navigator.deviceMemory` in GB (Chrome only); 0 = unknown. */
    memory: number;
  };
  /** Milliseconds. Milestones are measured from the start of the page load; null = not reached. */
  ms: {
    /** Time the page was visible. */
    visible: number;
    /** First byte of the page. */
    ttfb: number | null;
    /** The app's first render. */
    app: number | null;
    /** The loading screen gone: the 3D scene is up. */
    scene: number | null;
    /** The first touch, click or key. */
    input: number | null;
    /** The star first moved a real distance from where it started. */
    move: number | null;
    /** First time inside a world. */
    world: number | null;
  };
  frames: {
    /** Frames counted while visible. */
    n: number;
    /** Median and 95th-percentile frame time (ms). 16.7 = 60 a second. */
    p50: number | null;
    p95: number | null;
    /** Share of frames slower than 50 ms (under 20 a second), 0–1. */
    slow: number | null;
    /** Freezes longer than a quarter second. */
    stalls: number;
    /** The same for the first ten seconds after the scene came up. */
    first: { n: number; p50: number | null; slow: number | null };
  };
  quality: {
    /** 'auto', or the fixed tier the player chose (0–3). */
    setting: "auto" | 0 | 1 | 2 | 3;
    /** The tier in use at the time of the report. */
    tier: number;
    /** Times Auto stepped down because frames were slow. */
    declines: number;
  };
  /** Median round trip to the game server (ms); null = no answer yet. */
  rtt: number | null;
  onboarding: {
    /** Steps of the controls guide got through: 0–3. */
    step: number;
    state: OnboardingState;
  };
  /** Worlds entered this session. */
  /**
   * How far through the required tutorial this session got (Phase 11, Q13): 0 = no tutorial
   * seen, 1 to 7 = the step reached (walk, sprint, jump, the gate, a block, the door, flying),
   * 8 = finished. `shared/firstlight.ts` → `stepNumber`.
   */
  tutorial: number;
  /**
   * How far through each making tool's guide this session got (Phase 11; `shared/guides.ts` →
   * `guideNumber`): 0 = not in hand this session, then the step's place in its guide from 1,
   * and one more than the last step once the tool has been used.
   */
  guides: Record<GuideTool, number>;
  worlds: number;
  gl: SessionGl;
}

const num = (v: unknown, lo: number, hi: number, digits = 0): number | null => {
  if (typeof v !== "number" || !Number.isFinite(v)) return null;
  const f = 10 ** digits;
  return Math.round(Math.min(hi, Math.max(lo, v)) * f) / f;
};
const int = (v: unknown, lo: number, hi: number, fallback = 0): number => num(v, lo, hi) ?? fallback;
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const oneOf = <T extends string>(v: unknown, allowed: readonly T[], fallback: T): T => (allowed.includes(v as T) ? (v as T) : fallback);

/** A day: nothing in a session is longer. */
const MAX_MS = 24 * 3600_000;
/** Milestones later than this are not a first load any more. */
const MAX_MILESTONE_MS = 3600_000;
const SID = /^[0-9a-f-]{16,40}$/;
const BUILD = /^[0-9a-zA-Z._-]{1,24}$/;

/** A report as the server will keep it, or null if it is not one. Never throws. */
export function cleanSessionReport(raw: unknown): SessionReport | null {
  const r = obj(raw);
  if (typeof r.sid !== "string" || !SID.test(r.sid)) return null;
  const device = obj(r.device);
  const ms = obj(r.ms);
  const frames = obj(r.frames);
  const first = obj(frames.first);
  const quality = obj(r.quality);
  const onboarding = obj(r.onboarding);
  const guides = obj(r.guides); // a page from before the guides sends none: every guide reads 0
  const milestone = (v: unknown) => num(v, 0, MAX_MILESTONE_MS);
  const setting = quality.setting === "auto" ? "auto" : (num(quality.setting, 0, 3) as 0 | 1 | 2 | 3 | null) ?? "auto";
  return {
    v: SESSION_REPORT_VERSION,
    sid: r.sid,
    build: typeof r.build === "string" && BUILD.test(r.build) ? r.build : "unknown",
    visit: int(r.visit, 1, 100_000, 1),
    entry: oneOf<SessionEntry>(r.entry, ["ad", "world-link", "direct"], "direct"),
    standalone: r.standalone === true,
    automated: r.automated === true,
    device: {
      touch: device.touch === true,
      vw: int(device.vw, 0, 10_000),
      vh: int(device.vh, 0, 10_000),
      dpr: num(device.dpr, 0, 8, 2) ?? 0,
      cores: int(device.cores, 0, 256),
      memory: num(device.memory, 0, 64, 2) ?? 0,
    },
    ms: {
      visible: int(ms.visible, 0, MAX_MS),
      ttfb: milestone(ms.ttfb),
      app: milestone(ms.app),
      scene: milestone(ms.scene),
      input: milestone(ms.input),
      move: milestone(ms.move),
      world: milestone(ms.world),
    },
    frames: {
      n: int(frames.n, 0, 10_000_000),
      p50: num(frames.p50, 0, 1000, 1),
      p95: num(frames.p95, 0, 1000, 1),
      slow: num(frames.slow, 0, 1, 4),
      stalls: int(frames.stalls, 0, 100_000),
      first: { n: int(first.n, 0, 10_000), p50: num(first.p50, 0, 1000, 1), slow: num(first.slow, 0, 1, 4) },
    },
    quality: { setting, tier: int(quality.tier, 0, 3), declines: int(quality.declines, 0, 1000) },
    rtt: num(r.rtt, 0, 10_000),
    onboarding: {
      step: int(onboarding.step, 0, 3),
      state: oneOf<OnboardingState>(onboarding.state, ["showing", "completed", "dismissed", "before"], "showing"),
    },
    tutorial: int(r.tutorial, 0, 8),
    guides: Object.fromEntries(GUIDE_TOOLS.map((t) => [t, int(guides[t], 0, GUIDES[t].length + 1)])) as Record<GuideTool, number>,
    worlds: int(r.worlds, 0, 10_000),
    gl: oneOf<SessionGl>(r.gl, ["ok", "none", "crashed"], "ok"),
  };
}

// ── Frame times ──────────────────────────────────────────────────────

/** Frame times are counted in 1 ms buckets up to this; anything slower shares the last bucket. */
const FRAME_BUCKETS = 251;
/** A gap longer than this is the tab coming back, not a frame. */
export const FRAME_GAP_MS = 2000;
export const SLOW_FRAME_MS = 50;
export const STALL_MS = 250;

/** A running tally of frame times that costs nothing per frame and gives percentiles at the end. */
export class FrameTally {
  private buckets = new Uint32Array(FRAME_BUCKETS);
  n = 0;
  slow = 0;
  stalls = 0;

  add(ms: number): void {
    if (!(ms > 0) || ms > FRAME_GAP_MS) return;
    this.buckets[Math.min(FRAME_BUCKETS - 1, Math.round(ms))]++;
    this.n++;
    if (ms > SLOW_FRAME_MS) this.slow++;
    if (ms > STALL_MS) this.stalls++;
  }

  /** The frame time (ms) that `p` of the frames were at or under; null with no frames. */
  percentile(p: number): number | null {
    if (this.n === 0) return null;
    const want = Math.max(1, Math.ceil(this.n * p));
    let seen = 0;
    for (let i = 0; i < FRAME_BUCKETS; i++) {
      seen += this.buckets[i];
      if (seen >= want) return i;
    }
    return FRAME_BUCKETS - 1;
  }

  slowShare(): number | null {
    return this.n === 0 ? null : this.slow / this.n;
  }
}

/** Coarse system and browser from a User-Agent string: enough to tell iPhones from Android phones from desks. */
export function deviceFamily(ua: string | undefined): { os: string; browser: string } {
  const s = ua ?? "";
  const os = /iPhone|iPad|iPod/.test(s) ? "ios"
    : /Android/.test(s) ? "android"
    : /Macintosh|Mac OS X/.test(s) ? "mac"
    : /Windows/.test(s) ? "windows"
    : /CrOS/.test(s) ? "chromeos"
    : /Linux/.test(s) ? "linux"
    : "other";
  const browser = /Edg\//.test(s) ? "edge"
    : /Firefox\/|FxiOS\//.test(s) ? "firefox"
    : /SamsungBrowser\//.test(s) ? "samsung"
    : /Chrome\/|CriOS\//.test(s) ? "chrome"
    : /Safari\//.test(s) ? "safari"
    : "other";
  return { os, browser };
}
