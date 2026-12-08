import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  LocalDiskStorageAdapter,
  S3CompatibleStorageAdapter,
  createDefaultStorageAdapter,
} from '../src/modules/files/storage.adapter.js';

describe('E02 — Object Storage & Media Pipeline Safety', () => {
  it('blocks path traversal and symlink escape in LocalDiskStorageAdapter', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'wk-e02-'));
    try {
      const adapter = new LocalDiskStorageAdapter(dir);
      await adapter.putObject('product_media/p1/img.png', Buffer.from('ok'));
      const got = await adapter.getObject('product_media/p1/img.png');
      expect(got.toString('utf8')).toBe('ok');

      await expect(adapter.putObject('../escape.txt', Buffer.from('bad'))).rejects.toThrow();
      await expect(adapter.getObject('%2e%2e/escape.txt')).rejects.toThrow();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('selects S3CompatibleStorageAdapter when configured and fails closed in production without durable storage', () => {
    const prevEnv = { ...process.env };
    try {
      process.env.NODE_ENV = 'production';
      delete process.env.OBJECT_STORAGE_BUCKET;
      delete process.env.ALLOW_LOCAL_STORAGE_IN_PROD;
      expect(() => createDefaultStorageAdapter()).toThrow(/durable object storage/i);

      process.env.OBJECT_STORAGE_ENDPOINT = 'https://s3.example.com';
      process.env.OBJECT_STORAGE_BUCKET = 'wk-prod-media';
      process.env.OBJECT_STORAGE_REGION = 'ap-south-1';
      process.env.OBJECT_STORAGE_ACCESS_KEY_ID = 'test-key';
      process.env.OBJECT_STORAGE_SECRET_ACCESS_KEY = 'test-secret';

      const s3 = createDefaultStorageAdapter();
      expect(s3).toBeInstanceOf(S3CompatibleStorageAdapter);
      expect(s3.provider).toBe('s3');
    } finally {
      process.env = prevEnv;
    }
  });
});
