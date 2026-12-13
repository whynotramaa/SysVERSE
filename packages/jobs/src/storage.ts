import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { getDb, blobs, eq } from '@syssim/db';

/**
 * Object storage for replays, audio, PDF reports and large sim series.
 * S3-compatible (S3, R2, MinIO) when S3_BUCKET is set, a local directory when STORAGE_DIR is set,
 * otherwise Postgres, which keeps a serverless deploy down to one database.
 * Keys are content paths like `reports/<id>.pdf`; values come back as `storage://<key>`.
 */
export interface Storage {
  put(key: string, body: Uint8Array | string, contentType: string): Promise<string>;
  get(key: string): Promise<Uint8Array | null>;
}

const safe = (key: string) => {
  if (!/^[a-zA-Z0-9/_.-]+$/.test(key) || key.includes('..')) throw new Error('bad storage key');
  return key;
};

export function localStorage(dir = process.env.STORAGE_DIR ?? path.join(/*turbopackIgnore: true*/ process.cwd(), '.storage')): Storage {
  return {
    async put(key, body) {
      const p = path.join(dir, safe(key));
      await mkdir(path.dirname(p), { recursive: true });
      await writeFile(p, body);
      return 'storage://' + key;
    },
    async get(key) {
      try {
        return new Uint8Array(await readFile(path.join(dir, safe(key))));
      } catch {
        return null;
      }
    },
  };
}

export function s3Storage(bucket: string): Storage {
  const clientP = import('@aws-sdk/client-s3').then((m) => ({
    m,
    c: new m.S3Client({ region: process.env.S3_REGION ?? 'auto', endpoint: process.env.S3_ENDPOINT || undefined, forcePathStyle: !!process.env.S3_ENDPOINT }),
  }));
  return {
    async put(key, body, contentType) {
      const { m, c } = await clientP;
      await c.send(new m.PutObjectCommand({ Bucket: bucket, Key: safe(key), Body: body, ContentType: contentType }));
      return 'storage://' + key;
    },
    async get(key) {
      const { m, c } = await clientP;
      try {
        const r = await c.send(new m.GetObjectCommand({ Bucket: bucket, Key: safe(key) }));
        return r.Body ? new Uint8Array(await r.Body.transformToByteArray()) : null;
      } catch {
        return null;
      }
    },
  };
}

export function dbStorage(): Storage {
  return {
    async put(key, body, contentType) {
      const bytes = typeof body === 'string' ? new TextEncoder().encode(body) : body;
      await getDb()
        .insert(blobs)
        .values({ key: safe(key), contentType, body: bytes })
        .onConflictDoUpdate({ target: blobs.key, set: { body: bytes, contentType } });
      return 'storage://' + key;
    },
    async get(key) {
      const [row] = await getDb().select({ body: blobs.body }).from(blobs).where(eq(blobs.key, safe(key)));
      return row?.body ?? null;
    },
  };
}

let cached: Storage | undefined;
export function getStorage(): Storage {
  return (cached ??= process.env.S3_BUCKET ? s3Storage(process.env.S3_BUCKET) : process.env.STORAGE_DIR ? localStorage() : dbStorage());
}
export const storageKey = (url: string) => (url.startsWith('storage://') ? url.slice('storage://'.length) : null);
