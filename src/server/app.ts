import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { NextFunction, Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import { z } from 'zod';
import { AppConfig } from './config';
import { Db } from './db/connection';
import { AppError } from './errors';
import { listAuditLogs } from './modules/audit/audit.service';
import { createAuthMiddleware } from './modules/auth/auth.middleware';
import {
  listPublicUsers,
  loginWithPin,
  revokeSession,
  SESSION_COOKIE_NAME,
} from './modules/auth/auth.service';
import {
  getContainmentEventById,
  listContainmentEvents,
  recordContainmentSort,
  releaseLot,
} from './modules/containment/containment.service';
import { getDashboardSummary } from './modules/dashboard/dashboard.service';
import { evaluateDispatchEligibility } from './modules/dispatch/dispatch.service';
import {
  confirmSuspiciousInspection,
  createInspection,
  getInspectionById,
  listLotInspections,
  voidInspection,
} from './modules/inspections/inspections.service';
import { getRootInventorySummary, splitLot } from './modules/inventory/inventory.service';
import {
  createProductionLot,
  getLotDetail,
  getLotGenealogy,
  listLots,
} from './modules/lots/lots.service';
import { completeRework } from './modules/rework/rework.service';
import { formatUmToMm, listPartSpecs } from './modules/specifications/classification.service';

const loginSchema = z.object({
  username: z.string().trim().min(1).max(64).optional(),
  pin: z.string().trim().regex(/^\d{4,8}$/, 'PIN must be 4 to 8 digits'),
});

const createLotSchema = z.object({
  lot_id: z.string().trim().min(3).max(40).regex(/^[A-Za-z0-9_-]+$/),
  part_number: z.string().trim().min(2).max(40),
  machine_id: z.string().trim().min(1).max(30),
  quantity: z.number().int().positive().max(100000),
});

const createInspectionSchema = z.object({
  lot_id: z.string().trim().min(1),
  measurement: z.union([z.string().trim().min(1), z.number().finite()]),
  inspection_type: z.enum(['HOURLY', 'FINAL', 'REWORK']).optional(),
  sample_number: z.number().int().positive().optional(),
  corrects_inspection_id: z.string().trim().min(1).optional(),
  inspected_at: z.string().trim().min(1).optional(),
});

const reasonSchema = z.object({
  reason: z.string().trim().min(3, 'Reason must be at least 3 characters').max(500),
});

const splitLotSchema = z.object({
  good_quantity: z.number().int().min(0).default(0),
  rework_quantity: z.number().int().min(0).default(0),
  scrap_quantity: z.number().int().min(0).default(0),
  notes: z.string().trim().max(500).optional(),
});

const reworkCompleteSchema = z.object({
  measurement: z.union([z.string().trim().min(1), z.number().finite()]),
  notes: z.string().trim().max(500).optional(),
});

const containmentSortSchema = z.object({
  containment_id: z.string().trim().min(1).optional(),
  good_quantity: z.number().int().min(0).default(0),
  rework_quantity: z.number().int().min(0).default(0),
  scrap_quantity: z.number().int().min(0).default(0),
  notes: z.string().trim().max(500).optional(),
});

const releaseLotSchema = z.object({
  notes: z.string().trim().max(500).optional(),
  packed_verified: z.boolean().optional(),
});

function parseBody<T>(schema: z.ZodType<T, z.ZodTypeDef, unknown>, body: unknown): T {
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Invalid request payload', {
      issues: parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    });
  }
  return parsed.data;
}

export function createApp(db: Db, config: AppConfig) {
  const app = express();
  const { requireAuth, requireRole, requireDispatchApiKey } = createAuthMiddleware(db, config);

  app.set('trust proxy', 1);
  app.use(
    cors({
      origin: true,
      credentials: true,
    })
  );
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  // --- Health ---
  app.get('/health', (_req, res) => {
    try {
      db.prepare('SELECT 1').get();
      res.json({
        status: 'ok',
        service: 'quality-inspection-scrap-containment-desk',
        timestamp: new Date().toISOString(),
      });
    } catch {
      res.status(503).json({
        status: 'error',
        service: 'quality-inspection-scrap-containment-desk',
        timestamp: new Date().toISOString(),
      });
    }
  });

  // --- Auth ---
  app.get('/auth/demo-users', (_req, res) => {
    res.json({ users: listPublicUsers(db) });
  });

  app.post('/auth/login', (req, res, next) => {
    try {
      const body = parseBody(loginSchema, req.body);
      const result = loginWithPin(db, body);
      res.cookie(SESSION_COOKIE_NAME, result.sessionId, {
        httpOnly: true,
        sameSite: 'lax',
        secure: config.cookieSecure,
        maxAge: 12 * 60 * 60 * 1000,
        path: '/',
      });
      res.json({
        user: result.user,
        expires_at: result.expiresAt,
      });
    } catch (err) {
      next(err);
    }
  });

  app.post('/auth/logout', requireAuth, (req, res, next) => {
    try {
      const sessionId = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
      revokeSession(db, sessionId, req.user);
      res.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  app.get('/auth/me', requireAuth, (req, res) => {
    res.json({ user: req.user });
  });

  // --- Part Specifications ---
  app.get('/parts', requireAuth, (_req, res) => {
    const specs = listPartSpecs(db).map((s) => ({
      ...s,
      target_mm: s.target_um !== null ? formatUmToMm(s.target_um) : null,
      tolerance_mm: s.tolerance_um !== null ? formatUmToMm(s.tolerance_um) : null,
      pass_min_mm: formatUmToMm(s.pass_min_um),
      pass_max_mm: formatUmToMm(s.pass_max_um),
      rework_min_mm: s.rework_min_um !== null ? formatUmToMm(s.rework_min_um) : null,
      rework_max_mm: s.rework_max_um !== null ? formatUmToMm(s.rework_max_um) : null,
      plausible_min_mm: formatUmToMm(s.plausible_min_um),
      plausible_max_mm: formatUmToMm(s.plausible_max_um),
    }));
    res.json({ parts: specs });
  });

  // --- Dashboard & Audit ---
  app.get('/dashboard/summary', requireAuth, (_req, res) => {
    res.json(getDashboardSummary(db));
  });

  app.get('/audit', requireAuth, (req, res) => {
    const limit = Math.min(Math.max(Number(req.query.limit ?? 100) || 100, 1), 500);
    const entityId = typeof req.query.entity_id === 'string' ? req.query.entity_id : undefined;
    res.json({ logs: listAuditLogs(db, limit, entityId) });
  });

  // --- Lots ---
  app.get('/lots', requireAuth, (req, res) => {
    const lots = listLots(db, {
      search: typeof req.query.search === 'string' ? req.query.search : undefined,
      status: typeof req.query.status === 'string' ? req.query.status : undefined,
      partNumber: typeof req.query.part_number === 'string' ? req.query.part_number : undefined,
      bucket: typeof req.query.bucket === 'string' ? req.query.bucket : undefined,
    });
    res.json({ lots });
  });

  app.post('/lots', requireAuth, requireRole('production_lead', 'quality_head'), (req, res, next) => {
    try {
      const body = parseBody(createLotSchema, req.body);
      const lot = createProductionLot(db, {
        lotId: body.lot_id,
        partNumber: body.part_number,
        machineId: body.machine_id,
        quantity: body.quantity,
        actor: req.user!,
      });
      res.status(201).json({ lot });
    } catch (err) {
      next(err);
    }
  });

  app.get('/lots/:id', requireAuth, (req, res, next) => {
    try {
      res.json(getLotDetail(db, String(req.params.id)));
    } catch (err) {
      next(err);
    }
  });

  app.get('/lots/:id/genealogy', requireAuth, (req, res, next) => {
    try {
      res.json(getLotGenealogy(db, String(req.params.id)));
    } catch (err) {
      next(err);
    }
  });

  app.get('/lots/:id/inventory', requireAuth, (req, res, next) => {
    try {
      const detail = getLotDetail(db, String(req.params.id));
      res.json({
        lot_id: detail.lot.lot_id,
        root_lot_id: detail.lot.root_lot_id,
        inventory: getRootInventorySummary(db, detail.lot.root_lot_id),
      });
    } catch (err) {
      next(err);
    }
  });

  app.post('/lots/:id/split', requireAuth, requireRole('inspector', 'quality_head'), (req, res, next) => {
    try {
      const body = parseBody(splitLotSchema, req.body);
      const result = splitLot(db, {
        parentLotId: String(req.params.id),
        goodQuantity: body.good_quantity,
        reworkQuantity: body.rework_quantity,
        scrapQuantity: body.scrap_quantity,
        notes: body.notes,
        actor: req.user!,
      });
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  app.post('/lots/:id/rework/complete', requireAuth, requireRole('inspector', 'quality_head'), (req, res, next) => {
    try {
      const body = parseBody(reworkCompleteSchema, req.body);
      const result = completeRework(db, {
        lotId: String(req.params.id),
        measurement: body.measurement,
        notes: body.notes,
        actor: req.user!,
      });
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // --- Inspections ---
  app.post('/inspections', requireAuth, requireRole('inspector', 'quality_head'), (req, res, next) => {
    try {
      const body = parseBody(createInspectionSchema, req.body);
      const result = createInspection(db, {
        lotId: body.lot_id,
        measurement: body.measurement,
        inspectionType: body.inspection_type,
        sampleNumber: body.sample_number,
        correctsInspectionId: body.corrects_inspection_id,
        inspectedAt: body.inspected_at,
        actor: req.user!,
      });
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  app.get('/inspections/:id', requireAuth, (req, res, next) => {
    try {
      res.json({ inspection: getInspectionById(db, String(req.params.id)) });
    } catch (err) {
      next(err);
    }
  });

  app.get('/lots/:id/inspections', requireAuth, (req, res, next) => {
    try {
      res.json({ inspections: listLotInspections(db, String(req.params.id)) });
    } catch (err) {
      next(err);
    }
  });

  app.post('/inspections/:id/void', requireAuth, requireRole('inspector', 'quality_head'), (req, res, next) => {
    try {
      const body = parseBody(reasonSchema, req.body);
      const inspection = voidInspection(db, {
        inspectionId: String(req.params.id),
        reason: body.reason,
        actor: req.user!,
      });
      res.json({ inspection });
    } catch (err) {
      next(err);
    }
  });

  app.post('/inspections/:id/confirm', requireAuth, requireRole('inspector', 'quality_head'), (req, res, next) => {
    try {
      const body = parseBody(reasonSchema, req.body);
      const result = confirmSuspiciousInspection(db, {
        inspectionId: String(req.params.id),
        reason: body.reason,
        actor: req.user!,
      });
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // --- Containment & Release ---
  app.get('/containment', requireAuth, (req, res) => {
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    res.json({ containment_events: listContainmentEvents(db, status) });
  });

  app.get('/containment/:id', requireAuth, (req, res, next) => {
    try {
      res.json({ containment: getContainmentEventById(db, String(req.params.id)) });
    } catch (err) {
      next(err);
    }
  });

  app.post(
    '/lots/:id/containment-sort',
    requireAuth,
    requireRole('inspector', 'quality_head'),
    (req, res, next) => {
      try {
        const body = parseBody(containmentSortSchema, req.body);
        const containment = recordContainmentSort(db, {
          lotId: String(req.params.id),
          containmentId: body.containment_id,
          goodQuantity: body.good_quantity,
          reworkQuantity: body.rework_quantity,
          scrapQuantity: body.scrap_quantity,
          notes: body.notes,
          actor: req.user!,
        });
        res.status(201).json({ containment });
      } catch (err) {
        next(err);
      }
    }
  );

  // Release approval strictly restricted to quality_head (both pre-quarantine and post-containment)
  app.post('/lots/:id/release', requireAuth, requireRole('quality_head'), (req, res, next) => {
    try {
      const body = parseBody(releaseLotSchema, req.body ?? {});
      const result = releaseLot(db, {
        lotId: String(req.params.id),
        notes: body.notes,
        packedVerified: body.packed_verified,
        actor: req.user!,
      });
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // --- Dispatch Authorization ---
  // 1) Official Dispatch Gate PC endpoint (API key protected, read-only, fail-closed)
  app.all('/dispatch/check/:lot_id', requireDispatchApiKey, (req, res) => {
    const { statusCode, payload } = evaluateDispatchEligibility(
      db,
      String(req.params.lot_id),
      'DISPATCH_SCANNER',
      null
    );
    res.status(statusCode).json(payload);
  });

  // 2) Internal authenticated UI verification endpoint (uses exact same fail-closed service without exposing API key)
  app.get('/dispatch/internal/check/:lot_id', requireAuth, (req, res) => {
    const { statusCode, payload } = evaluateDispatchEligibility(
      db,
      String(req.params.lot_id),
      'INTERNAL_USER',
      req.user?.id ?? null
    );
    res.status(statusCode).json(payload);
  });

  // --- Static Frontend Serving (Production / Single-Origin port 8080) ---
  const clientDistDir = path.resolve(process.cwd(), 'dist', 'client');
  if (fs.existsSync(clientDistDir)) {
    app.use(express.static(clientDistDir));
    app.get('/', (_req, res) => {
      res.sendFile(path.join(clientDistDir, 'index.html'));
    });
  }

  // --- 404 Handler ---
  app.use((req, res) => {
    res.status(404).json({
      error: 'NOT_FOUND',
      message: `Route ${req.method} ${req.path} not found`,
    });
  });

  // --- Centralized Safe Error Handler (never leaks stack traces or secrets) ---
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof AppError) {
      return res.status(err.statusCode).json({
        error: err.code,
        message: err.message,
        ...(err.details ? { details: err.details } : {}),
      });
    }

    if (err instanceof SyntaxError && 'body' in err) {
      return res.status(400).json({
        error: 'INVALID_JSON',
        message: 'Malformed JSON request body',
      });
    }

    return res.status(500).json({
      error: 'INTERNAL_SERVER_ERROR',
      message: 'An unexpected server error occurred',
    });
  });

  return app;
}
