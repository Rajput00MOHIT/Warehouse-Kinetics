import { createWriteStream } from 'node:fs';
import { mkdir, readFile, stat, unlink } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

export interface StorageAdapter {
  readonly provider: 'local' | 's3';
  putObject(objectKey: string, data: Buffer): Promise<void>;
  getObject(objectKey: string): Promise<Buffer>;
  deleteObject(objectKey: string): Promise<void>;
}

export class LocalDiskStorageAdapter implements StorageAdapter {
  public readonly provider = 'local' as const;
  private readonly rootDir: string;

  constructor(rootDir?: string) {
    this.rootDir = path.resolve(
      rootDir ?? process.env.FILE_STORAGE_DIR ?? path.join(process.cwd(), '.storage-data'),
    );
  }

  private resolveSafePath(objectKey: string): string {
    const normalized = objectKey.replace(/\\/g, '/').replace(/^\/+/, '');
    if (normalized.includes('..') || path.isAbsolute(normalized)) {
      throw new Error('Invalid storage object key.');
    }
    const target = path.resolve(this.rootDir, normalized);
    if (!target.startsWith(this.rootDir + path.sep)) {
      throw new Error('Path traversal blocked.');
    }
    return target;
  }

  public async putObject(objectKey: string, data: Buffer): Promise<void> {
    const fullPath = this.resolveSafePath(objectKey);
    await mkdir(path.dirname(fullPath), { recursive: true });
    await pipeline(Readable.from(data), createWriteStream(fullPath));
  }

  public async getObject(objectKey: string): Promise<Buffer> {
    const fullPath = this.resolveSafePath(objectKey);
    await stat(fullPath);
    return readFile(fullPath);
  }

  public async deleteObject(objectKey: string): Promise<void> {
    const fullPath = this.resolveSafePath(objectKey);
    try {
      await unlink(fullPath);
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code !== 'ENOENT') {
        throw err;
      }
    }
  }
}
