import { createApp } from './app';
import { loadConfig } from './config';
import { openDatabase } from './db/connection';
import { initializeSchema } from './db/schema';
import { seedDatabase } from './db/seed';

const config = loadConfig();
const db = openDatabase(config.databasePath);
initializeSchema(db);
seedDatabase(db);

const app = createApp(db, config);

const server = app.listen(config.port, config.host, () => {
  console.log(
    `[Quality Desk] Server running on http://${config.host}:${config.port} (NODE_ENV=${config.nodeEnv})`
  );
  console.log(`[Quality Desk] SQLite DB: ${config.databasePath}`);
});

function shutdown() {
  server.close(() => {
    db.close();
    process.exit(0);
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
