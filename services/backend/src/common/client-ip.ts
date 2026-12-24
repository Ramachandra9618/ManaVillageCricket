import type { NextFunction, Request, Response } from 'express';
import { timingSafeEqual } from 'crypto';
import { isIP } from 'net';

export const CLIENT_IP_HEADER = 'x-mvc-client-ip';
export const BFF_SECRET_HEADER = 'x-mvc-bff-secret';

/**
 * The website's server (BFF) calls the API for every visitor, so without help the API would see one IP for
 * everyone and rate-limit them together. A request carrying the shared secret may state the visitor's IP, which
 * then becomes req.ip for rate limiting and the audit log. Without the right secret the header is ignored.
 */
export function trustBffClientIp(secret: string) {
  const expected = Buffer.from(secret);
  return (req: Request, _res: Response, next: NextFunction) => {
    const given = req.headers[BFF_SECRET_HEADER];
    const ip = req.headers[CLIENT_IP_HEADER];
    if (typeof given === 'string' && typeof ip === 'string' && isIP(ip)) {
      const g = Buffer.from(given);
      if (g.length === expected.length && timingSafeEqual(g, expected)) {
        Object.defineProperty(req, 'ip', { value: ip, configurable: true });
      }
    }
    next();
  };
}
