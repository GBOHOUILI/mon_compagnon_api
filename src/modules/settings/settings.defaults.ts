/** Initial values; the super admin overrides them in `ops.platform_settings`. */
export const SETTING_DEFAULTS = {
  lateCancelHours: 24,
  lateCancelFeeXof: 2500,
  lateCancelCompanionShareXof: 1500,
  visitCreditDays: 90,
  visitMinLeadHours: 12,
  visitMaxAheadDays: 60,
  checkInEarlyMinutes: 30,
  billingLeadDays: 10,
  holderGraceDays: 5,
  extraVisitPlatformFeeXof: 5000,
  payoutMinXof: 2000,
  rewardAutoApproveMaxXof: 0,
  // The free Brevo plan sends 300 e-mails a day.
  emailDailyQuota: 300,
  messageEmailDelayMinutes: 15,
} as const;

export type SettingKey = keyof typeof SETTING_DEFAULTS;
export type Settings = Record<SettingKey, number>;
export const SETTING_KEYS = Object.keys(SETTING_DEFAULTS) as SettingKey[];
