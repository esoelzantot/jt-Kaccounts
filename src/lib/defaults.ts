import type { ChannelPrefs, GlobalSettings } from '@/types';

export const DEFAULT_SETTINGS: GlobalSettings = {
  replySlaMinutes: 10,
  businessHours: null,
  autoCloseDays: 3,
  // Warns only. Matches e.g. JT5001234567 and JEG000587696708.
  waybillRegex: '^(JT\\d{10,13}|JEG\\d{12})$',
};

export const DEFAULT_CHANNEL_PREFS: ChannelPrefs = { inApp: true, push: true, email: false, whatsapp: false };

export const PAGE_SIZES = [10, 25, 50] as const;
export const DEFAULT_PAGE_SIZE = 25;
