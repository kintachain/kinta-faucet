/** A sliding-window request limiter keyed by client IP. */
export interface RateLimiter {
  /** Records a request; returns false if the key is over its limit. */
  hit(key: string, now: number): boolean
}

export function createRateLimiter(limit: number, windowMs: number): RateLimiter {
  const hits = new Map<string, number[]>()
  let lastSweep = 0

  return {
    hit(key, now) {
      // Drop idle keys now and then so the map cannot grow without bound.
      if (now - lastSweep > windowMs) {
        for (const [entry, times] of hits) {
          if (times.every((at) => at <= now - windowMs)) hits.delete(entry)
        }
        lastSweep = now
      }
      const recent = (hits.get(key) ?? []).filter((at) => at > now - windowMs)
      if (recent.length >= limit) {
        hits.set(key, recent)
        return false
      }
      hits.set(key, [...recent, now])
      return true
    },
  }
}
