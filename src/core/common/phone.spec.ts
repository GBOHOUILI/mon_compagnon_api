import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { IsPhone, NormalizePhone, normalizePhone } from './phone.js';

describe('normalizePhone', () => {
  it.each([
    ['01 97 00 00 00', '+2290197000000'],
    ['+229 01-97-00-00-00', '+2290197000000'],
    ['00229 0197000000', '+2290197000000'],
    ['(+229) 01.97.00.00.00', '+2290197000000'],
    ['+33 6 12 34 56 78', '+33612345678'],
  ])('%s → %s', (raw, e164) => expect(normalizePhone(raw)).toBe(e164));

  it.each(['', 'abc', '12', '+229 97 00 00', '+0123456789', '97 00 00 00'])(
    'rejects %s',
    (raw) => expect(normalizePhone(raw)).toBeNull(),
  );
});

class Dto {
  @NormalizePhone() @IsPhone() phone: string;
}

describe('@NormalizePhone @IsPhone', () => {
  it('stores the E.164 form', () => {
    const dto = plainToInstance(Dto, { phone: '01 97 00 00 00' });
    expect(validateSync(dto)).toHaveLength(0);
    expect(dto.phone).toBe('+2290197000000');
  });

  it('rejects garbage with a readable message', () => {
    const errors = validateSync(plainToInstance(Dto, { phone: 'abc' }));
    expect(errors[0].constraints).toEqual({
      isPhone: 'phone must be a valid phone number',
    });
  });
});
