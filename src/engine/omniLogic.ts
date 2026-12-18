import type {
  AccountState,
  AudienceFilterCriteria,
  AudienceLead,
  BlacklistRule,
  DeviceFingerprint,
  ExecutionMode,
  FollowUpRule,
  InboxThread,
  ProxyNode,
  RotationAlgorithm,
  SessionFormat,
  TelegramAccount,
} from '../types/omni';

export interface TrustScoreInput {
  sessionAgeDays: number;
  has2FA: boolean;
  hasAvatar: boolean;
  hasBio: boolean;
  warmingHours: number;
  state: AccountState;
}

const TELEGRAM_DC_HOSTS: Record<number, { ip: string; port: number }> = {
  1: { ip: '149.154.175.53', port: 443 },
  2: { ip: '149.154.167.51', port: 443 },
  3: { ip: '149.154.175.100', port: 443 },
  4: { ip: '149.154.167.91', port: 443 },
  5: { ip: '91.108.56.130', port: 443 },
};

function decodeBase64Any(input: string): Uint8Array {
  const normalized = input.trim().replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (normalized.length % 4)) % 4;
  const padded = normalized + '='.repeat(padLen);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

function encodeBase64Standard(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

export function buildGramJsStringSession(dcId: number, ip: string, port: number, authKey: Uint8Array): string {
  if (authKey.length !== 256) {
    throw new Error('طول مفتاح المصادقة (AuthKey) يجب أن يكون 256 بايت.');
  }
  const octets = ip.split('.').map(Number);
  if (octets.length !== 4 || octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    throw new Error('عنوان IPv4 الخاص بمركز البيانات غير صالح.');
  }
  const payload = new Uint8Array(1 + 4 + 2 + 256);
  payload[0] = dcId;
  payload.set(octets, 1);
  payload[5] = (port >> 8) & 0xff;
  payload[6] = port & 0xff;
  payload.set(authKey, 7);
  return `1${encodeBase64Standard(payload)}`;
}

export function convertSessionInputToGramJs(
  rawInput: string,
  format: SessionFormat
): { sessionString: string; detectedFormat: SessionFormat; dcId?: number } {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    throw new Error('نص الجلسة فارغ.');
  }

  if (format === 'TData') {
    throw new Error(
      'ملفات TData مجلد ثنائي على القرص؛ استخرج session_string أو JSON من أداة التصدير ثم استوردها بصيغة JSON أو Pyrogram/Telethon.'
    );
  }

  if (format === 'JSON' || trimmed.startsWith('{')) {
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(trimmed) as Record<string, unknown>;
    } catch {
      throw new Error('صيغة ملف JSON غير صالحة.');
    }
    const candidateStr =
      (typeof parsed.sessionString === 'string' && parsed.sessionString) ||
      (typeof parsed.session_string === 'string' && parsed.session_string) ||
      (typeof parsed.string_session === 'string' && parsed.string_session);
    if (candidateStr) {
      return convertSessionInputToGramJs(candidateStr, candidateStr.startsWith('1') ? 'StringSession' : 'Pyrogram');
    }

    const dcId = Number(parsed.dcId ?? parsed.dc_id ?? 2);
    const authHex =
      (typeof parsed.authKeyHex === 'string' && parsed.authKeyHex) ||
      (typeof parsed.auth_key === 'string' && parsed.auth_key) ||
      '';
    if (authHex.length === 512) {
      const keyBytes = new Uint8Array(256);
      for (let i = 0; i < 256; i++) {
        keyBytes[i] = parseInt(authHex.slice(i * 2, i * 2 + 2), 16);
      }
      const dcInfo = TELEGRAM_DC_HOSTS[dcId] ?? TELEGRAM_DC_HOSTS[2];
      return {
        sessionString: buildGramJsStringSession(
          dcId,
          typeof parsed.serverAddress === 'string' ? parsed.serverAddress : dcInfo.ip,
          Number(parsed.port ?? dcInfo.port),
          keyBytes
        ),
        detectedFormat: 'JSON',
        dcId,
      };
    }
    throw new Error('لم يتم العثور على session_string أو auth_key صالح داخل بيانات JSON.');
  }

  // Telethon & GramJS share '1' + base64(dcId + ip(4/16) + port(2) + authKey(256))
  if (trimmed.startsWith('1') && (format === 'StringSession' || format === 'Telethon')) {
    const rawBytes = decodeBase64Any(trimmed.slice(1));
    if (rawBytes.length === 263 || rawBytes.length === 275) {
      return {
        sessionString: `1${encodeBase64Standard(rawBytes)}`,
        detectedFormat: format,
        dcId: rawBytes[0],
      };
    }
  }

  // Pyrogram StringSession v2 (271 bytes: dc(1)+api_id(4)+test(1)+auth_key(256)+user_id(8)+is_bot(1))
  // or v1 (262 bytes: dc(1)+test(1)+auth_key(256)+user_id(4) / 267 bytes)
  const pyroBytes = decodeBase64Any(trimmed);
  if (pyroBytes.length === 271) {
    const dcId = pyroBytes[0];
    const authKey = pyroBytes.slice(6, 262);
    const dcInfo = TELEGRAM_DC_HOSTS[dcId] ?? TELEGRAM_DC_HOSTS[2];
    return {
      sessionString: buildGramJsStringSession(dcId, dcInfo.ip, dcInfo.port, authKey),
      detectedFormat: 'Pyrogram',
      dcId,
    };
  }
  if (pyroBytes.length === 262 || pyroBytes.length === 266 || pyroBytes.length === 267) {
    const dcId = pyroBytes[0];
    const offset = pyroBytes.length === 262 ? 2 : 6;
    const authKey = pyroBytes.slice(offset, offset + 256);
    if (authKey.length === 256) {
      const dcInfo = TELEGRAM_DC_HOSTS[dcId] ?? TELEGRAM_DC_HOSTS[2];
      return {
        sessionString: buildGramJsStringSession(dcId, dcInfo.ip, dcInfo.port, authKey),
        detectedFormat: 'Pyrogram',
        dcId,
      };
    }
  }

  // Fallback for GramJS/Telethon pasted when format dropdown left on Pyrogram
  if (trimmed.startsWith('1')) {
    const rawBytes = decodeBase64Any(trimmed.slice(1));
    if (rawBytes.length === 263 || rawBytes.length === 275) {
      return {
        sessionString: `1${encodeBase64Standard(rawBytes)}`,
        detectedFormat: 'Telethon',
        dcId: rawBytes[0],
      };
    }
  }

  throw new Error('تعذر فك تشفير صيغة الجلسة — تأكد من صحة StringSession أو اختر الصيغة المطابقة.');
}

export function calculateTrustScore(input: TrustScoreInput): number {
  let score = 15;
  score += Math.min(25, Math.round(input.sessionAgeDays * 0.5));
  if (input.has2FA) score += 20;
  if (input.hasAvatar) score += 10;
  if (input.hasBio) score += 10;
  score += Math.min(20, Math.round(input.warmingHours * 1.25));

  if (input.state === 'PeerFlood' || input.state === 'Quarantined') {
    score -= 30;
  } else if (input.state === 'Frozen' || input.state === 'Banned' || input.state === 'Session Revoked') {
    score = Math.min(score, 10);
  } else if (input.state === 'FloodWait' || input.state === 'Proxy Dead') {
    score -= 10;
  }

  return Math.max(0, Math.min(100, score));
}

export function isEligibleForProduction(account: TelegramAccount, minTrustThreshold = 65): boolean {
  return (
    account.state === 'Active' &&
    account.trustScore >= minTrustThreshold &&
    account.dailyAddsUsed < account.dailyAddsCap &&
    account.proxyId !== null
  );
}

export function filterAudienceLeads(
  leads: AudienceLead[],
  criteria: AudienceFilterCriteria,
  blacklist: BlacklistRule[]
): AudienceLead[] {
  const query = criteria.searchQuery.trim().toLowerCase();
  const customBlocked = criteria.blockedKeywords.map((k) => k.trim().toLowerCase()).filter(Boolean);
  const globalKeywords = criteria.excludeGlobalBlacklist
    ? blacklist.filter((b) => b.type === 'keyword').map((b) => b.value.toLowerCase())
    : [];
  const globalIds = criteria.excludeGlobalBlacklist
    ? new Set(blacklist.filter((b) => b.type === 'userId').map((b) => b.value))
    : new Set<string>();
  const globalUsernames = criteria.excludeGlobalBlacklist
    ? new Set(blacklist.filter((b) => b.type === 'username').map((b) => b.value.toLowerCase()))
    : new Set<string>();

  const allBlockedKeywords = [...customBlocked, ...globalKeywords];

  const allowedLastSeen: Record<AudienceFilterCriteria['lastSeenWindow'], Set<AudienceLead['lastSeen']>> = {
    all: new Set(['online', '24h', '3d', 'week', 'recently']),
    online: new Set(['online']),
    '24h': new Set(['online', '24h']),
    '3d': new Set(['online', '24h', '3d']),
    week: new Set(['online', '24h', '3d', 'week']),
    recently: new Set(['online', '24h', '3d', 'week', 'recently']),
  };

  return leads.filter((lead) => {
    if (criteria.excludeBots && lead.isBot) return false;
    if (criteria.excludeAdmins && lead.isAdmin) return false;
    if (criteria.excludeDeleted && lead.isDeleted) return false;
    if (criteria.requireUsername && !lead.username.trim()) return false;
    if (criteria.requirePhoto && !lead.hasPhoto) return false;
    if (criteria.premiumOnly && !lead.isPremium) return false;
    if (!allowedLastSeen[criteria.lastSeenWindow].has(lead.lastSeen)) return false;

    if (typeof criteria.minAiScore === 'number' && criteria.minAiScore > 0) {
      if ((lead.aiScore ?? -1) < criteria.minAiScore) return false;
    }

    if (criteria.aiLanguage && criteria.aiLanguage !== 'all') {
      if ((lead.aiLanguage ?? '').toLowerCase() !== criteria.aiLanguage.toLowerCase()) return false;
    }

    if (criteria.excludeGlobalBlacklist) {
      if (globalIds.has(lead.userId)) return false;
      const cleanU = lead.username.toLowerCase().replace(/^@/, '');
      if (
        lead.username &&
        (globalUsernames.has(lead.username.toLowerCase()) || globalUsernames.has(`@${cleanU}`) || globalUsernames.has(cleanU))
      ) {
        return false;
      }
    }

    const combinedText = `${lead.displayName} ${lead.bio} ${lead.username}`.toLowerCase();
    for (const kw of allBlockedKeywords) {
      if (combinedText.includes(kw)) return false;
    }

    if (query) {
      const searchable = `${lead.displayName} ${lead.username} ${lead.bio} ${lead.sourceGroup}`.toLowerCase();
      if (!searchable.includes(query)) return false;
    }

    return true;
  });
}

export function selectNextWorkerAccount(
  accounts: TelegramAccount[],
  algorithm: RotationAlgorithm,
  currentIndex: number,
  minTrustThreshold = 65
): { account: TelegramAccount | null; nextIndex: number; batchSize: number } {
  const eligible = accounts.filter((acc) => isEligibleForProduction(acc, minTrustThreshold));
  if (eligible.length === 0) {
    return { account: null, nextIndex: 0, batchSize: 0 };
  }

  if (algorithm === 'weighted-health') {
    const sorted = [...eligible].sort((a, b) => {
      const aHeadroom = a.dailyAddsCap - a.dailyAddsUsed;
      const bHeadroom = b.dailyAddsCap - b.dailyAddsUsed;
      return b.trustScore * 2 + bHeadroom - (a.trustScore * 2 + aHeadroom);
    });
    return { account: sorted[0], nextIndex: (currentIndex + 1) % eligible.length, batchSize: 3 };
  }

  if (algorithm === 'dynamic-batch') {
    const idx = currentIndex % eligible.length;
    const chosen = eligible[idx];
    const remainingCap = Math.max(1, chosen.dailyAddsCap - chosen.dailyAddsUsed);
    const batchSize = Math.min(remainingCap, 2 + (idx % 4));
    return { account: chosen, nextIndex: (idx + 1) % eligible.length, batchSize };
  }

  const idx = currentIndex % eligible.length;
  return { account: eligible[idx], nextIndex: (idx + 1) % eligible.length, batchSize: 1 };
}

export function handleFloodWaitException(
  accounts: TelegramAccount[],
  accountId: string,
  waitSeconds: number
): { updatedAccounts: TelegramAccount[]; handoffAccount: TelegramAccount | null } {
  const updatedAccounts = accounts.map((acc) => {
    if (acc.id !== accountId) return acc;
    return {
      ...acc,
      state: 'FloodWait' as const,
      floodWaitSeconds: Math.max(10, waitSeconds),
    };
  });
  const { account: handoffAccount } = selectNextWorkerAccount(updatedAccounts, 'round-robin', 0, 65);
  return { updatedAccounts, handoffAccount };
}

export function handlePeerFloodException(
  accounts: TelegramAccount[],
  accountId: string,
  nowMs = Date.now()
): TelegramAccount[] {
  const quarantineMs = 72 * 60 * 60 * 1000;
  const quarantineUntilIso = new Date(nowMs + quarantineMs).toISOString();
  return accounts.map((acc) => {
    if (acc.id !== accountId) return acc;
    return {
      ...acc,
      state: 'Quarantined' as const,
      quarantineUntilIso,
      spamBotSummary: 'تم رصد PeerFloodError — حجر صحي تلقائي لمدة 72 ساعة وجدولة فحص @SpamBot',
      trustScore: Math.max(10, acc.trustScore - 25),
    };
  });
}

export function handlePrivacyRestrictedException(
  leads: AudienceLead[],
  leadId: string
): { updatedLeads: AudienceLead[]; movedLead: AudienceLead | null } {
  let movedLead: AudienceLead | null = null;
  const updatedLeads = leads.map((lead) => {
    if (lead.id !== leadId) return lead;
    movedLead = { ...lead, inDmFallbackQueue: true };
    return movedLead;
  });
  return { updatedLeads, movedLead };
}

export function handleProxyDropException(
  accounts: TelegramAccount[],
  proxies: ProxyNode[],
  accountId: string
): { updatedAccounts: TelegramAccount[]; updatedProxies: ProxyNode[]; failoverProxy: ProxyNode | null } {
  const target = accounts.find((a) => a.id === accountId);
  const deadProxyId = target?.proxyId ?? null;
  const standbyProxy = proxies.find((p) => p.status === 'standby' || (p.status === 'online' && p.id !== deadProxyId)) ?? null;

  const updatedProxies = proxies.map((p) => {
    if (p.id === deadProxyId) {
      return { ...p, status: 'dead' as const, assignedAccountCount: Math.max(0, p.assignedAccountCount - 1) };
    }
    if (standbyProxy && p.id === standbyProxy.id) {
      return { ...p, status: 'online' as const, assignedAccountCount: p.assignedAccountCount + 1 };
    }
    return p;
  });

  const updatedAccounts = accounts.map((acc) => {
    if (acc.id !== accountId) return acc;
    if (standbyProxy) {
      return {
        ...acc,
        proxyId: standbyProxy.id,
        state: acc.state === 'Proxy Dead' ? ('Active' as const) : acc.state,
      };
    }
    return {
      ...acc,
      state: 'Proxy Dead' as const,
    };
  });

  return { updatedAccounts, updatedProxies, failoverProxy: standbyProxy };
}

export function resolveSpintax(template: string, variables: Record<string, string> = {}, seed = 0): string {
  let output = template;
  let counter = seed;

  const braceRegex = /\{([^{}]+)\}/g;
  for (let pass = 0; pass < 4; pass++) {
    let replaced = false;
    output = output.replace(braceRegex, (full, inner: string) => {
      if (!inner.includes('|')) {
        const key = inner.trim();
        if (key in variables) {
          replaced = true;
          return variables[key];
        }
        return full;
      }
      const choices = inner.split('|');
      const choice = choices[counter % choices.length] ?? choices[0];
      counter += 1;
      replaced = true;
      return choice;
    });
    if (!replaced) break;
  }

  return output;
}

export function getModeDelayRange(mode: ExecutionMode): { minSec: number; maxSec: number; label: string } {
  switch (mode) {
    case 'conservative':
      return { minSec: 45, maxSec: 90, label: 'الوضع الآمن (Conservative)' };
    case 'balanced':
      return { minSec: 20, maxSec: 45, label: 'الوضع المتوازن (Balanced)' };
    case 'aggressive':
      return { minSec: 8, maxSec: 18, label: 'الوضع السريع (Aggressive)' };
  }
}

export function generateRandomDeviceFingerprint(seed = 0): DeviceFingerprint {
  const devices = [
    { deviceModel: 'Samsung Galaxy S24 Ultra', systemVersion: 'Android 14 (API 34)', appVersion: '10.14.5', langCode: 'ar' },
    { deviceModel: 'iPhone 15 Pro Max', systemVersion: 'iOS 17.5.1', appVersion: '10.13.2', langCode: 'ar' },
    { deviceModel: 'Google Pixel 8 Pro', systemVersion: 'Android 14', appVersion: '10.14.1', langCode: 'en' },
    { deviceModel: 'Xiaomi 14 Pro', systemVersion: 'HyperOS 1.0 (Android 14)', appVersion: '10.12.0', langCode: 'ar' },
    { deviceModel: 'Desktop Windows 11', systemVersion: 'Windows 11 x64', appVersion: '5.2.3 x64', langCode: 'en' },
  ];
  return devices[Math.abs(seed) % devices.length];
}

function splitCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

export function parseCsvLeads(csvText: string, defaultSource = 'CSV Import'): AudienceLead[] {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return [];

  const firstLower = lines[0].toLowerCase();
  const hasHeader =
    firstLower.includes('userid') ||
    firstLower.includes('username') ||
    firstLower.includes('phone') ||
    firstLower.includes('name');

  const headers = hasHeader
    ? splitCsvLine(lines[0]).map((h) => h.toLowerCase())
    : ['username', 'displayname', 'phone', 'bio'];

  const dataLines = hasHeader ? lines.slice(1) : lines;
  const leads: AudienceLead[] = [];

  for (let i = 0; i < dataLines.length; i++) {
    const cols = splitCsvLine(dataLines[i]);
    const row: Record<string, string> = {};
    headers.forEach((h, idx) => {
      row[h] = cols[idx] ?? '';
    });

    const rawUsername = row.username || row.user || (cols[0]?.startsWith('@') ? cols[0] : '');
    const username = rawUsername ? (rawUsername.startsWith('@') ? rawUsername : `@${rawUsername}`) : '';
    const displayName = row.displayname || row.name || username || row.phone || `عضو ${i + 1}`;
    const userId = row.userid || row.id || `csv-${Date.now()}-${i}`;
    if (!username && !row.phone && !row.userid && !row.displayname && !row.name) continue;

    leads.push({
      id: `lead-${userId}`,
      userId,
      username,
      displayName,
      bio: row.bio || '',
      phone: row.phone || undefined,
      isBot: row.isbot === 'true' || username.toLowerCase().endsWith('bot'),
      isAdmin: row.isadmin === 'true',
      isDeleted: false,
      hasPhoto: Boolean(row.hasphoto === 'true'),
      isPremium: Boolean(row.ispremium === 'true'),
      lastSeen: 'recently',
      sourceGroup: row.sourcegroup || defaultSource,
      inDmFallbackQueue: false,
    });
  }
  return leads;
}

const ARABIC_WEEKDAYS = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];

export function isWithinWorkSchedule(
  schedule: { enabled: boolean; startHour: string; endHour: string; activeDays: string[]; timezone?: string },
  now = new Date()
): boolean {
  if (!schedule.enabled) return true;

  let dayName = ARABIC_WEEKDAYS[now.getDay()];
  let hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

  if (schedule.timezone && schedule.timezone !== 'UTC' && !schedule.timezone.includes('/Invalid')) {
    try {
      const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: schedule.timezone,
        weekday: 'short',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).formatToParts(now);
      const map: Record<string, string> = {};
      for (const p of parts) map[p.type] = p.value;
      const weekdayMap: Record<string, string> = {
        Sun: 'الأحد',
        Mon: 'الإثنين',
        Tue: 'الثلاثاء',
        Wed: 'الأربعاء',
        Thu: 'الخميس',
        Fri: 'الجمعة',
        Sat: 'السبت',
      };
      if (map.weekday && weekdayMap[map.weekday]) dayName = weekdayMap[map.weekday];
      if (map.hour && map.minute) {
        const hh = map.hour === '24' ? '00' : map.hour;
        hhmm = `${hh}:${map.minute}`;
      }
    } catch {
      // keep local system clock fallback
    }
  }

  if (Array.isArray(schedule.activeDays) && schedule.activeDays.length > 0 && !schedule.activeDays.includes(dayName)) {
    return false;
  }
  if (schedule.startHour <= schedule.endHour) {
    return hhmm >= schedule.startHour && hhmm <= schedule.endHour;
  }
  return hhmm >= schedule.startHour || hhmm <= schedule.endHour;
}

export function sanitizeCsvCell(value: unknown): string {
  const raw = String(value ?? '');
  const escaped = raw.replace(/"/g, '""');
  const needsPrefix = /^[=+\-@\t\r]/.test(escaped);
  return `"${needsPrefix ? `'${escaped}` : escaped}"`;
}

export function normalizeTelegramHandle(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return '';
  if (/^-?\d+$/.test(trimmed)) return trimmed;
  // Preserve private invite links (t.me/+HASH or t.me/joinchat/HASH)
  const inviteMatch = trimmed.match(/(?:https?:\/\/)?(?:t\.me|telegram\.me)\/(\+[a-zA-Z0-9_-]+|joinchat\/[a-zA-Z0-9_-]+)/i);
  if (inviteMatch?.[1]) return `https://t.me/${inviteMatch[1]}`;
  const tmeMatch = trimmed.match(/(?:https?:\/\/)?(?:t\.me|telegram\.me)\/([a-zA-Z0-9_]+)/i);
  if (tmeMatch?.[1]) return `@${tmeMatch[1]}`;
  return trimmed.startsWith('@') ? trimmed : `@${trimmed}`;
}

export function parseTelegramInviteHash(input: string): string | null {
  const m = input.trim().match(/(?:https?:\/\/)?(?:t\.me|telegram\.me)\/(?:\+|joinchat\/)([a-zA-Z0-9_-]+)/i);
  return m?.[1] ?? null;
}

export function isLeadBlacklisted(lead: AudienceLead, blacklist: BlacklistRule[]): boolean {
  if (blacklist.length === 0) return false;
  const leadUsername = lead.username.trim().toLowerCase();
  const combined = `${lead.displayName} ${lead.bio} ${lead.username}`.toLowerCase();
  for (const rule of blacklist) {
    const val = rule.value.trim().toLowerCase();
    if (!val) continue;
    if (rule.type === 'userId' && lead.userId === rule.value.trim()) return true;
    if (rule.type === 'username' && (leadUsername === val || leadUsername === `@${val.replace(/^@/, '')}`)) {
      return true;
    }
    if (rule.type === 'keyword' && combined.includes(val)) return true;
  }
  return false;
}

export function shouldAutoReleaseQuarantine(
  account: Pick<TelegramAccount, 'state' | 'quarantineUntilIso'>,
  nowMs = Date.now()
): boolean {
  if (account.state !== 'Quarantined' || !account.quarantineUntilIso) return false;
  const ts = Date.parse(account.quarantineUntilIso);
  return Number.isFinite(ts) && ts <= nowMs;
}

export function shouldSendFollowUp(
  thread: Pick<InboxThread, 'status' | 'messages' | 'lastOutboundAt' | 'followUpSent' | 'accountId' | 'peerId'>,
  delayHours: number,
  nowMs = Date.now()
): boolean {
  if (thread.followUpSent || thread.status === 'converted') return false;
  if (!thread.accountId || !thread.peerId) return false;
  if (!thread.lastOutboundAt) return false;
  const lastMsg = thread.messages[thread.messages.length - 1];
  if (lastMsg && lastMsg.sender === 'lead') return false;
  const sentTs = Date.parse(thread.lastOutboundAt);
  if (!Number.isFinite(sentTs)) return false;
  return nowMs - sentTs >= Math.max(1, delayHours) * 3600 * 1000;
}

export function shouldSendMultiStepFollowUp(
  thread: Pick<InboxThread, 'status' | 'messages' | 'lastOutboundAt' | 'followUpSent' | 'followUpStep' | 'accountId' | 'peerId'>,
  rule: FollowUpRule,
  nowMs = Date.now()
): { due: boolean; nextStepIndex: number; message: string; isFinalStep: boolean } {
  if (!rule.enabled || thread.status === 'converted') {
    return { due: false, nextStepIndex: 0, message: '', isFinalStep: false };
  }
  if (!thread.accountId || !thread.peerId || !thread.lastOutboundAt) {
    return { due: false, nextStepIndex: 0, message: '', isFinalStep: false };
  }
  const lastMsg = thread.messages[thread.messages.length - 1];
  if (lastMsg && lastMsg.sender === 'lead') {
    return { due: false, nextStepIndex: 0, message: '', isFinalStep: false };
  }
  const steps =
    Array.isArray(rule.steps) && rule.steps.length > 0
      ? rule.steps.filter((s) => s.message.trim().length > 0)
      : rule.message.trim()
      ? [{ delayHours: rule.delayHours || 24, message: rule.message.trim() }]
      : [];

  if (steps.length === 0) {
    return { due: false, nextStepIndex: 0, message: '', isFinalStep: false };
  }

  const currentStep = thread.followUpStep ?? (thread.followUpSent ? 1 : 0);
  if (currentStep >= steps.length) {
    return { due: false, nextStepIndex: currentStep, message: '', isFinalStep: true };
  }

  const stepCfg = steps[currentStep];
  const sentTs = Date.parse(thread.lastOutboundAt);
  if (!Number.isFinite(sentTs)) {
    return { due: false, nextStepIndex: currentStep, message: '', isFinalStep: false };
  }

  const due = nowMs - sentTs >= Math.max(1, stepCfg.delayHours) * 3600 * 1000;
  return {
    due,
    nextStepIndex: currentStep + 1,
    message: stepCfg.message,
    isFinalStep: currentStep + 1 >= steps.length,
  };
}

export interface ParsedProxyLine {
  protocol: 'SOCKS5' | 'HTTP' | 'MTProto';
  host: string;
  port: number;
  username?: string;
  password?: string;
  secret?: string;
  country: string;
}

export function parseBulkProxies(rawText: string, defaultProtocol: 'SOCKS5' | 'HTTP' | 'MTProto' = 'SOCKS5'): ParsedProxyLine[] {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => Boolean(l) && !l.startsWith('#'));

  const results: ParsedProxyLine[] = [];
  for (const line of lines) {
    // MTProto link format: https://t.me/proxy?server=...&port=...&secret=... or tg://proxy?...
    if (line.includes('server=') && line.includes('port=')) {
      try {
        const normalizedUrl = line.replace(/^tg:\/\//i, 'https://t.me/');
        const u = new URL(normalizedUrl);
        const host = u.searchParams.get('server') || '';
        const port = Number(u.searchParams.get('port'));
        const secret = u.searchParams.get('secret') || undefined;
        if (host && port >= 1 && port <= 65535) {
          results.push({ protocol: 'MTProto', host, port, secret, country: 'MTProto' });
        }
      } catch {
        // ignore invalid line
      }
      continue;
    }

    // URL style: socks5://user:pass@host:port or http://host:port
    if (/^(socks5|socks|http|https):\/\//i.test(line)) {
      try {
        const u = new URL(line.replace(/^socks:\/\//i, 'socks5://'));
        const proto = u.protocol.toLowerCase().startsWith('http') ? 'HTTP' : 'SOCKS5';
        const port = Number(u.port || (proto === 'HTTP' ? 8080 : 1080));
        if (u.hostname && port >= 1 && port <= 65535) {
          results.push({
            protocol: proto,
            host: u.hostname,
            port,
            username: u.username ? decodeURIComponent(u.username) : undefined,
            password: u.password ? decodeURIComponent(u.password) : undefined,
            country: 'خارجي',
          });
        }
      } catch {
        // ignore invalid URI
      }
      continue;
    }

    // Colon-delimited: host:port or host:port:user:pass
    const parts = line.split(':').map((p) => p.trim());
    if (parts.length >= 2) {
      const host = parts[0];
      const port = Number(parts[1]);
      if (host && Number.isInteger(port) && port >= 1 && port <= 65535) {
        results.push({
          protocol: defaultProtocol,
          host,
          port,
          username: parts[2] || undefined,
          password: parts[3] || undefined,
          secret: defaultProtocol === 'MTProto' ? parts[2] || undefined : undefined,
          country: 'خارجي',
        });
      }
    }
  }
  return results;
}

export function parseBulkBlacklist(
  rawText: string,
  defaultType: 'keyword' | 'userId' | 'username' = 'keyword'
): Array<{ type: 'keyword' | 'userId' | 'username'; value: string }> {
  const seen = new Set<string>();
  const items: Array<{ type: 'keyword' | 'userId' | 'username'; value: string }> = [];
  for (const rawLine of rawText.split(/\r?\n/)) {
    const val = rawLine.trim();
    if (!val || val.startsWith('#')) continue;
    let type = defaultType;
    if (val.startsWith('@')) type = 'username';
    else if (/^\d{5,15}$/.test(val)) type = 'userId';
    const key = `${type}:${val.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    items.push({ type, value: val });
  }
  return items;
}

export function parseSpamBotReply(
  replyText: string,
  nowMs = Date.now()
): { status: 'free' | 'temporary' | 'permanent' | 'unknown'; releaseIso: string | null } {
  const text = replyText.trim();
  const lower = text.toLowerCase();
  if (
    lower.includes('no limits are currently applied') ||
    lower.includes('good news') ||
    text.includes('حر تماماً') ||
    text.includes('أخبار سارة')
  ) {
    return { status: 'free', releaseIso: null };
  }

  // English format: "until 24 Dec 2026, 15:30 UTC" or "until Dec 24 2026"
  const untilMatch = text.match(/until\s+([A-Za-z0-9 ,:]+?)(?:\s*UTC|\.|!|$)/i);
  if (untilMatch?.[1]) {
    const parsed = Date.parse(`${untilMatch[1].trim()} UTC`);
    if (Number.isFinite(parsed) && parsed > nowMs - 86400000) {
      return { status: 'temporary', releaseIso: new Date(parsed).toISOString() };
    }
  }

  if (lower.includes('temporarily') || lower.includes('limited until') || text.includes('مقيد مؤقتاً')) {
    return { status: 'temporary', releaseIso: new Date(nowMs + 72 * 3600 * 1000).toISOString() };
  }

  if (lower.includes('permanently') || lower.includes('blocked for violations') || text.includes('حظر دائم')) {
    return { status: 'permanent', releaseIso: null };
  }

  return { status: 'unknown', releaseIso: null };
}
