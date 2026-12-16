const limiterBuckets = new Set();

function clientKey(req) {
  return req.ip || req.socket.remoteAddress || 'unknown';
}

export function createFailureLimiter({ max = 10, windowMs = 15 * 60 * 1000 } = {}) {
  const buckets = new Map();
  limiterBuckets.add(buckets);

  function get(req) {
    const key = clientKey(req);
    const now = Date.now();
    const current = buckets.get(key);
    if (!current || current.expiresAt <= now) {
      const fresh = { count: 0, expiresAt: now + windowMs };
      buckets.set(key, fresh);
      return fresh;
    }
    return current;
  }

  return {
    blocked(req) {
      return get(req).count >= max;
    },
    failed(req) {
      const current = get(req);
      current.count += 1;
    },
    clear(req) {
      buckets.delete(clientKey(req));
    },
    reset() {
      buckets.clear();
    },
  };
}

export function resetFailureCounters() {
  for (const buckets of limiterBuckets) buckets.clear();
}
