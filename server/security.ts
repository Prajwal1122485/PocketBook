import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';

const SCRYPT_KEYLEN = 64;
const SCRYPT_COST = 16384;
const SCRYPT_BLOCK_SIZE = 8;
const SCRYPT_PARALLEL = 1;

export function hashPassword(password: string): { hash: string; salt: string } {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, SCRYPT_KEYLEN, {
    N: SCRYPT_COST,
    r: SCRYPT_BLOCK_SIZE,
    p: SCRYPT_PARALLEL,
  });
  return { hash: derived.toString('hex'), salt };
}

export function verifyPassword(password: string, expectedHash: string, salt: string): boolean {
  const derived = crypto.scryptSync(password, salt, SCRYPT_KEYLEN, {
    N: SCRYPT_COST,
    r: SCRYPT_BLOCK_SIZE,
    p: SCRYPT_PARALLEL,
  });
  const expectedBuf = Buffer.from(expectedHash, 'hex');
  if (derived.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(derived, expectedBuf);
}

export function createSessionToken(): { rawToken: string; tokenHash: string } {
  const rawToken = crypto.randomBytes(32).toString('base64url');
  const tokenHash = hashToken(rawToken);
  return { rawToken, tokenHash };
}

export function hashToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function createId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(12).toString('hex')}`;
}

export function evaluatePasswordStrength(password: string): {
  score: number;
  label: string;
  valid: boolean;
  reasons: string[];
} {
  const reasons: string[] = [];
  let score = 0;
  if (password.length >= 8) score += 1;
  else reasons.push('At least 8 characters');
  if (password.length >= 12) score += 1;
  if (/[a-z]/.test(password) && /[A-Z]/.test(password)) score += 1;
  else reasons.push('Mix of uppercase and lowercase letters');
  if (/\d/.test(password)) score += 1;
  else reasons.push('At least one number');
  if (/[^A-Za-z0-9]/.test(password)) score += 1;
  else reasons.push('At least one symbol (e.g. ! @ # $)');

  const labels = ['Very weak', 'Weak', 'Fair', 'Good', 'Strong', 'Very strong'];
  return {
    score,
    label: labels[Math.min(score, labels.length - 1)],
    valid: password.length >= 8 && score >= 2,
    reasons,
  };
}

// Lightweight in-memory rate limiter for auth routes (brute-force protection)
interface RateBucket {
  count: number;
  firstAt: number;
  blockedUntil: number;
}

const buckets = new Map<string, RateBucket>();

export function checkAuthRateLimit(key: string, maxAttempts = 10, windowMs = 15 * 60 * 1000): {
  allowed: boolean;
  retryAfterSeconds: number;
} {
  const now = Date.now();
  const bucket = buckets.get(key);
  if (!bucket || now - bucket.firstAt > windowMs) {
    buckets.set(key, { count: 1, firstAt: now, blockedUntil: 0 });
    return { allowed: true, retryAfterSeconds: 0 };
  }
  if (bucket.blockedUntil > now) {
    return {
      allowed: false,
      retryAfterSeconds: Math.ceil((bucket.blockedUntil - now) / 1000),
    };
  }
  bucket.count += 1;
  if (bucket.count > maxAttempts) {
    const extra = Math.min(bucket.count - maxAttempts, 5);
    bucket.blockedUntil = now + extra * 60 * 1000;
    return {
      allowed: false,
      retryAfterSeconds: Math.ceil((bucket.blockedUntil - now) / 1000),
    };
  }
  return { allowed: true, retryAfterSeconds: 0 };
}

export function resetAuthRateLimit(key: string): void {
  buckets.delete(key);
}

// Periodic cleanup so memory never grows unbounded
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of buckets.entries()) {
    if (now - v.firstAt > 30 * 60 * 1000 && v.blockedUntil < now) {
      buckets.delete(k);
    }
  }
}, 10 * 60 * 1000).unref();

export function securityHeaders(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader(
    'Content-Security-Policy',
    [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com data:",
      "img-src 'self' data: blob:",
      "connect-src 'self'",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join('; '),
  );
  next();
}

// CSRF guard: require custom header on state-changing API calls
export function csrfGuard(req: Request, res: Response, next: NextFunction): void {
  const safeMethods = new Set(['GET', 'HEAD', 'OPTIONS']);
  if (safeMethods.has(req.method)) return next();

  const xRequestedWith = req.get('x-requested-with');
  if (xRequestedWith !== 'Pocketbook') {
    res.status(403).json({ error: 'Security check failed: missing request verification header.' });
    return;
  }

  const origin = req.get('origin');
  if (origin) {
    try {
      const originHost = new URL(origin).host;
      const reqHost = req.get('host');
      const allowedDev = originHost === 'localhost:5173' || originHost === '127.0.0.1:5173';
      if (originHost !== reqHost && !allowedDev) {
        res.status(403).json({ error: 'Cross-origin request blocked.' });
        return;
      }
    } catch {
      res.status(403).json({ error: 'Invalid origin header.' });
      return;
    }
  }
  next();
}

export function csvEscape(value: string | number | null | undefined): string {
  const str = String(value ?? '');
  // Guard against spreadsheet formula injection
  const neutralized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${neutralized.replaceAll('"', '""')}"`;
}

export function getClientIp(req: Request): string {
  const raw = req.socket?.remoteAddress || 'unknown';
  return raw.replace('::ffff:', '');
}
