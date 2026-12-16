import crypto from 'crypto';
import { Db } from '../../db/connection';
import { verifyPin } from '../../db/seed';
import { AppError } from '../../errors';
import { AuthUser, UserRole } from '../../types';
import { recordAudit } from '../audit/audit.service';

export const SESSION_COOKIE_NAME = 'qd_session';
const SESSION_TTL_HOURS = 12;

interface UserRow {
  id: string;
  username: string;
  display_name: string;
  role: UserRole;
  pin_hash: string;
}

export function loginWithPin(
  db: Db,
  params: { username?: string; pin: string }
): { user: AuthUser; sessionId: string; expiresAt: string } {
  const pin = params.pin.trim();
  if (!/^\d{4,8}$/.test(pin)) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid username or PIN');
  }

  let matchedUser: UserRow | undefined;

  if (params.username && params.username.trim().length > 0) {
    const u = db
      .prepare('SELECT id, username, display_name, role, pin_hash FROM users WHERE LOWER(username) = LOWER(?)')
      .get(params.username.trim()) as UserRow | undefined;
    if (u && verifyPin(pin, u.pin_hash)) {
      matchedUser = u;
    }
  } else {
    const allUsers = db
      .prepare('SELECT id, username, display_name, role, pin_hash FROM users')
      .all() as UserRow[];
    for (const u of allUsers) {
      if (verifyPin(pin, u.pin_hash)) {
        matchedUser = u;
        break;
      }
    }
  }

  if (!matchedUser) {
    recordAudit(db, {
      actor: { id: null, display_name: params.username ?? 'UNKNOWN', role: 'anonymous' },
      action: 'LOGIN_FAILED',
      entityType: 'auth',
      entityId: params.username ?? 'PIN_LOGIN',
      reason: 'Invalid credentials',
    });
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid username or PIN');
  }

  const sessionId = crypto.randomBytes(32).toString('hex');
  const now = new Date();
  const expiresAt = new Date(now.getTime() + SESSION_TTL_HOURS * 60 * 60 * 1000).toISOString();

  db.prepare(`
    INSERT INTO sessions (session_id, user_id, created_at, expires_at, revoked_at)
    VALUES (?, ?, ?, ?, NULL)
  `).run(sessionId, matchedUser.id, now.toISOString(), expiresAt);

  const authUser: AuthUser = {
    id: matchedUser.id,
    username: matchedUser.username,
    display_name: matchedUser.display_name,
    role: matchedUser.role,
  };

  recordAudit(db, {
    actor: authUser,
    action: 'USER_LOGIN',
    entityType: 'user',
    entityId: authUser.id,
    reason: 'PIN login succeeded',
  });

  return { user: authUser, sessionId, expiresAt };
}

export function getUserBySession(db: Db, sessionId: string | undefined): AuthUser | null {
  if (!sessionId) return null;
  const nowIso = new Date().toISOString();
  const row = db
    .prepare(`
      SELECT u.id, u.username, u.display_name, u.role
      FROM sessions s
      JOIN users u ON u.id = s.user_id
      WHERE s.session_id = ?
        AND s.revoked_at IS NULL
        AND s.expires_at > ?
    `)
    .get(sessionId, nowIso) as AuthUser | undefined;

  return row ?? null;
}

export function revokeSession(db: Db, sessionId: string | undefined, actor?: AuthUser | null): void {
  if (!sessionId) return;
  const now = new Date().toISOString();
  db.prepare(`UPDATE sessions SET revoked_at = ? WHERE session_id = ?`).run(now, sessionId);
  if (actor) {
    recordAudit(db, {
      actor,
      action: 'USER_LOGOUT',
      entityType: 'user',
      entityId: actor.id,
    });
  }
}

export function listPublicUsers(db: Db) {
  return db
    .prepare('SELECT id, username, display_name, role FROM users ORDER BY id ASC')
    .all() as AuthUser[];
}
