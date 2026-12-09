// The daily community vibe check: "bullish or bearish on SOL today?". One vote
// per device per day, a light per-IP cap, counts kept 3 days. Redis when
// configured (same store as the bot), memory otherwise.

import { redis, storeKind } from "./telegram-io.ts";

export type Vote = "bull" | "bear";
const day = (t = Date.now()) => new Date(t).toISOString().slice(0, 10);
const mem = ((globalThis as any).__rpVibe ??= new Map<string, number>()) as Map<string, number>;
const memSeen = ((globalThis as any).__rpVibeSeen ??= new Set<string>()) as Set<string>;

export async function counts(d = day()) {
  if (storeKind() === "memory") return { day: d, bull: mem.get(`${d}:bull`) || 0, bear: mem.get(`${d}:bear`) || 0 };
  const [bull, bear] = (await redis(["HMGET", `riskpilot:vibe:${d}`, "bull", "bear"])) || [];
  return { day: d, bull: Number(bull) || 0, bear: Number(bear) || 0 };
}

/** Records a vote; returns false when this device (or this IP, past 20 votes) already voted today. */
export async function vote(v: Vote, device: string, ip: string): Promise<boolean> {
  const d = day();
  if (storeKind() === "memory") {
    if (memSeen.has(`${d}:${device}`)) return false;
    memSeen.add(`${d}:${device}`);
    mem.set(`${d}:${v}`, (mem.get(`${d}:${v}`) || 0) + 1);
    return true;
  }
  const first = await redis(["SET", `riskpilot:vibe:dev:${d}:${device}`, "1", "NX", "EX", 172800]);
  if (first !== "OK") return false;
  const n = await redis(["INCR", `riskpilot:vibe:ip:${d}:${ip}`]);
  if (n === 1) await redis(["EXPIRE", `riskpilot:vibe:ip:${d}:${ip}`, 172800]);
  if (n > 20) return false;
  await redis(["HINCRBY", `riskpilot:vibe:${d}`, v, 1]);
  await redis(["EXPIRE", `riskpilot:vibe:${d}`, 259200]);
  return true;
}
