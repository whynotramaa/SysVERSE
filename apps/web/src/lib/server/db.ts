import 'server-only';
import { getDb } from '@syssim/db';

export const db = () => getDb();
export const appUrl = () => (process.env.APP_URL ?? 'http://localhost:3000').replace(/\/$/, '');
export const isDev = process.env.NODE_ENV !== 'production';
