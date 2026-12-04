import { generateTotpSecret, totpCode, totpUri, verifyTotp } from './totp.js';

// RFC 6238 appendix B: ASCII "12345678901234567890", SHA-1.
const RFC_SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
const at = (seconds: number) => new Date(seconds * 1000);

describe('TOTP', () => {
  it.each([
    [59, '287082'],
    [1111111109, '081804'],
    [1111111111, '050471'],
    [1234567890, '005924'],
    [2000000000, '279037'],
  ])('matches RFC 6238 at %i', (t, code) => {
    expect(totpCode(RFC_SECRET, at(t))).toBe(code);
    expect(verifyTotp(RFC_SECRET, code, at(t), null)).toBe(Math.floor(t / 30));
  });

  it('accepts one step of drift either way, not two', () => {
    const now = at(1_800_000_000);
    const code = (offset: number) =>
      totpCode(RFC_SECRET, at(1_800_000_000 + offset));
    expect(verifyTotp(RFC_SECRET, code(-30), now, null)).not.toBeNull();
    expect(verifyTotp(RFC_SECRET, code(30), now, null)).not.toBeNull();
    expect(verifyTotp(RFC_SECRET, code(60), now, null)).toBeNull();
    expect(verifyTotp(RFC_SECRET, code(-60), now, null)).toBeNull();
  });

  it('refuses a replayed or older step', () => {
    const now = at(1_800_000_000);
    const step = verifyTotp(RFC_SECRET, totpCode(RFC_SECRET, now), now, null)!;
    expect(
      verifyTotp(RFC_SECRET, totpCode(RFC_SECRET, now), now, step),
    ).toBeNull();
  });

  it('refuses input that is not 6 digits', () => {
    expect(verifyTotp(RFC_SECRET, '12345', at(59), null)).toBeNull();
    expect(verifyTotp(RFC_SECRET, '28708a', at(59), null)).toBeNull();
  });

  it('generates a 160-bit base32 secret', () => {
    expect(generateTotpSecret()).toMatch(/^[A-Z2-7]{32}$/);
    expect(generateTotpSecret()).not.toBe(generateTotpSecret());
  });

  it('builds the otpauth URI', () => {
    expect(totpUri('ABC', 'equipe@moncompagnon.bj')).toBe(
      'otpauth://totp/Mon%20Compagnon:equipe%40moncompagnon.bj?secret=ABC&issuer=Mon%20Compagnon&algorithm=SHA1&digits=6&period=30',
    );
  });
});
