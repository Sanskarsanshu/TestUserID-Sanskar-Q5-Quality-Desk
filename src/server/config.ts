import dotenv from 'dotenv';
import path from 'path';

dotenv.config();

export interface AppConfig {
  port: number;
  host: string;
  nodeEnv: string;
  databasePath: string;
  sessionSecret: string;
  dispatchApiKey: string;
  cookieSecure: boolean;
}

export function loadConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  const port = Number(overrides.port ?? process.env.PORT ?? 8080);
  return {
    port: Number.isFinite(port) && port > 0 ? port : 8080,
    host: overrides.host ?? process.env.HOST ?? '0.0.0.0',
    nodeEnv: overrides.nodeEnv ?? process.env.NODE_ENV ?? 'development',
    databasePath:
      overrides.databasePath ??
      process.env.DATABASE_PATH ??
      path.resolve(process.cwd(), 'data', 'quality-desk.db'),
    sessionSecret:
      overrides.sessionSecret ??
      process.env.SESSION_SECRET ??
      'dev-fallback-session-secret-change-in-prod',
    dispatchApiKey:
      overrides.dispatchApiKey ??
      process.env.DISPATCH_API_KEY ??
      'dev-dispatch-api-key-change-in-prod',
    cookieSecure:
      overrides.cookieSecure ??
      String(process.env.COOKIE_SECURE ?? 'false').toLowerCase() === 'true',
  };
}
