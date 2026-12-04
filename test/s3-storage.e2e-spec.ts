import { randomBytes } from 'node:crypto';
import { FieldCipher } from '../src/core/crypto/field-cipher.js';
import { S3FileStorage } from '../src/core/storage/s3-file-storage.js';

// Needs the S3 store of docker-compose (SeaweedFS on :8333).
const config = {
  endpoint: process.env.S3_TEST_ENDPOINT ?? 'http://localhost:8333',
  region: 'us-east-1',
  bucket: 'moncompagnon-test',
  accessKeyId: 'dev',
  secretAccessKey: 'dev',
  forcePathStyle: true,
};

describe('S3FileStorage (S3-compatible store)', () => {
  const cipher = new FieldCipher(randomBytes(32).toString('base64'));
  const storage = new S3FileStorage(config, cipher);
  const key = `spec/${randomBytes(6).toString('hex')}`;

  beforeAll(() => storage.ensureBucket());

  it('stores encrypted and reads back', async () => {
    await storage.put(key, Buffer.from('carte identite'));
    const raw = await storage.rawObject(key);
    expect(raw.includes(Buffer.from('carte identite'))).toBe(false);
    expect((await storage.get(key)).toString()).toBe('carte identite');
  });

  it('keeps binary files intact', async () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0xff, 0x10]);
    await storage.put(`${key}-bin`, png);
    expect((await storage.get(`${key}-bin`)).equals(png)).toBe(true);
  });

  it('deletes', async () => {
    await storage.put(`${key}-del`, Buffer.from('x'));
    await storage.delete(`${key}-del`);
    await expect(storage.get(`${key}-del`)).rejects.toThrow();
  });

  it('refuses keys with path tricks', async () => {
    for (const bad of ['', '../x', '/abs', 'a/../b'])
      await expect(storage.put(bad, Buffer.from('x'))).rejects.toThrow(
        /Invalid storage key/,
      );
  });
});
