import crypto from 'crypto';
import { NextFunction, Request, Response } from 'express';
import { AppConfig } from '../../config';
import { Db } from '../../db/connection';
import { AppError } from '../../errors';
import { AuthUser, UserRole } from '../../types';
import { getUserBySession, SESSION_COOKIE_NAME } from './auth.service';

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
      isDispatchScanner?: boolean;
    }
  }
}

export function createAuthMiddleware(db: Db, config: AppConfig) {
  const verifyApiKey = (provided: string | undefined): boolean => {
    if (!provided || !config.dispatchApiKey) return false;
    const a = Buffer.from(provided, 'utf8');
    const b = Buffer.from(config.dispatchApiKey, 'utf8');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  };

  const requireAuth = (req: Request, _res: Response, next: NextFunction) => {
    // Dispatch API key must NEVER grant access to session-protected endpoints
    if (req.headers['x-api-key']) {
      return next(
        new AppError(
          403,
          'DISPATCH_READ_ONLY',
          'Dispatch scanner API key is restricted to GET /dispatch/check/:lot_id'
        )
      );
    }

    const sessionId = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    const user = getUserBySession(db, sessionId);
    if (!user) {
      return next(new AppError(401, 'UNAUTHORIZED', 'Authentication required'));
    }

    req.user = user;
    return next();
  };

  const requireRole = (...allowedRoles: UserRole[]) => {
    return (req: Request, _res: Response, next: NextFunction) => {
      if (!req.user) {
        return next(new AppError(401, 'UNAUTHORIZED', 'Authentication required'));
      }
      if (!allowedRoles.includes(req.user.role)) {
        return next(
          new AppError(
            403,
            'FORBIDDEN',
            `Role '${req.user.role}' is not authorized for this operation. Required: ${allowedRoles.join(', ')}`
          )
        );
      }
      return next();
    };
  };

  const requireDispatchApiKey = (req: Request, res: Response, next: NextFunction) => {
    const headerKey =
      (typeof req.headers['x-api-key'] === 'string' ? req.headers['x-api-key'] : undefined) ??
      (typeof req.headers.authorization === 'string' &&
      req.headers.authorization.startsWith('Bearer ')
        ? req.headers.authorization.slice(7).trim()
        : undefined);

    if (!verifyApiKey(headerKey)) {
      return res.status(401).json({
        lot_id: req.params.lot_id ?? null,
        decision: 'DENY',
        reason: 'Unauthorized: missing or invalid dispatch API key',
        checked_at: new Date().toISOString(),
      });
    }

    if (req.method !== 'GET') {
      return res.status(403).json({
        error: 'DISPATCH_READ_ONLY',
        message: 'Dispatch scanner has read-only access',
      });
    }

    req.isDispatchScanner = true;
    return next();
  };

  return { requireAuth, requireRole, requireDispatchApiKey };
}
