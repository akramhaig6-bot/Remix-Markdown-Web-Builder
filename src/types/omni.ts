export type ExecutionMode = 'conservative' | 'balanced' | 'aggressive';

export type AccountState =
  | 'Active'
  | 'Warming'
  | 'FloodWait'
  | 'Quarantined'
  | 'PeerFlood'
  | 'Frozen'
  | 'Proxy Dead'
  | 'Session Revoked'
  | 'Banned';

export type SessionFormat = 'Telethon' | 'Pyrogram' | 'JSON' | 'TData' | 'StringSession';

export type RotationAlgorithm = 'round-robin' | 'dynamic-batch' | 'weighted-health';

export type ExtractionMode =
  | 'public_list'
  | 'message_history'
  | 'channel_comments'
  | 'alpha_numeric'
  | 'admins_only';

export type LastSeenWindow = 'online' | '24h' | '3d' | 'week' | 'recently' | 'all';

export type ModuleId =
  | 'command'
  | 'vault'
  | 'warmer'
  | 'scraper'
  | 'audience'
  | 'adder'
  | 'outreach'
  | 'growth'
  | 'analytics'
  | 'infrastructure';

export interface DeviceFingerprint {
  deviceModel: string;
  systemVersion: string;
  appVersion: string;
  langCode: string;
  systemLangCode?: string;
  langPack?: string;
  timezone?: string;
}

export interface TelegramAccount {
  id: string;
  phone: string;
  displayName: string;
  username: string;
  state: AccountState;
  sessionFormat: SessionFormat;
  proxyId: string | null;
  apiKeyId: string | null;
  fingerprint: DeviceFingerprint;
  has2FA: boolean;
  hasAvatar: boolean;
  hasBio: boolean;
  bio?: string;
  sessionAgeDays: number;
  warmingHours: number;
  trustScore: number;
  dailyAddsUsed: number;
  dailyAddsCap: number;
  dailyDmsUsed: number;
  floodWaitSeconds: number;
  quarantineUntilIso: string | null;
  spamBotSummary: string;
  lastCheckedAt: string;
  hasConnectedSession?: boolean;
  folderId?: number;
  phoneCountryCode?: string;
  unfreezeDate?: string | null;
  silentCheckStatus?: string;
  appVersion?: string;
  profileGender?: string;
  totalInvitesCount?: number;
  totalDmsCount?: number;
  totalJoinsCount?: number;
}

export interface ApiKeyEntry {
  id: string;
  apiId: string;
  apiHash: string;
  appTitle: string;
  boundProxyId: string | null;
  createdAt: string;
}

export interface BotTokenSummary {
  id: string;
  botUsername: string;
  botName: string;
  createdAt: string;
  maskedToken: string;
}

export interface ProxyNode {
  id: string;
  protocol: 'SOCKS5' | 'HTTP' | 'MTProto';
  host: string;
  port: number;
  country: string;
  latencyMs: number;
  status: 'online' | 'dead' | 'standby';
  assignedAccountCount: number;
  secret?: string;
}

export interface AudienceLead {
  id: string;
  userId: string;
  username: string;
  displayName: string;
  bio: string;
  phone?: string;
  isBot: boolean;
  isAdmin: boolean;
  isDeleted: boolean;
  hasPhoto: boolean;
  isPremium: boolean;
  lastSeen: Exclude<LastSeenWindow, 'all'>;
  sourceGroup: string;
  recentMessage?: string;
  aiScore?: number;
  aiCategory?: string;
  aiLanguage?: string;
  aiReason?: string;
  inDmFallbackQueue: boolean;
}

export interface AudienceFilterCriteria {
  searchQuery: string;
  excludeBots: boolean;
  excludeAdmins: boolean;
  excludeDeleted: boolean;
  requireUsername: boolean;
  requirePhoto: boolean;
  premiumOnly: boolean;
  lastSeenWindow: LastSeenWindow;
  blockedKeywords: string[];
  excludeGlobalBlacklist: boolean;
  minAiScore?: number;
  aiLanguage?: string;
}

export interface InboxMessage {
  id: string;
  sender: 'lead' | 'account';
  text: string;
  timestamp: string;
}

export interface InboxThread {
  id: string;
  peerId?: string;
  leadName: string;
  leadUsername: string;
  accountId?: string;
  accountPhone: string;
  accountName: string;
  unreadCount: number;
  status: 'new' | 'replied' | 'converted';
  lastOutboundAt?: string;
  followUpSent?: boolean;
  followUpStep?: number;
  notes?: string;
  messages: InboxMessage[];
}

export interface LiveTask {
  id: string;
  title: string;
  module: ModuleId;
  status: 'running' | 'paused' | 'suspended' | 'scheduled_sleep' | 'completed';
  progress: number;
  total: number;
  activeAccountPhone: string;
  algorithm?: RotationAlgorithm;
  lastEvent: string;
}

export interface SystemEventLog {
  id: string;
  timestamp: string;
  scenario: 'FloodWaitError' | 'PeerFloodError' | 'UserPrivacyRestrictedError' | 'ProxyDrop' | 'DailyCap' | 'System';
  accountPhone: string;
  actionTaken: string;
  severity: 'info' | 'warning' | 'critical' | 'success';
}

export interface BlacklistRule {
  id: string;
  type: 'keyword' | 'userId' | 'username';
  value: string;
  reason: string;
}

export interface WorkSchedule {
  enabled: boolean;
  startHour: string;
  endHour: string;
  timezone: string;
  activeDays: string[];
}

export interface FollowUpStep {
  delayHours: number;
  message: string;
}

export interface FollowUpRule {
  enabled: boolean;
  delayHours: number;
  message: string;
  steps?: FollowUpStep[];
}

export interface AutoResponderRule {
  enabled: boolean;
  promptContext: string;
}

export interface AutoWarmerConfig {
  enabled: boolean;
  intervalMinutes: number;
  channels: string[];
  reactEmoji: string;
  enableP2pAiChat: boolean;
  lastRunIso?: string | null;
}

export interface DailyStatEntry {
  date: string;
  adds: number;
  dms: number;
  scrapes: number;
  errors: number;
}

export interface ScheduledPostEntry {
  id: string;
  botId: string;
  chatId: string;
  text: string;
  mediaUrl?: string;
  buttonText?: string;
  buttonUrl?: string;
  scheduleAtIso: string;
  status: 'pending' | 'sent' | 'failed';
  lastError?: string;
}

export interface RealTelemetry {
  memoryMb: number;
  avgPingMs: number;
  dcs: Array<{ dc: string; host: string; latencyMs: number; ok: boolean }>;
  activeWorkers: number;
  maxWorkers: number;
  uptimeSeconds: number;
}

export type CaptchaProvider = '2captcha' | 'anti-captcha' | 'capmonster';
export type AiProvider = 'gemini' | 'openai' | 'anthropic' | 'custom';

export interface ExtendedSystemSettings {
  connectionTimeoutMs: number;
  proxyRetryCount: number;
  maxParallelWorkers: number;
  globalDelayMinMs: number;
  globalDelayMaxMs: number;
  clientVersion: string;
  autoUpdateCheck: boolean;
  lastUpdateCheckIso?: string | null;
  autoProxyRotation: boolean;
  floodWaitErrorCap: number;
  logsSavePath: string;
  captchaProvider: CaptchaProvider;
  hasCaptchaApiKey: boolean;
  captchaApiKeyMasked: string;
  aiProvider: AiProvider;
  aiModel: string;
  aiBaseUrl?: string;
  hasAiApiKey: boolean;
  aiApiKeyMasked: string;
}

export interface ExtendedSystemSettingsUpdatePayload {
  connectionTimeoutMs?: number;
  proxyRetryCount?: number;
  maxParallelWorkers?: number;
  globalDelayMinMs?: number;
  globalDelayMaxMs?: number;
  clientVersion?: string;
  autoUpdateCheck?: boolean;
  autoProxyRotation?: boolean;
  floodWaitErrorCap?: number;
  logsSavePath?: string;
  captchaProvider?: CaptchaProvider;
  captchaApiKey?: string;
  clearCaptchaApiKey?: boolean;
  aiProvider?: AiProvider;
  aiModel?: string;
  aiBaseUrl?: string;
  aiApiKey?: string;
  clearAiApiKey?: boolean;
}

export interface ProxyPoolProbeEntry {
  id: string;
  rawLine: string;
  canonicalKey: string;
  protocol: 'SOCKS5' | 'HTTP';
  host: string;
  port: number;
  username?: string;
  password?: string;
  status: 'unique' | 'duplicate' | 'error';
  proxyType: 'rotational' | 'sticky' | 'unknown';
  exitIps: string[];
  probesSent: number;
  probesSucceeded: number;
  rotationRatePct: number;
  avgLatencyMs: number;
  probeMode: 'exit_ip_verified' | 'handshake_only' | 'error';
  error?: string;
}

export interface ProxyPoolCheckSummary {
  totalInputCount: number;
  uniqueCount: number;
  duplicateCount: number;
  errorCount: number;
  rotationalCount: number;
  stickyCount: number;
  uniquenessRatio: number;
  results: ProxyPoolProbeEntry[];
  uniqueExportLines: string[];
}

export interface AccountFolder {
  id: number;
  name: string;
  color: string;
  isSystem: boolean;
  accountCount: number;
  createdAt?: string;
}

export interface DeviceFingerprintRecord {
  id: number;
  name: string;
  platform: 'Android' | 'iOS' | 'Desktop' | 'macOS' | 'Web';
  apiId: number | null;
  hasApiHash: boolean;
  apiHashMasked: string;
  deviceModel: string;
  systemVersion: string;
  appVersion: string;
  systemLangCode: string;
  langPack: string;
  langCode: string;
  timezone: string;
  paramsJson: string;
  createdAt: string;
}

export interface SmsRegistrationTask {
  id: number;
  provider: 'sms-activate' | '5sim' | 'vak-sms';
  country: string;
  operator: string;
  phoneNumber: string;
  activationId: string;
  status: 'pending_sms' | 'code_received' | 'completed' | 'cancelled' | 'error';
  password2fa?: string;
  fingerprintId: number | null;
  accountId: string | null;
  cost: number;
  errorMessage?: string;
  createdAt: string;
}

export interface SmsProviderConfigSummary {
  provider: 'sms-activate' | '5sim' | 'vak-sms';
  hasApiKey: boolean;
  apiKeyMasked: string;
}

export interface AccountContactEntry {
  id: number;
  accountId: string;
  phone: string;
  firstName: string;
  lastName: string;
  isMutual: boolean;
  createdAt: string;
}

export type WarmingPlanType = '14d' | '21d' | '30d';

export interface WarmingDaySpec {
  day: number;
  phase: 'passive_read' | 'light_social' | 'mesh_join' | 'production_ready';
  channelReads: number;
  reactions: number;
  meshChats: number;
  joinTargets: number;
  maxActions: number;
}

export interface WarmingPlanProgress {
  id: number;
  accountId: string;
  planType: WarmingPlanType;
  currentDay: number;
  totalDays: number;
  dailyMatrix: WarmingDaySpec[];
  lastExecutedAt: string | null;
  isCompleted: boolean;
}

export interface BatchJoinTargetResult {
  target: string;
  accountId: string;
  accountPhone: string;
  ok: boolean;
  error?: string;
}

export interface ScrapeExtractOptions {
  excludeBots?: boolean;
  onlyWithUsername?: boolean;
  enrichBios?: boolean;
  minMessageLength?: number;
}
