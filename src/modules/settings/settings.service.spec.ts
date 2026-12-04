import { SettingsService } from './settings.service.js';
import type { SettingsRepository } from './settings.repository.js';

function service(stored: Record<string, number>) {
  const repo = {
    all: async () =>
      Object.entries(stored).map(([key, value]) => ({ key, value })),
    find: async (key: string) =>
      key in stored ? { key, value: stored[key] } : null,
  } as unknown as SettingsRepository;
  return new SettingsService(repo, { record: async () => {} } as never);
}

describe('SettingsService', () => {
  it('falls back to the default value', async () => {
    expect(await service({}).get('lateCancelFeeXof')).toBe(2500);
  });

  it('prefers the stored value', async () => {
    expect(
      await service({ lateCancelFeeXof: 3000 }).get('lateCancelFeeXof'),
    ).toBe(3000);
  });
});
