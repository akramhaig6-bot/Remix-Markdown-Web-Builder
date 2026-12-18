import crypto from 'crypto';
import { EventEmitter } from 'events';
import fs from 'fs';
import path from 'path';
import { DatabaseSync } from 'node:sqlite';
import type {
  AccountContactEntry,
  AccountFolder,
  AiProvider,
  ApiKeyEntry,
  AudienceLead,
  AutoResponderRule,
  AutoWarmerConfig,
  BlacklistRule,
  CaptchaProvider,
  DailyStatEntry,
  DeviceFingerprintRecord,
  ExecutionMode,
  FollowUpRule,
  InboxThread,
  LiveTask,
  ProxyNode,
  ScheduledPostEntry,
  SmsProviderConfigSummary,
  SmsRegistrationTask,
  SystemEventLog,
  TelegramAccount,
  WarmingDaySpec,
  WarmingPlanProgress,
  WarmingPlanType,
  WorkSchedule,
} from '../src/types/omni';
import { extractPhoneCountryCode, type SmsProviderId } from '../src/engine/accountVaultLogic';
import { buildGradualWarmingMatrix, getWarmingPlanTotalDays } from '../src/engine/warmingAndScraperLogic';
import { runOmniSuiteMigrations } from './db/migrations';

const stateBus = new EventEmitter();
stateBus.setMaxListeners(50);

export function subscribeStateUpdates(listener: () => void): () => void {
  stateBus.on('changed', listener);
  return () => stateBus.off('changed', listener);
}

export function notifyStateChanged(): void {
  stateBus.emit('changed');
}

function getAtRestKey(): Buffer | null {
  const raw = process.env.OMNI_ENCRYPTION_KEY?.trim();
  if (!raw) return null;
  return crypto.createHash('sha256').update(raw).digest();
}

function sealSecret(plain: string | undefined | null): string | null {
  if (!plain) return null;
  const key = getAtRestKey();
  if (!key) return plain;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `enc:v1:${iv.toString('base64')}:${tag.toString('base64')}:${enc.toString('base64')}`;
}

function unsealSecret(stored: string | undefined | null): string {
  if (!stored) return '';
  if (!stored.startsWith('enc:v1:')) return stored;
  const key = getAtRestKey();
  if (!key) return '';
  const parts = stored.split(':');
  if (parts.length !== 5) return '';
  try {
    const iv = Buffer.from(parts[2], 'base64');
    const tag = Buffer.from(parts[3], 'base64');
    const data = Buffer.from(parts[4], 'base64');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
  } catch {
    return '';
  }
}

export interface StoredAccountRow extends TelegramAccount {
  sessionString?: string;
}

export interface StoredApiKeyRow extends ApiKeyEntry {}

export interface BotTokenEntry {
  id: string;
  botUsername: string;
  botName: string;
  createdAt: string;
  maskedToken: string;
}

export interface StoredBotTokenRow extends BotTokenEntry {
  token: string;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const DB_PATH = path.join(DATA_DIR, 'omni_suite.db');
const db = new DatabaseSync(DB_PATH);

db.exec(`
  PRAGMA journal_mode = WAL;

  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS proxies (
    id TEXT PRIMARY KEY,
    protocol TEXT NOT NULL,
    host TEXT NOT NULL,
    port INTEGER NOT NULL,
    username TEXT,
    password TEXT,
    secret TEXT,
    country TEXT NOT NULL,
    latencyMs INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'standby',
    assignedAccountCount INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS api_keys (
    id TEXT PRIMARY KEY,
    apiId TEXT NOT NULL,
    apiHash TEXT NOT NULL,
    appTitle TEXT NOT NULL,
    boundProxyId TEXT,
    createdAt TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS bot_tokens (
    id TEXT PRIMARY KEY,
    botUsername TEXT NOT NULL,
    botName TEXT NOT NULL,
    token TEXT NOT NULL,
    createdAt TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS accounts (
    id TEXT PRIMARY KEY,
    phone TEXT NOT NULL,
    displayName TEXT NOT NULL,
    username TEXT NOT NULL,
    state TEXT NOT NULL,
    sessionFormat TEXT NOT NULL,
    sessionString TEXT,
    proxyId TEXT,
    apiKeyId TEXT,
    fingerprintJson TEXT NOT NULL,
    has2FA INTEGER NOT NULL DEFAULT 0,
    hasAvatar INTEGER NOT NULL DEFAULT 0,
    hasBio INTEGER NOT NULL DEFAULT 0,
    bio TEXT,
    sessionAgeDays INTEGER NOT NULL DEFAULT 1,
    warmingHours INTEGER NOT NULL DEFAULT 0,
    trustScore INTEGER NOT NULL DEFAULT 25,
    dailyAddsUsed INTEGER NOT NULL DEFAULT 0,
    dailyAddsCap INTEGER NOT NULL DEFAULT 35,
    dailyDmsUsed INTEGER NOT NULL DEFAULT 0,
    floodWaitSeconds INTEGER NOT NULL DEFAULT 0,
    quarantineUntilIso TEXT,
    spamBotSummary TEXT NOT NULL,
    lastCheckedAt TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS leads (
    id TEXT PRIMARY KEY,
    userId TEXT NOT NULL,
    username TEXT NOT NULL,
    displayName TEXT NOT NULL,
    bio TEXT NOT NULL DEFAULT '',
    phone TEXT,
    isBot INTEGER NOT NULL DEFAULT 0,
    isAdmin INTEGER NOT NULL DEFAULT 0,
    isDeleted INTEGER NOT NULL DEFAULT 0,
    hasPhoto INTEGER NOT NULL DEFAULT 0,
    isPremium INTEGER NOT NULL DEFAULT 0,
    lastSeen TEXT NOT NULL DEFAULT 'recently',
    sourceGroup TEXT NOT NULL DEFAULT '',
    recentMessage TEXT,
    aiScore INTEGER,
    aiCategory TEXT,
    aiLanguage TEXT,
    aiReason TEXT,
    inDmFallbackQueue INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS threads (
    id TEXT PRIMARY KEY,
    peerId TEXT,
    leadName TEXT NOT NULL,
    leadUsername TEXT NOT NULL,
    accountId TEXT,
    accountPhone TEXT NOT NULL,
    accountName TEXT NOT NULL,
    unreadCount INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'new',
    lastOutboundAt TEXT,
    followUpSent INTEGER NOT NULL DEFAULT 0,
    followUpStep INTEGER NOT NULL DEFAULT 0,
    notes TEXT
  );

  CREATE TABLE IF NOT EXISTS messages (
    id TEXT PRIMARY KEY,
    threadId TEXT NOT NULL,
    sender TEXT NOT NULL,
    text TEXT NOT NULL,
    timestamp TEXT NOT NULL,
    FOREIGN KEY(threadId) REFERENCES threads(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS tasks (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    module TEXT NOT NULL,
    status TEXT NOT NULL,
    progress INTEGER NOT NULL DEFAULT 0,
    total INTEGER NOT NULL DEFAULT 0,
    activeAccountPhone TEXT NOT NULL,
    algorithm TEXT,
    lastEvent TEXT NOT NULL,
    configJson TEXT
  );

  CREATE TABLE IF NOT EXISTS logs (
    id TEXT PRIMARY KEY,
    timestamp TEXT NOT NULL,
    scenario TEXT NOT NULL,
    accountPhone TEXT NOT NULL,
    actionTaken TEXT NOT NULL,
    severity TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS blacklist (
    id TEXT PRIMARY KEY,
    type TEXT NOT NULL,
    value TEXT NOT NULL,
    reason TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS daily_stats (
    date TEXT PRIMARY KEY,
    adds INTEGER NOT NULL DEFAULT 0,
    dms INTEGER NOT NULL DEFAULT 0,
    scrapes INTEGER NOT NULL DEFAULT 0,
    errors INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS scheduled_posts (
    id TEXT PRIMARY KEY,
    botId TEXT NOT NULL,
    chatId TEXT NOT NULL,
    text TEXT NOT NULL,
    mediaUrl TEXT,
    buttonText TEXT,
    buttonUrl TEXT,
    scheduleAtIso TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    lastError TEXT
  );
`);

const MIGRATIONS = [
  'ALTER TABLE tasks ADD COLUMN configJson TEXT',
  'ALTER TABLE accounts ADD COLUMN bio TEXT',
  'ALTER TABLE threads ADD COLUMN lastOutboundAt TEXT',
  'ALTER TABLE threads ADD COLUMN followUpSent INTEGER NOT NULL DEFAULT 0',
  'ALTER TABLE threads ADD COLUMN followUpStep INTEGER NOT NULL DEFAULT 0',
  'ALTER TABLE threads ADD COLUMN notes TEXT',
  'ALTER TABLE proxies ADD COLUMN secret TEXT',
];
for (const sql of MIGRATIONS) {
  try {
    db.exec(sql);
  } catch {
    // Column already exists
  }
}

runOmniSuiteMigrations(db);

const DEFAULT_SCHEDULE: WorkSchedule = {
  enabled: true,
  startHour: '09:00',
  endHour: '22:00',
  timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
  activeDays: ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس'],
};

const DEFAULT_AUTO_WARMER: AutoWarmerConfig = {
  enabled: false,
  intervalMinutes: 30,
  channels: ['@telegram', '@durov'],
  reactEmoji: '👍',
  enableP2pAiChat: true,
  lastRunIso: null,
};

export function getSetting<T>(key: string, fallback: T): T {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value?: string } | undefined;
  if (!row?.value) return fallback;
  try {
    return JSON.parse(row.value) as T;
  } catch {
    return fallback;
  }
}

export function setSetting(key: string, value: unknown): void {
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(
    key,
    JSON.stringify(value)
  );
  notifyStateChanged();
}

export function getExecutionMode(): ExecutionMode {
  return getSetting<ExecutionMode>('executionMode', 'balanced');
}

export function getKillSwitch(): boolean {
  return getSetting<boolean>('killSwitchTriggered', false);
}

export function getSchedule(): WorkSchedule {
  return getSetting<WorkSchedule>('schedule', DEFAULT_SCHEDULE);
}

export function getFollowUpRule(): FollowUpRule {
  return getSetting<FollowUpRule>('followUpRule', {
    enabled: false,
    delayHours: 24,
    message: '',
    steps: [],
  });
}

export function getAutoResponderRule(): AutoResponderRule {
  return getSetting<AutoResponderRule>('autoResponderRule', {
    enabled: false,
    promptContext: 'أجب بلباقة واحترافية ووضح تفاصيل الخدمة وساعات العمل.',
  });
}

export function getAutoWarmerConfig(): AutoWarmerConfig {
  return getSetting<AutoWarmerConfig>('autoWarmerConfig', DEFAULT_AUTO_WARMER);
}

export const DEFAULT_EXTENDED_SYSTEM_SETTINGS = {
  connectionTimeoutMs: 5000,
  proxyRetryCount: 2,
  maxParallelWorkers: 8,
  globalDelayMinMs: 1200,
  globalDelayMaxMs: 3500,
  clientVersion: '10.14.5',
  autoUpdateCheck: true,
  lastUpdateCheckIso: null as string | null,
  autoProxyRotation: true,
  floodWaitErrorCap: 5,
  logsSavePath: 'data/logs',
  captchaProvider: '2captcha' as CaptchaProvider,
  captchaApiKeySealed: '',
  aiProvider: 'gemini' as AiProvider,
  aiModel: 'gemini-4-hydrogen',
  aiBaseUrl: '',
  aiApiKeySealed: '',
};

function maskKeyValue(plain: string): string {
  if (!plain) return '';
  if (plain.length <= 8) return '••••••••';
  return `${plain.slice(0, 4)}••••${plain.slice(-4)}`;
}

export function getExtendedSystemSettings() {
  const stored = getSetting<typeof DEFAULT_EXTENDED_SYSTEM_SETTINGS>(
    'extendedSystemSettings',
    DEFAULT_EXTENDED_SYSTEM_SETTINGS
  );
  const merged = { ...DEFAULT_EXTENDED_SYSTEM_SETTINGS, ...stored };
  const plainCaptcha = unsealSecret(merged.captchaApiKeySealed);
  const plainAi = unsealSecret(merged.aiApiKeySealed);

  return {
    connectionTimeoutMs: merged.connectionTimeoutMs,
    proxyRetryCount: merged.proxyRetryCount,
    maxParallelWorkers: merged.maxParallelWorkers,
    globalDelayMinMs: merged.globalDelayMinMs,
    globalDelayMaxMs: merged.globalDelayMaxMs,
    clientVersion: merged.clientVersion,
    autoUpdateCheck: merged.autoUpdateCheck,
    lastUpdateCheckIso: merged.lastUpdateCheckIso ?? null,
    autoProxyRotation: merged.autoProxyRotation,
    floodWaitErrorCap: merged.floodWaitErrorCap,
    logsSavePath: merged.logsSavePath,
    captchaProvider: merged.captchaProvider,
    hasCaptchaApiKey: Boolean(plainCaptcha),
    captchaApiKeyMasked: maskKeyValue(plainCaptcha),
    aiProvider: merged.aiProvider,
    aiModel: merged.aiModel,
    aiBaseUrl: merged.aiBaseUrl || '',
    hasAiApiKey: Boolean(plainAi),
    aiApiKeyMasked: maskKeyValue(plainAi),
  };
}

export function getUnsealedCaptchaApiKey(): string {
  const stored = getSetting<typeof DEFAULT_EXTENDED_SYSTEM_SETTINGS>(
    'extendedSystemSettings',
    DEFAULT_EXTENDED_SYSTEM_SETTINGS
  );
  return unsealSecret(stored.captchaApiKeySealed);
}

export function saveExtendedSystemSettings(
  next: Omit<typeof DEFAULT_EXTENDED_SYSTEM_SETTINGS, 'captchaApiKeySealed' | 'aiApiKeySealed'> & {
    newCaptchaApiKey?: string;
    clearCaptchaApiKey?: boolean;
    newAiApiKey?: string;
    clearAiApiKey?: boolean;
  }
) {
  const prev = {
    ...DEFAULT_EXTENDED_SYSTEM_SETTINGS,
    ...getSetting<typeof DEFAULT_EXTENDED_SYSTEM_SETTINGS>(
      'extendedSystemSettings',
      DEFAULT_EXTENDED_SYSTEM_SETTINGS
    ),
  };

  let captchaApiKeySealed = prev.captchaApiKeySealed;
  if (next.clearCaptchaApiKey) {
    captchaApiKeySealed = '';
  } else if (next.newCaptchaApiKey && next.newCaptchaApiKey.trim() && !next.newCaptchaApiKey.includes('••••')) {
    captchaApiKeySealed = sealSecret(next.newCaptchaApiKey.trim()) ?? '';
  }

  let aiApiKeySealed = prev.aiApiKeySealed;
  if (next.clearAiApiKey) {
    aiApiKeySealed = '';
  } else if (next.newAiApiKey && next.newAiApiKey.trim() && !next.newAiApiKey.includes('••••')) {
    aiApiKeySealed = sealSecret(next.newAiApiKey.trim()) ?? '';
  }

  const record = {
    connectionTimeoutMs: next.connectionTimeoutMs,
    proxyRetryCount: next.proxyRetryCount,
    maxParallelWorkers: next.maxParallelWorkers,
    globalDelayMinMs: next.globalDelayMinMs,
    globalDelayMaxMs: next.globalDelayMaxMs,
    clientVersion: next.clientVersion,
    autoUpdateCheck: next.autoUpdateCheck,
    lastUpdateCheckIso: next.lastUpdateCheckIso ?? prev.lastUpdateCheckIso ?? null,
    autoProxyRotation: next.autoProxyRotation,
    floodWaitErrorCap: next.floodWaitErrorCap,
    logsSavePath: next.logsSavePath,
    captchaProvider: next.captchaProvider,
    captchaApiKeySealed,
    aiProvider: next.aiProvider,
    aiModel: next.aiModel,
    aiBaseUrl: next.aiBaseUrl ?? '',
    aiApiKeySealed,
  };

  setSetting('extendedSystemSettings', record);
  return getExtendedSystemSettings();
}

export function incrementDailyStat(field: 'adds' | 'dms' | 'scrapes' | 'errors', amount = 1, dateStr?: string): void {
  const date = dateStr || new Date().toISOString().slice(0, 10);
  db.prepare(`INSERT OR IGNORE INTO daily_stats (date, adds, dms, scrapes, errors) VALUES (?, 0, 0, 0, 0)`).run(date);
  if (field === 'adds') {
    db.prepare('UPDATE daily_stats SET adds = adds + ? WHERE date = ?').run(amount, date);
  } else if (field === 'dms') {
    db.prepare('UPDATE daily_stats SET dms = dms + ? WHERE date = ?').run(amount, date);
  } else if (field === 'scrapes') {
    db.prepare('UPDATE daily_stats SET scrapes = scrapes + ? WHERE date = ?').run(amount, date);
  } else {
    db.prepare('UPDATE daily_stats SET errors = errors + ? WHERE date = ?').run(amount, date);
  }
  notifyStateChanged();
}

export function listDailyStats(days = 14): DailyStatEntry[] {
  const rows = db
    .prepare('SELECT date, adds, dms, scrapes, errors FROM daily_stats ORDER BY date DESC LIMIT ?')
    .all(days) as Array<Record<string, unknown>>;
  return rows
    .map((r) => ({
      date: String(r.date),
      adds: Number(r.adds),
      dms: Number(r.dms),
      scrapes: Number(r.scrapes),
      errors: Number(r.errors),
    }))
    .reverse();
}

export function listScheduledPosts(): ScheduledPostEntry[] {
  const rows = db.prepare('SELECT * FROM scheduled_posts ORDER BY scheduleAtIso ASC').all() as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: String(r.id),
    botId: String(r.botId),
    chatId: String(r.chatId),
    text: String(r.text),
    mediaUrl: r.mediaUrl ? String(r.mediaUrl) : undefined,
    buttonText: r.buttonText ? String(r.buttonText) : undefined,
    buttonUrl: r.buttonUrl ? String(r.buttonUrl) : undefined,
    scheduleAtIso: String(r.scheduleAtIso),
    status: r.status as ScheduledPostEntry['status'],
    lastError: r.lastError ? String(r.lastError) : undefined,
  }));
}

export function insertScheduledPost(post: ScheduledPostEntry): void {
  db.prepare(
    `INSERT INTO scheduled_posts (id, botId, chatId, text, mediaUrl, buttonText, buttonUrl, scheduleAtIso, status, lastError)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    post.id,
    post.botId,
    post.chatId,
    post.text,
    post.mediaUrl ?? null,
    post.buttonText ?? null,
    post.buttonUrl ?? null,
    post.scheduleAtIso,
    post.status,
    post.lastError ?? null
  );
  notifyStateChanged();
}

export function updateScheduledPostStatus(id: string, status: ScheduledPostEntry['status'], lastError?: string): void {
  db.prepare('UPDATE scheduled_posts SET status = ?, lastError = ? WHERE id = ?').run(status, lastError ?? null, id);
  notifyStateChanged();
}

export function deleteScheduledPost(id: string): void {
  db.prepare('DELETE FROM scheduled_posts WHERE id = ?').run(id);
  notifyStateChanged();
}

export function listProxies(): ProxyNode[] {
  const rows = db
    .prepare(
      `SELECT p.*, (SELECT COUNT(*) FROM accounts a WHERE a.proxyId = p.id) AS liveAssignedCount
       FROM proxies p ORDER BY p.rowid DESC`
    )
    .all() as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: String(r.id),
    protocol: r.protocol as ProxyNode['protocol'],
    host: String(r.host),
    port: Number(r.port),
    country: String(r.country),
    latencyMs: Number(r.latencyMs),
    status: r.status as ProxyNode['status'],
    assignedAccountCount: Number(r.liveAssignedCount ?? r.assignedAccountCount ?? 0),
    secret: r.secret ? '••••••••' : undefined,
  }));
}

export function getProxyById(
  id: string
): (ProxyNode & { username?: string; password?: string; secret?: string }) | null {
  const r = db
    .prepare(
      `SELECT p.*, (SELECT COUNT(*) FROM accounts a WHERE a.proxyId = p.id) AS liveAssignedCount
       FROM proxies p WHERE p.id = ?`
    )
    .get(id) as Record<string, unknown> | undefined;
  if (!r) return null;
  const pwd = unsealSecret(r.password ? String(r.password) : null);
  const sec = unsealSecret(r.secret ? String(r.secret) : null);
  return {
    id: String(r.id),
    protocol: r.protocol as ProxyNode['protocol'],
    host: String(r.host),
    port: Number(r.port),
    username: r.username ? String(r.username) : undefined,
    password: pwd || undefined,
    secret: sec || undefined,
    country: String(r.country),
    latencyMs: Number(r.latencyMs),
    status: r.status as ProxyNode['status'],
    assignedAccountCount: Number(r.liveAssignedCount ?? r.assignedAccountCount ?? 0),
  };
}

export function upsertProxy(p: ProxyNode & { username?: string; password?: string; secret?: string }): void {
  db.prepare(
    `INSERT INTO proxies (id, protocol, host, port, username, password, secret, country, latencyMs, status, assignedAccountCount)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       protocol = excluded.protocol,
       host = excluded.host,
       port = excluded.port,
       secret = COALESCE(excluded.secret, proxies.secret),
       country = excluded.country,
       latencyMs = excluded.latencyMs,
       status = excluded.status,
       assignedAccountCount = excluded.assignedAccountCount`
  ).run(
    p.id,
    p.protocol,
    p.host,
    p.port,
    p.username ?? null,
    sealSecret(p.password ?? null),
    sealSecret(p.secret && p.secret !== '••••••••' ? p.secret : null),
    p.country,
    p.latencyMs,
    p.status,
    p.assignedAccountCount
  );
  notifyStateChanged();
}

export function deleteProxy(id: string): void {
  db.prepare('UPDATE accounts SET proxyId = NULL WHERE proxyId = ?').run(id);
  db.prepare('DELETE FROM proxies WHERE id = ?').run(id);
  notifyStateChanged();
}

export function listApiKeys(maskHash = true): ApiKeyEntry[] {
  const rows = db.prepare('SELECT * FROM api_keys ORDER BY rowid DESC').all() as Array<Record<string, unknown>>;
  return rows.map((r) => {
    const rawHash = unsealSecret(String(r.apiHash));
    const masked = rawHash.length > 8 ? `${rawHash.slice(0, 4)}••••••••${rawHash.slice(-4)}` : '••••••••';
    return {
      id: String(r.id),
      apiId: String(r.apiId),
      apiHash: maskHash ? masked : rawHash,
      appTitle: String(r.appTitle),
      boundProxyId: r.boundProxyId ? String(r.boundProxyId) : null,
      createdAt: String(r.createdAt),
    };
  });
}

export function getApiKeyById(id: string): ApiKeyEntry | null {
  const r = db.prepare('SELECT * FROM api_keys WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!r) return null;
  return {
    id: String(r.id),
    apiId: String(r.apiId),
    apiHash: unsealSecret(String(r.apiHash)),
    appTitle: String(r.appTitle),
    boundProxyId: r.boundProxyId ? String(r.boundProxyId) : null,
    createdAt: String(r.createdAt),
  };
}

export function insertApiKey(k: ApiKeyEntry): void {
  db.prepare(
    'INSERT INTO api_keys (id, apiId, apiHash, appTitle, boundProxyId, createdAt) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(k.id, k.apiId, sealSecret(k.apiHash) ?? k.apiHash, k.appTitle, k.boundProxyId, k.createdAt);
  notifyStateChanged();
}

export function deleteApiKey(id: string): void {
  db.prepare('DELETE FROM api_keys WHERE id = ?').run(id);
  notifyStateChanged();
}

export function listBotTokens(): BotTokenEntry[] {
  const rows = db.prepare('SELECT * FROM bot_tokens ORDER BY rowid DESC').all() as Array<Record<string, unknown>>;
  return rows.map((r) => {
    const tok = unsealSecret(String(r.token));
    const maskedToken = tok.length > 12 ? `${tok.slice(0, 6)}••••${tok.slice(-4)}` : '••••';
    return {
      id: String(r.id),
      botUsername: String(r.botUsername),
      botName: String(r.botName),
      createdAt: String(r.createdAt),
      maskedToken,
    };
  });
}

export function getBotTokenById(id: string): StoredBotTokenRow | null {
  const r = db.prepare('SELECT * FROM bot_tokens WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!r) return null;
  const tok = unsealSecret(String(r.token));
  return {
    id: String(r.id),
    botUsername: String(r.botUsername),
    botName: String(r.botName),
    token: tok,
    maskedToken: `${tok.slice(0, 6)}••••${tok.slice(-4)}`,
    createdAt: String(r.createdAt),
  };
}

export function insertBotToken(b: StoredBotTokenRow): void {
  db.prepare(
    `INSERT INTO bot_tokens (id, botUsername, botName, token, createdAt) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET botUsername = excluded.botUsername, botName = excluded.botName, token = excluded.token`
  ).run(b.id, b.botUsername, b.botName, sealSecret(b.token) ?? b.token, b.createdAt);
  notifyStateChanged();
}

export function deleteBotToken(id: string): void {
  db.prepare('DELETE FROM bot_tokens WHERE id = ?').run(id);
  notifyStateChanged();
}

function mapAccountRow(r: Record<string, unknown>, includeSession: boolean): StoredAccountRow {
  let fp = {
    deviceModel: 'Unknown',
    systemVersion: 'Unknown',
    appVersion: '1.0.0',
    langCode: 'ar',
  };
  try {
    fp = JSON.parse(String(r.fingerprintJson));
  } catch {
    // keep fallback
  }
  const plainSession = r.sessionString ? unsealSecret(String(r.sessionString)) : '';
  const base: StoredAccountRow = {
    id: String(r.id),
    phone: String(r.phone),
    displayName: String(r.displayName),
    username: String(r.username),
    state: r.state as TelegramAccount['state'],
    sessionFormat: r.sessionFormat as TelegramAccount['sessionFormat'],
    proxyId: r.proxyId ? String(r.proxyId) : null,
    apiKeyId: r.apiKeyId ? String(r.apiKeyId) : null,
    fingerprint: fp,
    has2FA: Boolean(r.has2FA),
    hasAvatar: Boolean(r.hasAvatar),
    hasBio: Boolean(r.hasBio),
    bio: r.bio ? String(r.bio) : undefined,
    sessionAgeDays: Number(r.sessionAgeDays),
    warmingHours: Number(r.warmingHours),
    trustScore: Number(r.trustScore),
    dailyAddsUsed: Number(r.dailyAddsUsed),
    dailyAddsCap: Number(r.dailyAddsCap),
    dailyDmsUsed: Number(r.dailyDmsUsed),
    floodWaitSeconds: Number(r.floodWaitSeconds),
    quarantineUntilIso: r.quarantineUntilIso ? String(r.quarantineUntilIso) : null,
    spamBotSummary: String(r.spamBotSummary),
    lastCheckedAt: String(r.lastCheckedAt),
    hasConnectedSession: Boolean(plainSession && plainSession.length > 10),
    folderId: r.folder_id !== null && r.folder_id !== undefined ? Number(r.folder_id) : 1,
    phoneCountryCode: r.phone_country_code ? String(r.phone_country_code) : undefined,
    unfreezeDate: r.unfreeze_date ? String(r.unfreeze_date) : null,
    silentCheckStatus: r.silent_check_status ? String(r.silent_check_status) : undefined,
    appVersion: r.app_version ? String(r.app_version) : undefined,
    profileGender: r.profile_gender ? String(r.profile_gender) : undefined,
    totalInvitesCount: Number(r.total_invites_count ?? 0),
    totalDmsCount: Number(r.total_dms_count ?? 0),
    totalJoinsCount: Number(r.total_joins_count ?? 0),
  };
  if (includeSession && plainSession) {
    base.sessionString = plainSession;
  }
  return base;
}

export function listAccounts(includeSession = false): StoredAccountRow[] {
  const rows = db.prepare('SELECT * FROM accounts ORDER BY rowid DESC').all() as Array<Record<string, unknown>>;
  return rows.map((r) => mapAccountRow(r, includeSession));
}

export function getAccountById(id: string, includeSession = false): StoredAccountRow | null {
  const r = db.prepare('SELECT * FROM accounts WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  return r ? mapAccountRow(r, includeSession) : null;
}

export function upsertAccount(acc: StoredAccountRow): void {
  const folderId = acc.folderId ?? 1;
  const phoneCountryCode = acc.phoneCountryCode ?? (extractPhoneCountryCode(acc.phone) || null);
  const appVersion = acc.appVersion ?? acc.fingerprint?.appVersion ?? null;
  db.prepare(
    `INSERT INTO accounts (
      id, phone, displayName, username, state, sessionFormat, sessionString,
      proxyId, apiKeyId, fingerprintJson, has2FA, hasAvatar, hasBio, bio,
      sessionAgeDays, warmingHours, trustScore, dailyAddsUsed, dailyAddsCap,
      dailyDmsUsed, floodWaitSeconds, quarantineUntilIso, spamBotSummary, lastCheckedAt,
      folder_id, phone_country_code, unfreeze_date, silent_check_status, app_version,
      profile_gender, total_invites_count, total_dms_count, total_joins_count
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      phone = excluded.phone,
      displayName = excluded.displayName,
      username = excluded.username,
      state = excluded.state,
      sessionFormat = excluded.sessionFormat,
      sessionString = COALESCE(excluded.sessionString, accounts.sessionString),
      proxyId = excluded.proxyId,
      apiKeyId = excluded.apiKeyId,
      fingerprintJson = excluded.fingerprintJson,
      has2FA = excluded.has2FA,
      hasAvatar = excluded.hasAvatar,
      hasBio = excluded.hasBio,
      bio = COALESCE(excluded.bio, accounts.bio),
      sessionAgeDays = excluded.sessionAgeDays,
      warmingHours = excluded.warmingHours,
      trustScore = excluded.trustScore,
      dailyAddsUsed = excluded.dailyAddsUsed,
      dailyAddsCap = excluded.dailyAddsCap,
      dailyDmsUsed = excluded.dailyDmsUsed,
      floodWaitSeconds = excluded.floodWaitSeconds,
      quarantineUntilIso = excluded.quarantineUntilIso,
      spamBotSummary = excluded.spamBotSummary,
      lastCheckedAt = excluded.lastCheckedAt,
      folder_id = COALESCE(excluded.folder_id, accounts.folder_id),
      phone_country_code = COALESCE(excluded.phone_country_code, accounts.phone_country_code),
      unfreeze_date = excluded.unfreeze_date,
      silent_check_status = COALESCE(excluded.silent_check_status, accounts.silent_check_status),
      app_version = COALESCE(excluded.app_version, accounts.app_version),
      profile_gender = COALESCE(excluded.profile_gender, accounts.profile_gender),
      total_invites_count = MAX(COALESCE(accounts.total_invites_count, 0), excluded.total_invites_count),
      total_dms_count = MAX(COALESCE(accounts.total_dms_count, 0), excluded.total_dms_count),
      total_joins_count = MAX(COALESCE(accounts.total_joins_count, 0), excluded.total_joins_count)`
  ).run(
    acc.id,
    acc.phone,
    acc.displayName,
    acc.username,
    acc.state,
    acc.sessionFormat,
    sealSecret(acc.sessionString ?? null),
    acc.proxyId,
    acc.apiKeyId,
    JSON.stringify(acc.fingerprint),
    acc.has2FA ? 1 : 0,
    acc.hasAvatar ? 1 : 0,
    acc.hasBio ? 1 : 0,
    acc.bio ?? null,
    acc.sessionAgeDays,
    acc.warmingHours,
    acc.trustScore,
    acc.dailyAddsUsed,
    acc.dailyAddsCap,
    acc.dailyDmsUsed,
    acc.floodWaitSeconds,
    acc.quarantineUntilIso,
    acc.spamBotSummary,
    acc.lastCheckedAt,
    folderId,
    phoneCountryCode,
    acc.unfreezeDate ?? null,
    acc.silentCheckStatus ?? null,
    appVersion,
    acc.profileGender ?? null,
    acc.totalInvitesCount ?? 0,
    acc.totalDmsCount ?? 0,
    acc.totalJoinsCount ?? 0
  );
  notifyStateChanged();
}

export function deleteAccount(id: string): void {
  db.prepare('DELETE FROM accounts WHERE id = ?').run(id);
  notifyStateChanged();
}

export function listLeads(): AudienceLead[] {
  const rows = db.prepare('SELECT * FROM leads ORDER BY rowid DESC').all() as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: String(r.id),
    userId: String(r.userId),
    username: String(r.username),
    displayName: String(r.displayName),
    bio: String(r.bio),
    phone: r.phone ? String(r.phone) : undefined,
    isBot: Boolean(r.isBot),
    isAdmin: Boolean(r.isAdmin),
    isDeleted: Boolean(r.isDeleted),
    hasPhoto: Boolean(r.hasPhoto),
    isPremium: Boolean(r.isPremium),
    lastSeen: r.lastSeen as AudienceLead['lastSeen'],
    sourceGroup: String(r.sourceGroup),
    recentMessage: r.recentMessage ? String(r.recentMessage) : undefined,
    aiScore: r.aiScore !== null && r.aiScore !== undefined ? Number(r.aiScore) : undefined,
    aiCategory: r.aiCategory ? String(r.aiCategory) : undefined,
    aiLanguage: r.aiLanguage ? String(r.aiLanguage) : undefined,
    aiReason: r.aiReason ? String(r.aiReason) : undefined,
    inDmFallbackQueue: Boolean(r.inDmFallbackQueue),
  }));
}

export function upsertLeads(leads: AudienceLead[]): void {
  const stmt = db.prepare(
    `INSERT INTO leads (
      id, userId, username, displayName, bio, phone, isBot, isAdmin, isDeleted,
      hasPhoto, isPremium, lastSeen, sourceGroup, recentMessage,
      aiScore, aiCategory, aiLanguage, aiReason, inDmFallbackQueue
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      username = excluded.username,
      displayName = excluded.displayName,
      bio = CASE WHEN length(excluded.bio) > 0 THEN excluded.bio ELSE leads.bio END,
      phone = COALESCE(excluded.phone, leads.phone),
      hasPhoto = excluded.hasPhoto,
      isPremium = excluded.isPremium,
      lastSeen = excluded.lastSeen,
      sourceGroup = excluded.sourceGroup,
      recentMessage = COALESCE(excluded.recentMessage, leads.recentMessage),
      aiScore = COALESCE(excluded.aiScore, leads.aiScore),
      aiCategory = COALESCE(excluded.aiCategory, leads.aiCategory),
      aiLanguage = COALESCE(excluded.aiLanguage, leads.aiLanguage),
      aiReason = COALESCE(excluded.aiReason, leads.aiReason),
      inDmFallbackQueue = excluded.inDmFallbackQueue`
  );
  for (const l of leads) {
    stmt.run(
      l.id,
      l.userId,
      l.username,
      l.displayName,
      l.bio,
      l.phone ?? null,
      l.isBot ? 1 : 0,
      l.isAdmin ? 1 : 0,
      l.isDeleted ? 1 : 0,
      l.hasPhoto ? 1 : 0,
      l.isPremium ? 1 : 0,
      l.lastSeen,
      l.sourceGroup,
      l.recentMessage ?? null,
      l.aiScore ?? null,
      l.aiCategory ?? null,
      l.aiLanguage ?? null,
      l.aiReason ?? null,
      l.inDmFallbackQueue ? 1 : 0
    );
  }
  notifyStateChanged();
}

export function deleteLeadById(id: string): void {
  db.prepare('DELETE FROM leads WHERE id = ?').run(id);
  notifyStateChanged();
}

export function clearLeadsByIds(ids: string[]): void {
  const stmt = db.prepare('DELETE FROM leads WHERE id = ?');
  for (const id of ids) {
    stmt.run(id);
  }
  notifyStateChanged();
}

export function listThreads(): InboxThread[] {
  const tRows = db.prepare('SELECT * FROM threads ORDER BY rowid DESC').all() as Array<Record<string, unknown>>;
  const mStmt = db.prepare('SELECT * FROM messages WHERE threadId = ? ORDER BY rowid ASC');
  return tRows.map((r) => {
    const msgs = mStmt.all(String(r.id)) as Array<Record<string, unknown>>;
    return {
      id: String(r.id),
      peerId: r.peerId ? String(r.peerId) : undefined,
      leadName: String(r.leadName),
      leadUsername: String(r.leadUsername),
      accountId: r.accountId ? String(r.accountId) : undefined,
      accountPhone: String(r.accountPhone),
      accountName: String(r.accountName),
      unreadCount: Number(r.unreadCount),
      status: r.status as InboxThread['status'],
      lastOutboundAt: r.lastOutboundAt ? String(r.lastOutboundAt) : undefined,
      followUpSent: Boolean(r.followUpSent),
      followUpStep: r.followUpStep !== null && r.followUpStep !== undefined ? Number(r.followUpStep) : 0,
      notes: r.notes ? String(r.notes) : undefined,
      messages: msgs.map((m) => ({
        id: String(m.id),
        sender: m.sender as 'lead' | 'account',
        text: String(m.text),
        timestamp: String(m.timestamp),
      })),
    };
  });
}

export function upsertThread(
  t: Omit<InboxThread, 'messages'> & {
    peerId?: string;
    accountId?: string;
    lastOutboundAt?: string;
    followUpSent?: boolean;
    followUpStep?: number;
    notes?: string;
  }
): void {
  db.prepare(
    `INSERT INTO threads (id, peerId, leadName, leadUsername, accountId, accountPhone, accountName, unreadCount, status, lastOutboundAt, followUpSent, followUpStep, notes)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       leadName = excluded.leadName,
       leadUsername = excluded.leadUsername,
       unreadCount = excluded.unreadCount,
       status = excluded.status,
       lastOutboundAt = COALESCE(excluded.lastOutboundAt, threads.lastOutboundAt),
       followUpSent = CASE WHEN excluded.followUpSent = 1 THEN 1 ELSE threads.followUpSent END,
       followUpStep = MAX(threads.followUpStep, excluded.followUpStep),
       notes = COALESCE(excluded.notes, threads.notes)`
  ).run(
    t.id,
    t.peerId ?? null,
    t.leadName,
    t.leadUsername,
    t.accountId ?? null,
    t.accountPhone,
    t.accountName,
    t.unreadCount,
    t.status,
    t.lastOutboundAt ?? null,
    t.followUpSent ? 1 : 0,
    t.followUpStep ?? 0,
    t.notes ?? null
  );
  notifyStateChanged();
}

export function updateThreadStatus(id: string, status: InboxThread['status'], unreadCount = 0): void {
  db.prepare('UPDATE threads SET status = ?, unreadCount = ? WHERE id = ?').run(status, unreadCount, id);
  notifyStateChanged();
}

export function markThreadReadInDb(id: string): void {
  db.prepare('UPDATE threads SET unreadCount = 0 WHERE id = ?').run(id);
  notifyStateChanged();
}

export function updateThreadNotes(id: string, notes: string): void {
  db.prepare('UPDATE threads SET notes = ? WHERE id = ?').run(notes, id);
  notifyStateChanged();
}

export function markThreadOutbound(
  id: string,
  isoTime: string,
  followUpSent?: boolean,
  followUpStep?: number
): void {
  if (followUpSent === undefined && followUpStep === undefined) {
    db.prepare('UPDATE threads SET lastOutboundAt = ? WHERE id = ?').run(isoTime, id);
  } else {
    db.prepare(
      `UPDATE threads SET lastOutboundAt = ?,
       followUpSent = COALESCE(?, followUpSent),
       followUpStep = COALESCE(?, followUpStep)
       WHERE id = ?`
    ).run(
      isoTime,
      followUpSent === undefined ? null : followUpSent ? 1 : 0,
      followUpStep === undefined ? null : followUpStep,
      id
    );
  }
  notifyStateChanged();
}

export function insertMessage(
  threadId: string,
  msg: { id: string; sender: 'lead' | 'account'; text: string; timestamp: string }
): void {
  db.prepare(`INSERT OR IGNORE INTO messages (id, threadId, sender, text, timestamp) VALUES (?, ?, ?, ?, ?)`).run(
    msg.id,
    threadId,
    msg.sender,
    msg.text,
    msg.timestamp
  );
  notifyStateChanged();
}

export interface StoredTaskRow extends LiveTask {
  configJson?: string;
}

export function listTasks(includeConfig = false): StoredTaskRow[] {
  const rows = db.prepare('SELECT * FROM tasks ORDER BY rowid DESC').all() as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: String(r.id),
    title: String(r.title),
    module: r.module as LiveTask['module'],
    status: r.status as LiveTask['status'],
    progress: Number(r.progress),
    total: Number(r.total),
    activeAccountPhone: String(r.activeAccountPhone),
    algorithm: r.algorithm ? (String(r.algorithm) as LiveTask['algorithm']) : undefined,
    lastEvent: String(r.lastEvent),
    ...(includeConfig && r.configJson ? { configJson: String(r.configJson) } : {}),
  }));
}

export function upsertTask(t: StoredTaskRow): void {
  db.prepare(
    `INSERT INTO tasks (id, title, module, status, progress, total, activeAccountPhone, algorithm, lastEvent, configJson)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       status = excluded.status,
       progress = excluded.progress,
       total = excluded.total,
       activeAccountPhone = excluded.activeAccountPhone,
       lastEvent = excluded.lastEvent,
       configJson = COALESCE(excluded.configJson, tasks.configJson)`
  ).run(
    t.id,
    t.title,
    t.module,
    t.status,
    t.progress,
    t.total,
    t.activeAccountPhone,
    t.algorithm ?? null,
    t.lastEvent,
    t.configJson ?? null
  );
  notifyStateChanged();
}

export function deleteTask(id: string): void {
  db.prepare('DELETE FROM tasks WHERE id = ?').run(id);
  notifyStateChanged();
}

export function listLogs(): SystemEventLog[] {
  const rows = db.prepare('SELECT * FROM logs ORDER BY rowid DESC LIMIT 100').all() as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: String(r.id),
    timestamp: String(r.timestamp),
    scenario: r.scenario as SystemEventLog['scenario'],
    accountPhone: String(r.accountPhone),
    actionTaken: String(r.actionTaken),
    severity: r.severity as SystemEventLog['severity'],
  }));
}

export function clearAllLogs(): void {
  db.prepare('DELETE FROM logs').run();
  notifyStateChanged();
}

export function appendLogEntry(
  scenario: SystemEventLog['scenario'],
  accountPhone: string,
  actionTaken: string,
  severity: SystemEventLog['severity']
): SystemEventLog {
  const entry: SystemEventLog = {
    id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toTimeString().slice(0, 8),
    scenario,
    accountPhone,
    actionTaken,
    severity,
  };
  db.prepare('INSERT INTO logs (id, timestamp, scenario, accountPhone, actionTaken, severity) VALUES (?, ?, ?, ?, ?, ?)').run(
    entry.id,
    entry.timestamp,
    entry.scenario,
    entry.accountPhone,
    entry.actionTaken,
    entry.severity
  );
  notifyStateChanged();
  return entry;
}

export function listBlacklist(): BlacklistRule[] {
  const rows = db.prepare('SELECT * FROM blacklist ORDER BY rowid DESC').all() as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: String(r.id),
    type: r.type as BlacklistRule['type'],
    value: String(r.value),
    reason: String(r.reason),
  }));
}

export function insertBlacklistRule(rule: BlacklistRule): void {
  db.prepare('INSERT INTO blacklist (id, type, value, reason) VALUES (?, ?, ?, ?)').run(
    rule.id,
    rule.type,
    rule.value,
    rule.reason
  );
  notifyStateChanged();
}

export function deleteBlacklistRule(id: string): void {
  db.prepare('DELETE FROM blacklist WHERE id = ?').run(id);
  notifyStateChanged();
}

export function exportFullDatabaseSnapshot() {
  const rawBots = db.prepare('SELECT * FROM bot_tokens ORDER BY rowid DESC').all() as Array<Record<string, unknown>>;
  const botTokens: StoredBotTokenRow[] = rawBots.map((r) => {
    const tok = unsealSecret(String(r.token));
    return {
      id: String(r.id),
      botUsername: String(r.botUsername),
      botName: String(r.botName),
      token: tok,
      maskedToken: `${tok.slice(0, 6)}••••${tok.slice(-4)}`,
      createdAt: String(r.createdAt),
    };
  });
  const rawProxies = listProxies().map((p) => {
    const full = getProxyById(p.id);
    return full ?? p;
  });
  return {
    version: 4,
    exportedAt: new Date().toISOString(),
    executionMode: getExecutionMode(),
    schedule: getSchedule(),
    followUpRule: getFollowUpRule(),
    autoResponderRule: getAutoResponderRule(),
    autoWarmerConfig: getAutoWarmerConfig(),
    proxies: rawProxies,
    apiKeys: listApiKeys(false),
    botTokens,
    accounts: listAccounts(true),
    leads: listLeads(),
    blacklist: listBlacklist(),
    threads: listThreads(),
    dailyStats: listDailyStats(30),
  };
}

export function restoreFullDatabaseSnapshot(snapshot: {
  executionMode?: ExecutionMode;
  schedule?: WorkSchedule;
  followUpRule?: FollowUpRule;
  autoResponderRule?: AutoResponderRule;
  autoWarmerConfig?: AutoWarmerConfig;
  proxies?: Array<ProxyNode & { username?: string; password?: string; secret?: string }>;
  apiKeys?: ApiKeyEntry[];
  botTokens?: StoredBotTokenRow[];
  accounts?: StoredAccountRow[];
  leads?: AudienceLead[];
  blacklist?: BlacklistRule[];
  threads?: InboxThread[];
  dailyStats?: DailyStatEntry[];
}): void {
  if (snapshot.executionMode) setSetting('executionMode', snapshot.executionMode);
  if (snapshot.schedule) setSetting('schedule', snapshot.schedule);
  if (snapshot.followUpRule) setSetting('followUpRule', snapshot.followUpRule);
  if (snapshot.autoResponderRule) setSetting('autoResponderRule', snapshot.autoResponderRule);
  if (snapshot.autoWarmerConfig) setSetting('autoWarmerConfig', snapshot.autoWarmerConfig);
  if (Array.isArray(snapshot.proxies)) {
    for (const p of snapshot.proxies) upsertProxy(p);
  }
  if (Array.isArray(snapshot.apiKeys)) {
    for (const k of snapshot.apiKeys) {
      if (!getApiKeyById(k.id)) insertApiKey(k);
    }
  }
  if (Array.isArray(snapshot.botTokens)) {
    for (const b of snapshot.botTokens) {
      if (b.token) insertBotToken(b);
    }
  }
  if (Array.isArray(snapshot.accounts)) {
    for (const a of snapshot.accounts) upsertAccount(a);
  }
  if (Array.isArray(snapshot.leads)) {
    upsertLeads(snapshot.leads);
  }
  if (Array.isArray(snapshot.blacklist)) {
    for (const b of snapshot.blacklist) {
      db.prepare('INSERT OR IGNORE INTO blacklist (id, type, value, reason) VALUES (?, ?, ?, ?)').run(
        b.id,
        b.type,
        b.value,
        b.reason
      );
    }
  }
  if (Array.isArray(snapshot.threads)) {
    for (const t of snapshot.threads) {
      upsertThread(t);
      if (Array.isArray(t.messages)) {
        for (const m of t.messages) insertMessage(t.id, m);
      }
    }
  }
  if (Array.isArray(snapshot.dailyStats)) {
    for (const st of snapshot.dailyStats) {
      db.prepare(
        `INSERT INTO daily_stats (date, adds, dms, scrapes, errors) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(date) DO UPDATE SET adds = MAX(adds, excluded.adds), dms = MAX(dms, excluded.dms), scrapes = MAX(scrapes, excluded.scrapes)`
      ).run(st.date, st.adds, st.dms, st.scrapes, st.errors);
    }
  }
  notifyStateChanged();
}

// ==========================================
// DB-14: Account Folders
// ==========================================
export function listAccountFolders(): AccountFolder[] {
  const rows = db
    .prepare(
      `SELECT f.*, (SELECT COUNT(*) FROM accounts a WHERE COALESCE(a.folder_id, 1) = f.id) AS accountCount
       FROM account_folders f ORDER BY f.is_system DESC, f.id ASC`
    )
    .all() as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: Number(r.id),
    name: String(r.name),
    color: String(r.color || '#0284c7'),
    isSystem: Boolean(r.is_system),
    accountCount: Number(r.accountCount ?? 0),
    createdAt: r.created_at ? String(r.created_at) : undefined,
  }));
}

export function createAccountFolder(name: string, color = '#0284c7'): AccountFolder {
  const cleanName = name.trim().slice(0, 48);
  if (!cleanName) throw new Error('اسم المجلد مطلوب.');
  const cleanColor = /^#[0-9a-fA-F]{6}$/.test(color) ? color : '#0284c7';
  const info = db
    .prepare('INSERT INTO account_folders (name, color, is_system) VALUES (?, ?, 0)')
    .run(cleanName, cleanColor);
  notifyStateChanged();
  return {
    id: Number(info.lastInsertRowid),
    name: cleanName,
    color: cleanColor,
    isSystem: false,
    accountCount: 0,
  };
}

export function deleteAccountFolder(id: number): void {
  const row = db.prepare('SELECT id, is_system FROM account_folders WHERE id = ?').get(id) as
    | { id: number; is_system: number }
    | undefined;
  if (!row) throw new Error('المجلد غير موجود.');
  if (row.is_system === 1) {
    throw new Error('لا يمكن حذف المجلدات الأساسية للنظام.');
  }
  db.prepare('UPDATE accounts SET folder_id = 1 WHERE folder_id = ?').run(id);
  db.prepare('DELETE FROM account_folders WHERE id = ?').run(id);
  notifyStateChanged();
}

export function moveAccountsToFolder(accountIds: string[], folderId: number): number {
  const folder = db.prepare('SELECT id FROM account_folders WHERE id = ?').get(folderId) as { id: number } | undefined;
  if (!folder) throw new Error('المجلد الهدف غير موجود.');
  const stmt = db.prepare('UPDATE accounts SET folder_id = ? WHERE id = ?');
  let changed = 0;
  for (const id of accountIds) {
    const res = stmt.run(folderId, id);
    changed += Number(res.changes ?? 0);
  }
  if (changed > 0) notifyStateChanged();
  return changed;
}

// ==========================================
// DB-15: Device Fingerprints Database
// ==========================================
export function listFingerprints(maskHash = true): DeviceFingerprintRecord[] {
  const rows = db.prepare('SELECT * FROM fingerprints_db ORDER BY id DESC').all() as Array<Record<string, unknown>>;
  return rows.map((r) => {
    const plainHash = r.api_hash ? unsealSecret(String(r.api_hash)) : '';
    return {
      id: Number(r.id),
      name: String(r.name),
      platform: r.platform as DeviceFingerprintRecord['platform'],
      apiId: r.api_id !== null && r.api_id !== undefined ? Number(r.api_id) : null,
      hasApiHash: Boolean(plainHash),
      apiHashMasked: maskHash ? maskKeyValue(plainHash) : plainHash,
      deviceModel: String(r.device_model),
      systemVersion: String(r.system_version),
      appVersion: String(r.app_version),
      systemLangCode: String(r.system_lang_code),
      langPack: String(r.lang_pack),
      langCode: String(r.lang_code),
      timezone: String(r.timezone),
      paramsJson: r.params_json ? String(r.params_json) : '{}',
      createdAt: String(r.created_at ?? ''),
    };
  });
}

export function getFingerprintById(
  id: number,
  includeSecret = false
): (DeviceFingerprintRecord & { apiHashPlain?: string }) | null {
  const r = db.prepare('SELECT * FROM fingerprints_db WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!r) return null;
  const plainHash = r.api_hash ? unsealSecret(String(r.api_hash)) : '';
  return {
    id: Number(r.id),
    name: String(r.name),
    platform: r.platform as DeviceFingerprintRecord['platform'],
    apiId: r.api_id !== null && r.api_id !== undefined ? Number(r.api_id) : null,
    hasApiHash: Boolean(plainHash),
    apiHashMasked: maskKeyValue(plainHash),
    ...(includeSecret && plainHash ? { apiHashPlain: plainHash } : {}),
    deviceModel: String(r.device_model),
    systemVersion: String(r.system_version),
    appVersion: String(r.app_version),
    systemLangCode: String(r.system_lang_code),
    langPack: String(r.lang_pack),
    langCode: String(r.lang_code),
    timezone: String(r.timezone),
    paramsJson: r.params_json ? String(r.params_json) : '{}',
    createdAt: String(r.created_at ?? ''),
  };
}

export function insertFingerprint(fp: {
  name: string;
  platform: DeviceFingerprintRecord['platform'];
  apiId: number | null;
  apiHash: string | null;
  deviceModel: string;
  systemVersion: string;
  appVersion: string;
  systemLangCode: string;
  langPack: string;
  langCode: string;
  timezone: string;
  paramsJson: string;
}): DeviceFingerprintRecord {
  const sealedHash = fp.apiHash ? sealSecret(fp.apiHash) : null;
  const info = db
    .prepare(
      `INSERT INTO fingerprints_db (
        name, platform, api_id, api_hash, device_model, system_version,
        app_version, system_lang_code, lang_pack, lang_code, timezone, params_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      fp.name,
      fp.platform,
      fp.apiId,
      sealedHash,
      fp.deviceModel,
      fp.systemVersion,
      fp.appVersion,
      fp.systemLangCode,
      fp.langPack,
      fp.langCode,
      fp.timezone,
      fp.paramsJson
    );
  notifyStateChanged();
  return getFingerprintById(Number(info.lastInsertRowid), false)!;
}

export function deleteFingerprint(id: number): void {
  db.prepare('DELETE FROM fingerprints_db WHERE id = ?').run(id);
  notifyStateChanged();
}

// ==========================================
// DB-16: SMS Registration Tasks & Provider Secrets
// ==========================================
export function getSmsProviderConfig(provider?: SmsProviderId): SmsProviderConfigSummary {
  const stored = getSetting<{ provider: SmsProviderId; keysSealed: Partial<Record<SmsProviderId, string>> }>(
    'smsProviderConfig',
    { provider: 'sms-activate', keysSealed: {} }
  );
  const activeProvider = provider || stored.provider || 'sms-activate';
  const plainKey = unsealSecret(stored.keysSealed?.[activeProvider]);
  return {
    provider: activeProvider,
    hasApiKey: Boolean(plainKey),
    apiKeyMasked: maskKeyValue(plainKey),
  };
}

export function getUnsealedSmsApiKey(provider: SmsProviderId): string {
  const stored = getSetting<{ provider: SmsProviderId; keysSealed: Partial<Record<SmsProviderId, string>> }>(
    'smsProviderConfig',
    { provider: 'sms-activate', keysSealed: {} }
  );
  return unsealSecret(stored.keysSealed?.[provider]);
}

export function saveSmsProviderApiKey(provider: SmsProviderId, apiKey: string | undefined, clear = false): SmsProviderConfigSummary {
  const stored = getSetting<{ provider: SmsProviderId; keysSealed: Partial<Record<SmsProviderId, string>> }>(
    'smsProviderConfig',
    { provider: 'sms-activate', keysSealed: {} }
  );
  const keysSealed = { ...(stored.keysSealed || {}) };
  if (clear) {
    delete keysSealed[provider];
  } else if (apiKey && apiKey.trim() && !apiKey.includes('••••')) {
    keysSealed[provider] = sealSecret(apiKey.trim()) ?? '';
  }
  setSetting('smsProviderConfig', { provider, keysSealed });
  return getSmsProviderConfig(provider);
}

export function listSmsRegistrationTasks(): SmsRegistrationTask[] {
  const rows = db
    .prepare('SELECT * FROM sms_registration_tasks ORDER BY id DESC LIMIT 50')
    .all() as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: Number(r.id),
    provider: r.provider as SmsRegistrationTask['provider'],
    country: String(r.country),
    operator: r.operator ? String(r.operator) : 'any',
    phoneNumber: r.phone_number ? String(r.phone_number) : '',
    activationId: r.activation_id ? String(r.activation_id) : '',
    status: r.status as SmsRegistrationTask['status'],
    password2fa: r.password_2fa ? '••••••••' : undefined,
    fingerprintId: r.fingerprint_id !== null && r.fingerprint_id !== undefined ? Number(r.fingerprint_id) : null,
    accountId: r.account_id ? String(r.account_id) : null,
    cost: Number(r.cost ?? 0),
    errorMessage: r.error_message ? String(r.error_message) : undefined,
    createdAt: String(r.created_at ?? ''),
  }));
}

export function getSmsRegistrationTaskRaw(id: number): (SmsRegistrationTask & { rawPassword2fa?: string }) | null {
  const r = db.prepare('SELECT * FROM sms_registration_tasks WHERE id = ?').get(id) as
    | Record<string, unknown>
    | undefined;
  if (!r) return null;
  const plain2fa = r.password_2fa ? unsealSecret(String(r.password_2fa)) : '';
  return {
    id: Number(r.id),
    provider: r.provider as SmsRegistrationTask['provider'],
    country: String(r.country),
    operator: r.operator ? String(r.operator) : 'any',
    phoneNumber: r.phone_number ? String(r.phone_number) : '',
    activationId: r.activation_id ? String(r.activation_id) : '',
    status: r.status as SmsRegistrationTask['status'],
    password2fa: plain2fa ? '••••••••' : undefined,
    rawPassword2fa: plain2fa || undefined,
    fingerprintId: r.fingerprint_id !== null && r.fingerprint_id !== undefined ? Number(r.fingerprint_id) : null,
    accountId: r.account_id ? String(r.account_id) : null,
    cost: Number(r.cost ?? 0),
    errorMessage: r.error_message ? String(r.error_message) : undefined,
    createdAt: String(r.created_at ?? ''),
  };
}

export function insertSmsRegistrationTask(task: {
  provider: SmsProviderId;
  country: string;
  operator: string;
  phoneNumber: string;
  activationId: string;
  status: SmsRegistrationTask['status'];
  password2fa?: string;
  fingerprintId: number | null;
  cost: number;
}): number {
  const sealed2fa = task.password2fa?.trim() ? sealSecret(task.password2fa.trim()) : null;
  const info = db
    .prepare(
      `INSERT INTO sms_registration_tasks (
        provider, country, operator, phone_number, activation_id, status,
        password_2fa, fingerprint_id, cost
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      task.provider,
      task.country,
      task.operator,
      task.phoneNumber,
      task.activationId,
      task.status,
      sealed2fa,
      task.fingerprintId,
      task.cost
    );
  notifyStateChanged();
  return Number(info.lastInsertRowid);
}

export function updateSmsRegistrationTask(
  id: number,
  patch: {
    status?: SmsRegistrationTask['status'];
    accountId?: string | null;
    errorMessage?: string | null;
  }
): void {
  const current = db.prepare('SELECT status, account_id, error_message FROM sms_registration_tasks WHERE id = ?').get(id) as
    | { status: string; account_id: string | null; error_message: string | null }
    | undefined;
  if (!current) return;
  db.prepare(
    'UPDATE sms_registration_tasks SET status = ?, account_id = ?, error_message = ? WHERE id = ?'
  ).run(
    patch.status ?? current.status,
    patch.accountId !== undefined ? patch.accountId : current.account_id,
    patch.errorMessage !== undefined ? patch.errorMessage : current.error_message,
    id
  );
  notifyStateChanged();
}

// ==========================================
// DB-18: Account Contacts
// ==========================================
export function listAccountContacts(accountId: string): AccountContactEntry[] {
  const rows = db
    .prepare('SELECT * FROM account_contacts WHERE account_id = ? ORDER BY id DESC')
    .all(accountId) as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: Number(r.id),
    accountId: String(r.account_id),
    phone: String(r.phone),
    firstName: String(r.first_name ?? ''),
    lastName: String(r.last_name ?? ''),
    isMutual: Boolean(r.is_mutual),
    createdAt: String(r.created_at ?? ''),
  }));
}

export function upsertAccountContacts(
  accountId: string,
  contacts: Array<{ phone: string; firstName: string; lastName: string; isMutual?: boolean }>
): number {
  const stmt = db.prepare(
    `INSERT INTO account_contacts (account_id, phone, first_name, last_name, is_mutual)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(account_id, phone) DO UPDATE SET
       first_name = excluded.first_name,
       last_name = excluded.last_name,
       is_mutual = MAX(account_contacts.is_mutual, excluded.is_mutual)`
  );
  let count = 0;
  for (const c of contacts) {
    stmt.run(accountId, c.phone, c.firstName, c.lastName, c.isMutual ? 1 : 0);
    count += 1;
  }
  notifyStateChanged();
  return count;
}

export function deleteAccountContact(id: number): void {
  db.prepare('DELETE FROM account_contacts WHERE id = ?').run(id);
  notifyStateChanged();
}

// ==========================================
// DB-21: Gradual Warming Plans (14 / 21 / 30 days)
// ==========================================
function mapWarmingPlanRow(r: Record<string, unknown>): WarmingPlanProgress {
  const planType = (['14d', '21d', '30d'].includes(String(r.plan_type))
    ? String(r.plan_type)
    : '14d') as WarmingPlanType;
  let dailyMatrix: WarmingDaySpec[] = [];
  if (r.daily_matrix_json) {
    try {
      dailyMatrix = JSON.parse(String(r.daily_matrix_json)) as WarmingDaySpec[];
    } catch {
      dailyMatrix = [];
    }
  }
  if (!Array.isArray(dailyMatrix) || dailyMatrix.length === 0) {
    dailyMatrix = buildGradualWarmingMatrix(planType);
  }
  return {
    id: Number(r.id),
    accountId: String(r.account_id),
    planType,
    currentDay: Number(r.current_day ?? 1),
    totalDays: Number(r.total_days ?? dailyMatrix.length),
    dailyMatrix,
    lastExecutedAt: r.last_executed_at ? String(r.last_executed_at) : null,
    isCompleted: Boolean(r.is_completed),
  };
}

export function listWarmingPlans(): WarmingPlanProgress[] {
  const rows = db.prepare('SELECT * FROM warming_plan_progress ORDER BY id DESC').all() as Array<Record<string, unknown>>;
  return rows.map(mapWarmingPlanRow);
}

export function getWarmingPlanByAccount(accountId: string): WarmingPlanProgress | null {
  const row = db
    .prepare('SELECT * FROM warming_plan_progress WHERE account_id = ?')
    .get(String(accountId)) as Record<string, unknown> | undefined;
  return row ? mapWarmingPlanRow(row) : null;
}

export function upsertWarmingPlan(
  accountId: string,
  planType: WarmingPlanType,
  patch?: { currentDay?: number; lastExecutedAt?: string | null; isCompleted?: boolean }
): WarmingPlanProgress {
  const existing = getWarmingPlanByAccount(accountId);
  const totalDays = getWarmingPlanTotalDays(planType);
  const matrix =
    existing && existing.planType === planType && existing.dailyMatrix.length === totalDays
      ? existing.dailyMatrix
      : buildGradualWarmingMatrix(planType);

  const currentDay = Math.max(1, Math.min(totalDays, patch?.currentDay ?? (existing?.planType === planType ? existing.currentDay : 1)));
  const lastExecutedAt =
    patch?.lastExecutedAt !== undefined
      ? patch.lastExecutedAt
      : existing?.planType === planType
      ? existing.lastExecutedAt
      : null;
  const isCompleted =
    patch?.isCompleted !== undefined
      ? patch.isCompleted
      : existing?.planType === planType
      ? existing.isCompleted
      : false;

  db.prepare(
    `INSERT INTO warming_plan_progress (
      account_id, plan_type, current_day, total_days, daily_matrix_json, last_executed_at, is_completed
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(account_id) DO UPDATE SET
      plan_type = excluded.plan_type,
      current_day = excluded.current_day,
      total_days = excluded.total_days,
      daily_matrix_json = excluded.daily_matrix_json,
      last_executed_at = excluded.last_executed_at,
      is_completed = excluded.is_completed`
  ).run(
    String(accountId),
    planType,
    currentDay,
    totalDays,
    JSON.stringify(matrix),
    lastExecutedAt,
    isCompleted ? 1 : 0
  );
  notifyStateChanged();
  return getWarmingPlanByAccount(accountId)!;
}

export function deleteWarmingPlan(accountId: string): void {
  db.prepare('DELETE FROM warming_plan_progress WHERE account_id = ?').run(String(accountId));
  notifyStateChanged();
}

export function incrementAccountJoinCount(accountId: string, amount = 1): void {
  db.prepare(
    'UPDATE accounts SET total_joins_count = COALESCE(total_joins_count, 0) + ? WHERE id = ?'
  ).run(amount, String(accountId));
  notifyStateChanged();
}

export function getFullClientState() {
  return {
    executionMode: getExecutionMode(),
    killSwitchTriggered: getKillSwitch(),
    schedule: getSchedule(),
    followUpRule: getFollowUpRule(),
    autoResponderRule: getAutoResponderRule(),
    autoWarmerConfig: getAutoWarmerConfig(),
    accounts: listAccounts(false),
    accountFolders: listAccountFolders(),
    fingerprints: listFingerprints(true),
    warmingPlans: listWarmingPlans(),
    apiKeys: listApiKeys(true),
    botTokens: listBotTokens(),
    proxies: listProxies(),
    leads: listLeads(),
    threads: listThreads(),
    tasks: listTasks(),
    logs: listLogs(),
    blacklist: listBlacklist(),
    dailyStats: listDailyStats(14),
    scheduledPosts: listScheduledPosts(),
  };
}
