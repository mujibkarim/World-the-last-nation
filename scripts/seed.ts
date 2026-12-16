// Creates the database (if needed), runs migrations and seeds all 195 countries.
import { openDb } from '../src/db.ts';
import { config } from '../src/config.ts';
import { seed } from '../src/seed/seed.ts';
const db = openDb(config.dbPath);
console.log('Seeded:', seed(db));
db.close();
