import { Injectable } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import {
  SETTING_DEFAULTS,
  SETTING_KEYS,
  type SettingKey,
  type Settings,
} from './settings.defaults.js';
import { SettingsRepository } from './settings.repository.js';

@Injectable()
export class SettingsService {
  constructor(
    private readonly settings: SettingsRepository,
    private readonly audit: AuditService,
  ) {}

  async get(key: SettingKey): Promise<number> {
    const row = await this.settings.find(key);
    return typeof row?.value === 'number' ? row.value : SETTING_DEFAULTS[key];
  }

  async all(): Promise<Settings> {
    const stored = new Map(
      (await this.settings.all()).map((r) => [r.key, r.value]),
    );
    return Object.fromEntries(
      SETTING_KEYS.map((k) => {
        const v = stored.get(k);
        return [k, typeof v === 'number' ? v : SETTING_DEFAULTS[k]];
      }),
    ) as Settings;
  }

  async update(values: Partial<Settings>, actorId: string): Promise<Settings> {
    const changed = Object.fromEntries(
      Object.entries(values).filter(([, v]) => v !== undefined),
    ) as Record<string, number>;
    await this.settings.save(changed, actorId);
    await this.audit.record({
      actorId,
      action: 'settings.updated',
      entity: 'platform_settings',
      metadata: changed,
    });
    return this.all();
  }
}
