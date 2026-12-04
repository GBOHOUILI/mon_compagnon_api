import { randomBytes } from 'node:crypto';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FieldCipher } from '../crypto/field-cipher.js';
import { LocalFileStorage } from './file-storage.js';

describe('LocalFileStorage', () => {
  let dir: string;
  let storage: LocalFileStorage;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'mc-storage-'));
    storage = new LocalFileStorage(
      dir,
      new FieldCipher(randomBytes(32).toString('base64')),
    );
  });

  it('stores encrypted and reads back', async () => {
    await storage.put('docs/a', Buffer.from('carte identite'));
    const raw = await readFile(join(dir, 'docs/a'));
    expect(raw.includes(Buffer.from('carte identite'))).toBe(false);
    expect((await storage.get('docs/a')).toString()).toBe('carte identite');
  });

  it('deletes', async () => {
    await storage.put('docs/b', Buffer.from('x'));
    await storage.delete('docs/b');
    await expect(storage.get('docs/b')).rejects.toThrow();
  });

  it.each(['../x', '/etc/passwd', 'a/../../x', ''])(
    'refuses the key %s',
    async (key) => {
      await expect(storage.put(key, Buffer.from('x'))).rejects.toThrow(
        /Invalid storage key/,
      );
    },
  );
});
