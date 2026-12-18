import type { TelegramAccount } from '../types/omni';

export type SmsProviderId = 'sms-activate' | '5sim' | 'vak-sms';
export type FingerprintPlatform = 'Android' | 'iOS' | 'Desktop' | 'macOS' | 'Web';

const DIAL_CODE_TABLE: Array<{ code: string; labelAr: string }> = [
  { code: '+966', labelAr: 'السعودية (+966)' },
  { code: '+971', labelAr: 'الإمارات (+971)' },
  { code: '+965', labelAr: 'الكويت (+965)' },
  { code: '+974', labelAr: 'قطر (+974)' },
  { code: '+973', labelAr: 'البحرين (+973)' },
  { code: '+968', labelAr: 'عُمان (+968)' },
  { code: '+962', labelAr: 'الأردن (+962)' },
  { code: '+961', labelAr: 'لبنان (+961)' },
  { code: '+964', labelAr: 'العراق (+964)' },
  { code: '+963', labelAr: 'سوريا (+963)' },
  { code: '+967', labelAr: 'اليمن (+967)' },
  { code: '+970', labelAr: 'فلسطين (+970)' },
  { code: '+212', labelAr: 'المغرب (+212)' },
  { code: '+213', labelAr: 'الجزائر (+213)' },
  { code: '+216', labelAr: 'تونس (+216)' },
  { code: '+218', labelAr: 'ليبيا (+218)' },
  { code: '+249', labelAr: 'السودان (+249)' },
  { code: '+380', labelAr: 'أوكرانيا (+380)' },
  { code: '+998', labelAr: 'أوزبكستان (+998)' },
  { code: '+994', labelAr: 'أذربيجان (+994)' },
  { code: '+995', labelAr: 'جورجيا (+995)' },
  { code: '+880', labelAr: 'بنغلاديش (+880)' },
  { code: '+977', labelAr: 'نيبال (+977)' },
  { code: '+20', labelAr: 'مصر (+20)' },
  { code: '+90', labelAr: 'تركيا (+90)' },
  { code: '+62', labelAr: 'إندونيسيا (+62)' },
  { code: '+60', labelAr: 'ماليزيا (+60)' },
  { code: '+92', labelAr: 'باكستان (+92)' },
  { code: '+91', labelAr: 'الهند (+91)' },
  { code: '+44', labelAr: 'بريطانيا (+44)' },
  { code: '+49', labelAr: 'ألمانيا (+49)' },
  { code: '+33', labelAr: 'فرنسا (+33)' },
  { code: '+39', labelAr: 'إيطاليا (+39)' },
  { code: '+34', labelAr: 'إسبانيا (+34)' },
  { code: '+7', labelAr: 'روسيا/كازاخستان (+7)' },
  { code: '+1', labelAr: 'أمريكا/كندا (+1)' },
];

export function extractPhoneCountryCode(phone: string): string {
  const cleaned = phone.replace(/[^\d+]/g, '');
  const normalized = cleaned.startsWith('+') ? cleaned : cleaned ? `+${cleaned}` : '';
  if (!normalized || normalized.length < 2) return '';

  for (const item of DIAL_CODE_TABLE) {
    if (normalized.startsWith(item.code)) {
      return item.code;
    }
  }
  const fallback = normalized.match(/^\+\d{1,3}/);
  return fallback ? fallback[0] : '';
}

export function getCountryCodeLabel(code: string): string {
  if (!code) return 'غير محدد';
  const hit = DIAL_CODE_TABLE.find((d) => d.code === code);
  return hit ? hit.labelAr : code;
}

export function filterVaultAccounts(
  accounts: TelegramAccount[],
  opts: {
    folderId: number | 'all';
    countryCode: string;
    query: string;
  }
): TelegramAccount[] {
  const q = opts.query.trim().toLowerCase();
  return accounts.filter((acc) => {
    const accFolder = acc.folderId ?? 1;
    if (opts.folderId !== 'all' && accFolder !== opts.folderId) {
      return false;
    }
    const accCountry = acc.phoneCountryCode || extractPhoneCountryCode(acc.phone);
    if (opts.countryCode && opts.countryCode !== 'all' && accCountry !== opts.countryCode) {
      return false;
    }
    if (q) {
      const hay = `${acc.displayName} ${acc.phone} ${acc.username} ${acc.state} ${acc.spamBotSummary}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export function getFingerprintPlatformDefaults(platform: FingerprintPlatform) {
  switch (platform) {
    case 'iOS':
      return {
        deviceModel: 'iPhone 15 Pro Max',
        systemVersion: 'iOS 17.5.1',
        appVersion: '10.14.5',
        systemLangCode: 'ar',
        langPack: 'ios',
        langCode: 'ar',
        timezone: 'Asia/Riyadh',
      };
    case 'Desktop':
      return {
        deviceModel: 'Desktop Windows 11 x64',
        systemVersion: 'Windows 11',
        appVersion: '5.2.3 x64',
        systemLangCode: 'en',
        langPack: 'tdesktop',
        langCode: 'en',
        timezone: 'UTC',
      };
    case 'macOS':
      return {
        deviceModel: 'MacBook Pro M3',
        systemVersion: 'macOS 14.5',
        appVersion: '10.14.2',
        systemLangCode: 'en',
        langPack: 'macos',
        langCode: 'en',
        timezone: 'Europe/London',
      };
    case 'Web':
      return {
        deviceModel: 'Chrome 126 (Windows 10)',
        systemVersion: 'Windows 10',
        appVersion: '2.2 K',
        systemLangCode: 'ar',
        langPack: 'webk',
        langCode: 'ar',
        timezone: 'Asia/Dubai',
      };
    case 'Android':
    default:
      return {
        deviceModel: 'Samsung Galaxy S24 Ultra',
        systemVersion: 'Android 14 (SDK 34)',
        appVersion: '10.14.5',
        systemLangCode: 'ar',
        langPack: 'android',
        langCode: 'ar',
        timezone: 'Asia/Riyadh',
      };
  }
}

export function sanitizeFingerprintPayload(input: {
  name?: string;
  platform?: FingerprintPlatform;
  apiId?: string | number | null;
  apiHash?: string | null;
  deviceModel?: string;
  systemVersion?: string;
  appVersion?: string;
  systemLangCode?: string;
  langPack?: string;
  langCode?: string;
  timezone?: string;
  paramsJson?: string;
}) {
  const validPlatforms: FingerprintPlatform[] = ['Android', 'iOS', 'Desktop', 'macOS', 'Web'];
  const platform: FingerprintPlatform = validPlatforms.includes(input.platform as FingerprintPlatform)
    ? (input.platform as FingerprintPlatform)
    : 'Android';
  const defaults = getFingerprintPlatformDefaults(platform);

  const name = String(input.name ?? '').trim();
  if (!name) {
    throw new Error('يرجى إدخال اسم وصفي للبصمة.');
  }

  let parsedApiId: number | null = null;
  if (input.apiId !== undefined && input.apiId !== null && String(input.apiId).trim() !== '') {
    const n = Number(input.apiId);
    if (!Number.isInteger(n) || n <= 0) {
      throw new Error('قيمة API ID يجب أن تكون رقماً صحيحاً موجباً.');
    }
    parsedApiId = n;
  }

  const cleanParamsJson = (() => {
    const raw = String(input.paramsJson ?? '').trim();
    if (!raw) return '{}';
    try {
      const parsed = JSON.parse(raw);
      return JSON.stringify(parsed);
    } catch {
      throw new Error('حقل المعاملات الإضافية (JSON) يحتوي على صيغة غير صالحة.');
    }
  })();

  return {
    name: name.slice(0, 80),
    platform,
    apiId: parsedApiId,
    apiHash: input.apiHash ? String(input.apiHash).trim().slice(0, 128) : null,
    deviceModel: (String(input.deviceModel ?? '').trim() || defaults.deviceModel).slice(0, 80),
    systemVersion: (String(input.systemVersion ?? '').trim() || defaults.systemVersion).slice(0, 60),
    appVersion: (String(input.appVersion ?? '').trim() || defaults.appVersion).slice(0, 40),
    systemLangCode: (String(input.systemLangCode ?? '').trim() || defaults.systemLangCode).slice(0, 16),
    langPack: (String(input.langPack ?? '').trim() || defaults.langPack).slice(0, 24),
    langCode: (String(input.langCode ?? '').trim() || defaults.langCode).slice(0, 16),
    timezone: (String(input.timezone ?? '').trim() || defaults.timezone).slice(0, 64),
    paramsJson: cleanParamsJson,
  };
}

export interface ParsedContactImportEntry {
  phone: string;
  firstName: string;
  lastName: string;
}

export function parseContactsImportText(rawText: string): ParsedContactImportEntry[] {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const seen = new Set<string>();
  const results: ParsedContactImportEntry[] = [];

  for (const line of lines) {
    const parts = line.split(/[,\t;|]+/).map((p) => p.trim());
    const rawPhone = (parts[0] ?? '').replace(/[^\d+]/g, '');
    if (!rawPhone || rawPhone.replace(/\+/g, '').length < 7) continue;
    const phone = rawPhone.startsWith('+') ? rawPhone : `+${rawPhone}`;
    if (seen.has(phone)) continue;
    seen.add(phone);
    results.push({
      phone,
      firstName: (parts[1] || 'Contact').slice(0, 64),
      lastName: (parts[2] || '').slice(0, 64),
    });
    if (results.length >= 100) break;
  }
  return results;
}

export const SMS_COUNTRIES: Array<{ id: string; smsActivateCode: string; fiveSimName: string; labelAr: string }> = [
  { id: 'sa', smsActivateCode: '53', fiveSimName: 'saudiarabia', labelAr: 'السعودية (+966)' },
  { id: 'ae', smsActivateCode: '95', fiveSimName: 'uae', labelAr: 'الإمارات (+971)' },
  { id: 'eg', smsActivateCode: '21', fiveSimName: 'egypt', labelAr: 'مصر (+20)' },
  { id: 'id', smsActivateCode: '6', fiveSimName: 'indonesia', labelAr: 'إندونيسيا (+62)' },
  { id: 'gb', smsActivateCode: '16', fiveSimName: 'england', labelAr: 'بريطانيا (+44)' },
  { id: 'us', smsActivateCode: '187', fiveSimName: 'usa', labelAr: 'الولايات المتحدة (+1)' },
  { id: 'ru', smsActivateCode: '0', fiveSimName: 'russia', labelAr: 'روسيا (+7)' },
  { id: 'tr', smsActivateCode: '62', fiveSimName: 'turkey', labelAr: 'تركيا (+90)' },
];
