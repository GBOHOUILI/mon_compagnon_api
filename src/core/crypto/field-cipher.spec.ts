import { randomBytes } from 'node:crypto';
import { FieldCipher } from './field-cipher.js';

describe('FieldCipher', () => {
  const cipher = new FieldCipher(randomBytes(32).toString('base64'));

  it('round-trips', () => {
    expect(cipher.decrypt(cipher.encrypt('Amlodipine 5 mg'))).toBe(
      'Amlodipine 5 mg',
    );
  });

  it('uses a fresh IV', () => {
    expect(Buffer.from(cipher.encrypt('x'))).not.toEqual(
      Buffer.from(cipher.encrypt('x')),
    );
  });

  it('rejects tampering', () => {
    const blob = cipher.encrypt('x');
    blob[blob.length - 1] ^= 1;
    expect(() => cipher.decrypt(blob)).toThrow();
  });

  it('rejects another key', () => {
    const other = new FieldCipher(randomBytes(32).toString('base64'));
    expect(() => other.decrypt(cipher.encrypt('x'))).toThrow();
  });

  it('rejects a key that is not 32 bytes', () => {
    expect(() => new FieldCipher(randomBytes(16).toString('base64'))).toThrow(
      /32 bytes/,
    );
  });
});
