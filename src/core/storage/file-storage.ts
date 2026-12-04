import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve, sep } from 'node:path';
import type { FieldCipher } from '../crypto/field-cipher.js';

export const FILE_STORAGE = Symbol('FILE_STORAGE');

export interface FileStorage {
  put(key: string, data: Buffer): Promise<void>;
  get(key: string): Promise<Buffer>;
  delete(key: string): Promise<void>;
}

/**
 * Development and pilot storage: encrypted files on local disk. An object
 * store replaces it behind the same interface before production.
 */
export class LocalFileStorage implements FileStorage {
  private readonly root: string;

  constructor(
    dir: string,
    private readonly cipher: FieldCipher,
  ) {
    this.root = resolve(dir);
  }

  async put(key: string, data: Buffer): Promise<void> {
    const path = this.pathOf(key);
    await mkdir(dirname(path), { recursive: true });
    // FieldCipher works on strings: base64 keeps binary files intact.
    await writeFile(path, this.cipher.encrypt(data.toString('base64')));
  }

  async get(key: string): Promise<Buffer> {
    const blob = await readFile(this.pathOf(key));
    return Buffer.from(this.cipher.decrypt(blob), 'base64');
  }

  async delete(key: string): Promise<void> {
    await rm(this.pathOf(key), { force: true });
  }

  private pathOf(key: string): string {
    const path = resolve(this.root, key);
    if (!key || !path.startsWith(this.root + sep))
      throw new Error('Invalid storage key');
    return path;
  }
}
