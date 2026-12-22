import type { Request, Response, NextFunction } from 'express';

/**
 * Small in-memory fixed-window rate limiter used for AI and session routes.
 * One instance lives per server process; for multi-instance deployments put a
 * shared limiter (for example at the reverse proxy) in front of the app.
 */

interface Bucket {
  count: number;
  resetAt: number;
}

export interface RateLimitOptions {
  windowMs?: number;
  max?: number;
  /** Name used in error messages and to separate buckets. */
  name: string;
  keyFn?: (req: Request) => string;
}

function defaultKey(req: Request): string {
  const anon = req.headers['x-anonymous-session-id'];
  if (typeof anon === 'string' && anon.trim()) return `anon:${anon.trim()}`;
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return `ip:${forwarded.split(',')[0].trim()}`;
  }
  return `ip:${req.socket.remoteAddress || 'unknown'}`;
}

export function createRateLimiter(options: RateLimitOptions) {
  const windowMs = options.windowMs ?? 60_000;
  const max = Math.max(1, options.max ?? 60);
  const keyFn = options.keyFn ?? defaultKey;
  const buckets = new Map<string, Bucket>();
  let lastSweep = Date.now();

  const limiter = (req: Request, res: Response, next: NextFunction): void => {
    const now = Date.now();
    if (now - lastSweep > windowMs) {
      lastSweep = now;
      for (const [k, b] of buckets) {
        if (b.resetAt <= now) buckets.delete(k);
      }
    }
    const key = `${options.name}:${keyFn(req)}`;
    let bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + windowMs };
      buckets.set(key, bucket);
    }
    bucket.count += 1;
    const remaining = Math.max(0, max - bucket.count);
    res.setHeader('X-RateLimit-Limit', String(max));
    res.setHeader('X-RateLimit-Remaining', String(remaining));
    if (bucket.count > max) {
      const retryAfterSec = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        error: `Too many requests on ${options.name}. Please wait ${retryAfterSec}s and try again.`,
      });
      return;
    }
    next();
  };

  return Object.assign(limiter, {
    /** Test helper: clear all buckets. */
    reset(): void {
      buckets.clear();
    },
  });
}

function envInt(name: string, fallback: number): number {
  const parsed = Number(process.env[name]);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export const aiRateLimit = createRateLimiter({
  name: 'AI',
  windowMs: 60_000,
  max: envInt('RATE_LIMIT_AI_PER_MIN', 30),
});

export const sessionRateLimit = createRateLimiter({
  name: 'sessions',
  windowMs: 60_000,
  max: envInt('RATE_LIMIT_SESSIONS_PER_MIN', 120),
});

export const dataRateLimit = createRateLimiter({
  name: 'data',
  windowMs: 60_000,
  max: envInt('RATE_LIMIT_DATA_PER_MIN', 120),
});
