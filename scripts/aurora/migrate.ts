import { openPool } from '../exec/db.ts';
import { applyAuroraMigrations } from '../../packages/db/src/aurora/migrations.ts';
const p = openPool(1); try { console.log(await applyAuroraMigrations(p)); } finally { await p.end(); }
