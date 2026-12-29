/**
 * The month's awake time, and the cap on it (Alex, 2026-12-28: 40 awake hours a month).
 *
 * The box counts its own awake seconds for the calendar month (UTC) in a small
 * file on its disk, so the count survives every sleep. Time the machine was up
 * before the worker started (the boot) is added once per boot. Past the cap the
 * worker refuses work and puts the box to sleep (worker.ts, main.ts).
 *
 * The cap is `monthlyAwakeHours` in ../limits.json. The box reads it at every
 * wake, so changing the number is a push to main.
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

export interface MeterOptions {
  /** Where the count is kept. Unset: in memory only (tests). */
  file?: string;
  capHours: number;
  now?: () => number;
  /** Changes at every boot of the machine (Linux: /proc/sys/kernel/random/boot_id). */
  bootId?: string;
  /** Seconds the machine had been up when the worker started. */
  uptimeSeconds?: number;
  log?: (line: string) => void;
}

interface State { month: string; seconds: number; bootId?: string }

const monthOf = (ms: number): string => new Date(ms).toISOString().slice(0, 7);

export function createMeter(o: MeterOptions) {
  const now = o.now ?? Date.now;
  const log = o.log ?? ((l: string) => console.log(l));
  const capSeconds = o.capHours * 3600;
  let state: State = { month: monthOf(now()), seconds: 0 };
  let warned = false;

  if (o.file) {
    try {
      const s = JSON.parse(readFileSync(o.file, "utf8")) as Partial<State>;
      if (typeof s.month === "string" && typeof s.seconds === "number" && s.seconds >= 0) state = { month: s.month, seconds: s.seconds, bootId: s.bootId };
    } catch { /* first wake: no file yet */ }
  }

  function save(): void {
    if (!o.file) return;
    try {
      mkdirSync(dirname(o.file), { recursive: true });
      writeFileSync(`${o.file}.tmp`, JSON.stringify(state));
      renameSync(`${o.file}.tmp`, o.file);
    } catch (err) {
      if (!warned) log(`[meter] cannot save the awake count to ${o.file}: ${err instanceof Error ? err.message : "error"}. The cap only holds for this wake.`);
      warned = true;
    }
  }

  function roll(): void {
    const m = monthOf(now());
    if (m !== state.month) state = { month: m, seconds: 0, bootId: state.bootId };
  }

  roll();
  if (o.bootId && o.bootId !== state.bootId) {
    state.seconds += Math.max(0, o.uptimeSeconds ?? 0);
    state.bootId = o.bootId;
  }
  let last = now();
  save();

  return {
    /** Adds the time since the last call. Called a few times a minute. */
    tick(): void {
      const t = now();
      const before = state.month;
      roll();
      // In a new month only the time since it began counts.
      if (state.month !== before) last = Math.max(last, Date.parse(`${state.month}-01T00:00:00Z`));
      state.seconds += Math.max(0, (t - last) / 1000);
      last = t;
      save();
    },
    capped: (): boolean => state.seconds >= capSeconds,
    info: () => ({ month: state.month, awakeHours: Math.round((state.seconds / 3600) * 100) / 100, capHours: o.capHours }),
  };
}

export type Meter = ReturnType<typeof createMeter>;
