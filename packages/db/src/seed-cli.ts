import { migrateAndSeed } from './migrate';
import { closeDb } from './index';
await migrateAndSeed();
await closeDb();
console.log('migrated');
