import crypto from 'crypto';
import { Db } from '../../db/connection';
import { AuthUser } from '../../types';

export interface AuditInput {
  actor?: AuthUser | { id: string | null; display_name: string; role: string } | null;
  action: string;
  entityType: string;
  entityId: string;
  reason?: string | null;
  metadata?: Record<string, unknown> | null;
  timestamp?: string;
}

export function recordAudit(db: Db, input: AuditInput): string {
  const auditId = `AUD-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
  const now = input.timestamp ?? new Date().toISOString();
  const actorId = input.actor?.id ?? null;
  const actorName = input.actor?.display_name ?? 'SYSTEM';
  const actorRole = input.actor?.role ?? 'system';

  db.prepare(`
    INSERT INTO audit_logs (
      audit_id, actor_id, actor_name, actor_role, action,
      entity_type, entity_id, reason, metadata_json, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    auditId,
    actorId,
    actorName,
    actorRole,
    input.action,
    input.entityType,
    input.entityId,
    input.reason ?? null,
    input.metadata ? JSON.stringify(input.metadata) : null,
    now
  );

  return auditId;
}

export function listAuditLogs(db: Db, limit = 100, entityId?: string) {
  if (entityId) {
    return db
      .prepare(
        `SELECT * FROM audit_logs WHERE entity_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?`
      )
      .all(entityId, limit);
  }
  return db
    .prepare(`SELECT * FROM audit_logs ORDER BY created_at DESC, rowid DESC LIMIT ?`)
    .all(limit);
}
