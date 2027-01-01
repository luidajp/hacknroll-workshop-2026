import type { RateLimiter } from "../../usecase/ports.ts";

// ponytail: in-memory, per process. Move to the DB or Redis for multiple instances.
export function slidingWindowLimiter(limit: number, windowMs: number): RateLimiter {
  const hits = new Map<string, number[]>();
  return {
    allow(key) {
      const now = Date.now();
      const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
      if (recent.length >= limit) return false;
      recent.push(now);
      hits.set(key, recent);
      return true;
    },
  };
}
