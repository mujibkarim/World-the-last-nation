// Runs one game tick by hand (useful for testing balance). Usage: npm run tick [count]
import { openDb } from '../src/db.ts';
import { config } from '../src/config.ts';
import { seed } from '../src/seed/seed.ts';
import { processTick } from '../src/engine/economy.ts';
const db = openDb(config.dbPath);
seed(db);
const n = Number(process.argv[2] ?? 1);
for (let i = 0; i < n; i++) console.log(processTick(db));
db.close();
