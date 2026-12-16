import { loadConfig } from '../config';
import { openDatabase } from './connection';
import { initializeSchema } from './schema';
import { seedDatabase } from './seed';

const config = loadConfig();
const db = openDatabase(config.databasePath);
initializeSchema(db);
seedDatabase(db);
console.log(`Database initialized and seeded at: ${config.databasePath}`);
db.close();
