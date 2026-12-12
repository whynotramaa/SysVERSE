import { getDb, closeDb } from '@syssim/db';
import { createCollab } from './server';

const secret = process.env.COLLAB_SECRET;
if (!secret) throw new Error('COLLAB_SECRET is not set (the web app signs collab tokens with it)');
const c = createCollab({
  db: getDb(),
  secret,
  allowedOrigins: (process.env.COLLAB_ALLOWED_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean),
});
const port = Number(process.env.PORT ?? 4001);
c.server.listen(port, () => console.log(`[collab] listening on :${port}`));

const shutdown = async () => {
  await c.close();
  await closeDb();
  process.exit(0);
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
