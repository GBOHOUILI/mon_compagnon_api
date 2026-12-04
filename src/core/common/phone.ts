import { Transform } from 'class-transformer';
import { ValidateBy } from 'class-validator';

const E164 = /^\+[1-9]\d{7,14}$/;
// Benin moved to 10-digit numbers starting with 01 in November 2024.
const BENIN = /^\+22901\d{8}$/;

/** Returns the E.164 form of a phone number, or null if it is not one. */
export function normalizePhone(
  raw: string,
  defaultCountry = 'BJ',
): string | null {
  let phone = raw.replace(/[\s.\-()]/g, '');
  if (phone.startsWith('00')) phone = `+${phone.slice(2)}`;
  if (!phone.startsWith('+')) {
    if (defaultCountry !== 'BJ') return null;
    phone = `+229${phone}`;
  }
  if (!E164.test(phone)) return null;
  if (phone.startsWith('+229') && !BENIN.test(phone)) return null;
  return phone;
}

/** Rewrites a valid phone number to E.164 before validation; leaves invalid input for @IsPhone to reject. */
export const NormalizePhone = () =>
  Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? (normalizePhone(value) ?? value) : value,
  );

export const IsPhone = () =>
  ValidateBy({
    name: 'isPhone',
    validator: {
      validate: (value: unknown) =>
        typeof value === 'string' && normalizePhone(value) === value,
      defaultMessage: () => 'phone must be a valid phone number',
    },
  });
