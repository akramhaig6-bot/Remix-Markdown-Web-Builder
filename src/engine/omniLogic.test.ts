import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildGramJsStringSession,
  calculateTrustScore,
  convertSessionInputToGramJs,
  filterAudienceLeads,
  handleFloodWaitException,
  handlePeerFloodException,
  handlePrivacyRestrictedException,
  handleProxyDropException,
  isEligibleForProduction,
  isLeadBlacklisted,
  isWithinWorkSchedule,
  normalizeTelegramHandle,
  parseBulkBlacklist,
  parseBulkProxies,
  parseCsvLeads,
  parseSpamBotReply,
  parseTelegramInviteHash,
  resolveSpintax,
  sanitizeCsvCell,
  selectNextWorkerAccount,
  shouldAutoReleaseQuarantine,
  shouldSendFollowUp,
  shouldSendMultiStepFollowUp,
} from './omniLogic';
import {
  extractPhoneCountryCode,
  filterVaultAccounts,
  parseContactsImportText,
  sanitizeFingerprintPayload,
} from './accountVaultLogic';
import type { AudienceFilterCriteria, AudienceLead, BlacklistRule, ProxyNode, TelegramAccount } from '../types/omni';

const sampleAccounts: TelegramAccount[] = [
  {
    id: 'acc-1',
    phone: '+966501112233',
    displayName: 'حساب العمليات 1',
    username: '@ops_alpha',
    state: 'Active',
    sessionFormat: 'Telethon',
    proxyId: 'px-1',
    apiKeyId: 'api-1',
    fingerprint: {
      deviceModel: 'Samsung Galaxy S24 Ultra',
      systemVersion: 'Android 14',
      appVersion: '10.14.5',
      langCode: 'ar',
    },
    has2FA: true,
    hasAvatar: true,
    hasBio: true,
    sessionAgeDays: 45,
    warmingHours: 14,
    trustScore: 92,
    dailyAddsUsed: 12,
    dailyAddsCap: 35,
    dailyDmsUsed: 4,
    floodWaitSeconds: 0,
    quarantineUntilIso: null,
    spamBotSummary: 'الحساب سليم',
    lastCheckedAt: '2026-12-12T08:00:00Z',
  },
  {
    id: 'acc-2',
    phone: '+966504445566',
    displayName: 'حساب العمليات 2',
    username: '@ops_beta',
    state: 'Active',
    sessionFormat: 'TData',
    proxyId: 'px-2',
    apiKeyId: 'api-1',
    fingerprint: {
      deviceModel: 'iPhone 15 Pro Max',
      systemVersion: 'iOS 17.5',
      appVersion: '10.13.2',
      langCode: 'ar',
    },
    has2FA: false,
    hasAvatar: true,
    hasBio: false,
    sessionAgeDays: 12,
    warmingHours: 3,
    trustScore: 52,
    dailyAddsUsed: 5,
    dailyAddsCap: 35,
    dailyDmsUsed: 1,
    floodWaitSeconds: 0,
    quarantineUntilIso: null,
    spamBotSummary: 'قيد التسخين',
    lastCheckedAt: '2026-12-12T08:00:00Z',
  },
  {
    id: 'acc-3',
    phone: '+971507778899',
    displayName: 'حساب العمليات 3',
    username: '@ops_gamma',
    state: 'Active',
    sessionFormat: 'Pyrogram',
    proxyId: 'px-1',
    apiKeyId: 'api-2',
    fingerprint: {
      deviceModel: 'Google Pixel 8 Pro',
      systemVersion: 'Android 14',
      appVersion: '10.14.1',
      langCode: 'en',
    },
    has2FA: true,
    hasAvatar: true,
    hasBio: true,
    sessionAgeDays: 30,
    warmingHours: 10,
    trustScore: 84,
    dailyAddsUsed: 20,
    dailyAddsCap: 35,
    dailyDmsUsed: 8,
    floodWaitSeconds: 0,
    quarantineUntilIso: null,
    spamBotSummary: 'الحساب سليم',
    lastCheckedAt: '2026-12-12T08:00:00Z',
  },
];

test('calculateTrustScore enforces readiness and penalizes restricted states', () => {
  const high = calculateTrustScore({
    sessionAgeDays: 60,
    has2FA: true,
    hasAvatar: true,
    hasBio: true,
    warmingHours: 18,
    state: 'Active',
  });
  const low = calculateTrustScore({
    sessionAgeDays: 5,
    has2FA: false,
    hasAvatar: false,
    hasBio: false,
    warmingHours: 1,
    state: 'PeerFlood',
  });
  assert.equal(high, 100);
  assert.equal(low < 65, true);
  assert.equal(isEligibleForProduction(sampleAccounts[0], 65), true);
  assert.equal(isEligibleForProduction(sampleAccounts[1], 65), false);
});

test('filterAudienceLeads applies 12-criteria filtering, AI score/language, and global blacklist', () => {
  const leads: AudienceLead[] = [
    {
      id: 'l-1',
      userId: '1001',
      username: 'khaled_tech',
      displayName: 'خالد المطيري',
      bio: 'مطور برمجيات ومهتم بالتجارة الإلكترونية',
      isBot: false,
      isAdmin: false,
      isDeleted: false,
      hasPhoto: true,
      isPremium: true,
      lastSeen: 'online',
      sourceGroup: '@arab_tech',
      aiScore: 88,
      aiLanguage: 'Arabic',
      inDmFallbackQueue: false,
    },
    {
      id: 'l-2',
      userId: '1002',
      username: 'helper_bot',
      displayName: 'بوت خدمة',
      bio: 'Bot automated',
      isBot: true,
      isAdmin: false,
      isDeleted: false,
      hasPhoto: true,
      isPremium: false,
      lastSeen: 'online',
      sourceGroup: '@arab_tech',
      inDmFallbackQueue: false,
    },
    {
      id: 'l-3',
      userId: '1003',
      username: 'spammer_99',
      displayName: 'عروض فوركس',
      bio: 'توصيات فوركس مضمونة',
      isBot: false,
      isAdmin: false,
      isDeleted: false,
      hasPhoto: true,
      isPremium: true,
      lastSeen: '24h',
      sourceGroup: '@arab_tech',
      inDmFallbackQueue: false,
    },
  ];
  const blacklist: BlacklistRule[] = [
    { id: 'bl-1', type: 'keyword', value: 'فوركس', reason: 'كلمة محظورة' },
  ];
  const criteria: AudienceFilterCriteria = {
    searchQuery: '',
    excludeBots: true,
    excludeAdmins: true,
    excludeDeleted: true,
    requireUsername: true,
    requirePhoto: true,
    premiumOnly: true,
    lastSeenWindow: '24h',
    blockedKeywords: [],
    excludeGlobalBlacklist: true,
    minAiScore: 70,
    aiLanguage: 'Arabic',
  };

  const filtered = filterAudienceLeads(leads, criteria, blacklist);
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].id, 'l-1');
});

test('rotation algorithms select eligible workers and handle FloodWait/PeerFlood/Privacy/ProxyDrop', () => {
  const rr = selectNextWorkerAccount(sampleAccounts, 'round-robin', 0, 65);
  assert.equal(rr.account?.id, 'acc-1');
  assert.equal(rr.batchSize, 1);

  const weighted = selectNextWorkerAccount(sampleAccounts, 'weighted-health', 0, 65);
  assert.equal(weighted.account?.id, 'acc-1');

  const floodRes = handleFloodWaitException(sampleAccounts, 'acc-1', 120);
  assert.equal(floodRes.updatedAccounts[0].state, 'FloodWait');
  assert.equal(floodRes.updatedAccounts[0].floodWaitSeconds, 120);
  assert.equal(floodRes.handoffAccount?.id, 'acc-3');

  const peerRes = handlePeerFloodException(sampleAccounts, 'acc-1', Date.UTC(2026, 11, 12, 10, 0, 0));
  assert.equal(peerRes[0].state, 'Quarantined');
  assert.ok(peerRes[0].quarantineUntilIso !== null);

  const leadSample: AudienceLead = {
    id: 'l-9',
    userId: '999',
    username: 'sara_m',
    displayName: 'سارة',
    bio: 'تسويق رقمي',
    isBot: false,
    isAdmin: false,
    isDeleted: false,
    hasPhoto: true,
    isPremium: false,
    lastSeen: 'online',
    sourceGroup: '@mkt',
    inDmFallbackQueue: false,
  };
  const privRes = handlePrivacyRestrictedException([leadSample], 'l-9');
  assert.equal(privRes.movedLead?.inDmFallbackQueue, true);

  const proxies: ProxyNode[] = [
    { id: 'px-1', protocol: 'SOCKS5', host: '45.12.88.10', port: 1080, country: 'DE', latencyMs: 38, status: 'online', assignedAccountCount: 2 },
    { id: 'px-3', protocol: 'SOCKS5', host: '185.20.44.9', port: 1080, country: 'NL', latencyMs: 42, status: 'standby', assignedAccountCount: 0 },
  ];
  const proxyRes = handleProxyDropException(sampleAccounts, proxies, 'acc-1');
  assert.equal(proxyRes.failoverProxy?.id, 'px-3');
  assert.equal(proxyRes.updatedAccounts[0].proxyId, 'px-3');
});

test('resolveSpintax expands choices and variables cleanly', () => {
  const msg = resolveSpintax('{مرحباً|أهلاً} {الاسم}، يسعدنا انضمامك', { الاسم: 'أحمد' }, 1);
  assert.equal(msg, 'أهلاً أحمد، يسعدنا انضمامك');
});

test('parseCsvLeads extracts valid AudienceLead records from CSV text', () => {
  const csv = [
    'userId,username,displayName,bio,phone,sourceGroup',
    '900123,@saudi_dev,طارق العتيبي,مطور نظم,+966501234567,@tech_ksa',
    '900124,noura_mkt,نورة القحطاني,"تسويق رقمي, مبيعات",,@mkt_gulf',
  ].join('\n');
  const parsed = parseCsvLeads(csv);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].userId, '900123');
  assert.equal(parsed[0].username, '@saudi_dev');
  assert.equal(parsed[1].username, '@noura_mkt');
  assert.equal(parsed[1].bio, 'تسويق رقمي, مبيعات');
});

test('isWithinWorkSchedule, sanitizeCsvCell, normalizeTelegramHandle, and invite links handle edge cases', () => {
  const satAfternoon = new Date(2026, 11, 12, 14, 30, 0);
  assert.equal(
    isWithinWorkSchedule({ enabled: true, startHour: '09:00', endHour: '18:00', activeDays: ['السبت'] }, satAfternoon),
    true
  );
  assert.equal(
    isWithinWorkSchedule({ enabled: true, startHour: '09:00', endHour: '18:00', activeDays: ['الأحد'] }, satAfternoon),
    false
  );
  assert.equal(
    isWithinWorkSchedule({ enabled: false, startHour: '09:00', endHour: '10:00', activeDays: ['الأحد'] }, satAfternoon),
    true
  );

  assert.equal(sanitizeCsvCell('=CMD()'), `"'=CMD()"`);
  assert.equal(sanitizeCsvCell('@user_name'), `"'@user_name"`);
  assert.equal(sanitizeCsvCell('عادي'), `"عادي"`);

  assert.equal(normalizeTelegramHandle('https://t.me/omni_group'), '@omni_group');
  assert.equal(normalizeTelegramHandle('omni_group'), '@omni_group');
  assert.equal(normalizeTelegramHandle('-100123456789'), '-100123456789');
  assert.equal(normalizeTelegramHandle('https://t.me/+AbCdEfGh123'), 'https://t.me/+AbCdEfGh123');
  assert.equal(parseTelegramInviteHash('https://t.me/+AbCdEfGh123'), 'AbCdEfGh123');
});

test('isLeadBlacklisted, shouldAutoReleaseQuarantine, and multi-step follow-ups work accurately', () => {
  const lead: AudienceLead = {
    id: 'l-bl',
    userId: '777',
    username: '@blocked_user',
    displayName: 'اختبار',
    bio: 'مطور تطبيقات',
    isBot: false,
    isAdmin: false,
    isDeleted: false,
    hasPhoto: true,
    isPremium: false,
    lastSeen: 'online',
    sourceGroup: '@src',
    inDmFallbackQueue: false,
  };
  assert.equal(
    isLeadBlacklisted(lead, [{ id: '1', type: 'username', value: 'blocked_user', reason: 'spam' }]),
    true
  );
  assert.equal(
    isLeadBlacklisted(lead, [{ id: '2', type: 'keyword', value: 'مطور', reason: 'skip' }]),
    true
  );
  assert.equal(
    isLeadBlacklisted(lead, [{ id: '3', type: 'userId', value: '888', reason: 'other' }]),
    false
  );

  const nowMs = Date.UTC(2026, 11, 15, 12, 0, 0);
  assert.equal(
    shouldAutoReleaseQuarantine(
      { state: 'Quarantined', quarantineUntilIso: new Date(nowMs - 1000).toISOString() },
      nowMs
    ),
    true
  );

  assert.equal(
    shouldSendFollowUp(
      {
        status: 'replied',
        accountId: 'acc-1',
        peerId: '777',
        lastOutboundAt: new Date(nowMs - 25 * 3600 * 1000).toISOString(),
        followUpSent: false,
        messages: [{ id: 'm1', sender: 'account', text: 'مرحباً', timestamp: '10:00' }],
      },
      24,
      nowMs
    ),
    true
  );

  const multiRes = shouldSendMultiStepFollowUp(
    {
      status: 'replied',
      accountId: 'acc-1',
      peerId: '777',
      lastOutboundAt: new Date(nowMs - 13 * 3600 * 1000).toISOString(),
      followUpSent: false,
      followUpStep: 1,
      messages: [{ id: 'm1', sender: 'account', text: 'الخطوة الأولى', timestamp: '10:00' }],
    },
    {
      enabled: true,
      delayHours: 6,
      message: 'تذكير أول',
      steps: [
        { delayHours: 6, message: 'تذكير أول' },
        { delayHours: 12, message: 'تذكير ثانٍ' },
      ],
    },
    nowMs
  );
  assert.equal(multiRes.due, true);
  assert.equal(multiRes.nextStepIndex, 2);
  assert.equal(multiRes.isFinalStep, true);
});

test('convertSessionInputToGramJs converts Pyrogram v2, Telethon, and JSON authKey bundles accurately', () => {
  const authKey = new Uint8Array(256).fill(0xab);
  const expectedGramJs = buildGramJsStringSession(2, '149.154.167.51', 443, authKey);

  // Build Pyrogram v2 payload (271 bytes) and base64url encode
  const pyroBytes = new Uint8Array(271);
  pyroBytes[0] = 2; // DC2
  pyroBytes.set(authKey, 6);
  const pyroB64 = Buffer.from(pyroBytes).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const convertedPyro = convertSessionInputToGramJs(pyroB64, 'Pyrogram');
  assert.equal(convertedPyro.sessionString, expectedGramJs);
  assert.equal(convertedPyro.dcId, 2);

  // Build JSON payload with hex auth_key
  const authHex = Buffer.from(authKey).toString('hex');
  const convertedJson = convertSessionInputToGramJs(JSON.stringify({ dc_id: 2, auth_key: authHex }), 'JSON');
  assert.equal(convertedJson.sessionString, expectedGramJs);

  // Telethon string session normalized directly
  const convertedTele = convertSessionInputToGramJs(expectedGramJs, 'Telethon');
  assert.equal(convertedTele.sessionString, expectedGramJs);
});

test('parseBulkProxies, parseBulkBlacklist, and parseSpamBotReply handle real-world inputs', () => {
  const proxyRaw = [
    '# comment',
    'socks5://user1:pass1@45.12.88.10:1080',
    '185.20.44.9:8080:u2:p2',
    'https://t.me/proxy?server=149.154.175.50&port=443&secret=dd001122',
  ].join('\n');
  const parsedProxies = parseBulkProxies(proxyRaw, 'HTTP');
  assert.equal(parsedProxies.length, 3);
  assert.equal(parsedProxies[0].protocol, 'SOCKS5');
  assert.equal(parsedProxies[0].username, 'user1');
  assert.equal(parsedProxies[1].protocol, 'HTTP');
  assert.equal(parsedProxies[2].protocol, 'MTProto');
  assert.equal(parsedProxies[2].secret, 'dd001122');

  const bl = parseBulkBlacklist('فوركس\n@spam_acc\n123456789\nفوركس');
  assert.equal(bl.length, 3);
  assert.equal(bl[1].type, 'username');
  assert.equal(bl[2].type, 'userId');

  const spamFree = parseSpamBotReply('Good news, no limits are currently applied to your account.');
  assert.equal(spamFree.status, 'free');

  const spamTemp = parseSpamBotReply('Your account is limited until 25 Dec 2026, 14:00 UTC.', Date.UTC(2026, 11, 10));
  assert.equal(spamTemp.status, 'temporary');
  assert.ok(spamTemp.releaseIso?.startsWith('2026-12-25'));
});

import {
  classifyProxyRotation,
  parseProxyPoolEntries,
  sanitizeExtendedSettingsInput,
  sanitizeLogsPath,
  summarizeProxyPool,
} from './proxyPoolLogic';

test('parseProxyPoolEntries parses ip:port:user:pass and detects duplicate inputs', () => {
  const raw = [
    '# header',
    '45.12.88.10:1080:userA:passA',
    'socks5://userA:passA@45.12.88.10:1080',
    '185.20.44.9:8080:userB:passB',
    'bad_line_here',
  ].join('\n');

  const parsed = parseProxyPoolEntries(raw, 'SOCKS5');
  assert.equal(parsed.uniqueInputs.length, 2);
  assert.equal(parsed.duplicateInputs.length, 1);
  assert.equal(parsed.invalidLinesCount, 1);
  assert.equal(parsed.uniqueInputs[0].username, 'userA');
  assert.equal(parsed.uniqueInputs[0].password, 'passA');
});

test('classifyProxyRotation distinguishes rotational vs sticky vs error proxies', () => {
  const rotational = classifyProxyRotation([
    { ok: true, exitIp: '1.1.1.1', latencyMs: 120 },
    { ok: true, exitIp: '2.2.2.2', latencyMs: 140 },
    { ok: true, exitIp: '3.3.3.3', latencyMs: 130 },
  ]);
  assert.equal(rotational.proxyType, 'rotational');
  assert.equal(rotational.rotationRatePct, 100);
  assert.equal(rotational.exitIps.length, 3);

  const sticky = classifyProxyRotation([
    { ok: true, exitIp: '9.9.9.9', latencyMs: 80 },
    { ok: true, exitIp: '9.9.9.9', latencyMs: 90 },
  ]);
  assert.equal(sticky.proxyType, 'sticky');
  assert.equal(sticky.rotationRatePct, 0);

  const failed = classifyProxyRotation([{ ok: false, latencyMs: 0, error: 'timeout' }]);
  assert.equal(failed.ok, false);
  assert.equal(failed.probeMode, 'error');
});

test('summarizeProxyPool counts unique, shared-exit-IP duplicates, and errors accurately', () => {
  const parsed = parseProxyPoolEntries(
    '10.0.0.1:1080:u1:p1\n10.0.0.2:1080:u2:p2\n10.0.0.3:1080:u3:p3\n10.0.0.1:1080:u1:p1',
    'SOCKS5'
  );
  const summary = summarizeProxyPool(
    [
      {
        ...parsed.uniqueInputs[0],
        status: 'unique',
        proxyType: 'sticky',
        exitIps: ['198.51.100.10'],
        probesSent: 3,
        probesSucceeded: 3,
        rotationRatePct: 0,
        avgLatencyMs: 55,
        probeMode: 'exit_ip_verified',
      },
      {
        ...parsed.uniqueInputs[1],
        status: 'unique',
        proxyType: 'sticky',
        exitIps: ['198.51.100.10'], // Same exit IP as first proxy!
        probesSent: 3,
        probesSucceeded: 3,
        rotationRatePct: 0,
        avgLatencyMs: 60,
        probeMode: 'exit_ip_verified',
      },
      {
        ...parsed.uniqueInputs[2],
        status: 'error',
        proxyType: 'unknown',
        exitIps: [],
        probesSent: 1,
        probesSucceeded: 0,
        rotationRatePct: 0,
        avgLatencyMs: 0,
        probeMode: 'error',
        error: 'unreachable',
      },
    ],
    parsed.duplicateInputs
  );

  assert.equal(summary.totalInputCount, 4);
  assert.equal(summary.uniqueCount, 1);
  assert.equal(summary.duplicateCount, 2);
  assert.equal(summary.errorCount, 1);
  assert.equal(summary.uniquenessRatio, 25);
  assert.deepEqual(summary.uniqueExportLines, ['10.0.0.1:1080:u1:p1']);
});

test('sanitizeExtendedSettingsInput clamps numbers, fixes delay order, and prevents path traversal', () => {
  assert.equal(sanitizeLogsPath('../../etc/passwd'), 'etc/passwd');
  assert.equal(sanitizeLogsPath('data/logs/custom'), 'data/logs/custom');

  const current = {
    connectionTimeoutMs: 5000,
    proxyRetryCount: 2,
    maxParallelWorkers: 8,
    globalDelayMinMs: 1200,
    globalDelayMaxMs: 3500,
    clientVersion: '10.14.5',
    autoUpdateCheck: true,
    autoProxyRotation: true,
    floodWaitErrorCap: 5,
    logsSavePath: 'data/logs',
    captchaProvider: '2captcha' as const,
    hasCaptchaApiKey: false,
    captchaApiKeyMasked: '',
    aiProvider: 'gemini' as const,
    aiModel: 'gemini-4-hydrogen',
    hasAiApiKey: false,
    aiApiKeyMasked: '',
  };

  const cleaned = sanitizeExtendedSettingsInput(
    {
      connectionTimeoutMs: 999999,
      globalDelayMinMs: 5000,
      globalDelayMaxMs: 2000,
      floodWaitErrorCap: 0,
      logsSavePath: '../../../bad',
      captchaProvider: 'capmonster',
      aiProvider: 'gemini',
    },
    current
  );

  assert.equal(cleaned.connectionTimeoutMs, 60000);
  assert.equal(cleaned.globalDelayMinMs, 2000);
  assert.equal(cleaned.globalDelayMaxMs, 5000);
  assert.equal(cleaned.floodWaitErrorCap, 1);
  assert.equal(cleaned.logsSavePath, 'bad');
  assert.equal(cleaned.captchaProvider, 'capmonster');
});

test('extractPhoneCountryCode and filterVaultAccounts match folders and countries accurately', () => {
  assert.equal(extractPhoneCountryCode('+966501234567'), '+966');
  assert.equal(extractPhoneCountryCode('201012345678'), '+20');
  assert.equal(extractPhoneCountryCode('+14155550101'), '+1');

  const seeded: TelegramAccount[] = [
    { ...sampleAccounts[0], phone: '+966501112233', folderId: 1, phoneCountryCode: '+966' },
    { ...sampleAccounts[1], phone: '+201001112233', folderId: 2, phoneCountryCode: '+20' },
    { ...sampleAccounts[2], phone: '+971501112233', folderId: 1, phoneCountryCode: '+971' },
  ];

  const byFolder = filterVaultAccounts(seeded, { folderId: 1, countryCode: 'all', query: '' });
  assert.equal(byFolder.length, 2);

  const byCountry = filterVaultAccounts(seeded, { folderId: 'all', countryCode: '+20', query: '' });
  assert.equal(byCountry.length, 1);
  assert.equal(byCountry[0].id, 'acc-2');

  const bySearch = filterVaultAccounts(seeded, { folderId: 1, countryCode: '+966', query: '966501' });
  assert.equal(bySearch.length, 1);
});

test('sanitizeFingerprintPayload validates JSON params and applies platform defaults', () => {
  const fp = sanitizeFingerprintPayload({
    name: 'Galaxy Main',
    platform: 'Android',
    apiId: '24891032',
    apiHash: 'abc123def456',
    paramsJson: '{"tz_offset":10800}',
  });
  assert.equal(fp.platform, 'Android');
  assert.equal(fp.apiId, 24891032);
  assert.equal(fp.deviceModel, 'Samsung Galaxy S24 Ultra');
  assert.equal(fp.paramsJson, '{"tz_offset":10800}');

  assert.throws(
    () => sanitizeFingerprintPayload({ name: 'Bad', platform: 'iOS', paramsJson: '{bad json' }),
    /JSON/
  );
});

test('parseContactsImportText deduplicates and formats phone numbers cleanly', () => {
  const parsed = parseContactsImportText(
    '+966 50 111 2222, Ahmed, Ali\n966501112222, Duplicate, User\n201001234567\tSara\tHassan\ninvalid'
  );
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].phone, '+966501112222');
  assert.equal(parsed[0].firstName, 'Ahmed');
  assert.equal(parsed[0].lastName, 'Ali');
  assert.equal(parsed[1].phone, '+201001234567');
  assert.equal(parsed[1].firstName, 'Sara');
});

import {
  buildGradualWarmingMatrix,
  calculateWarmingCompletionPct,
  computeTrustBreakdown,
  filterScrapedLeads,
  getWarmingDaySpec,
  isWarmingPlanDueForDay,
  parseBatchChatTargets,
} from './warmingAndScraperLogic';

test('buildGradualWarmingMatrix builds progressive 14d/21d/30d schedules', () => {
  const m14 = buildGradualWarmingMatrix('14d');
  const m21 = buildGradualWarmingMatrix('21d');
  const m30 = buildGradualWarmingMatrix('30d');

  assert.equal(m14.length, 14);
  assert.equal(m21.length, 21);
  assert.equal(m30.length, 30);

  assert.equal(m14[0].phase, 'passive_read');
  assert.equal(m14[0].meshChats, 0);
  assert.equal(m14[13].phase, 'production_ready');
  assert.ok(m14[13].maxActions > m14[0].maxActions);

  const specDay5 = getWarmingDaySpec({
    planType: '14d',
    currentDay: 5,
    totalDays: 14,
    dailyMatrix: m14,
  });
  assert.equal(specDay5.day, 5);
  assert.equal(specDay5.phase, 'light_social');
});

test('isWarmingPlanDueForDay & calculateWarmingCompletionPct compute progress and cooldowns', () => {
  const now = Date.UTC(2026, 11, 17, 12, 0, 0);
  assert.equal(isWarmingPlanDueForDay(null, now), true);
  assert.equal(isWarmingPlanDueForDay(new Date(now - 5 * 3600 * 1000).toISOString(), now), false);
  assert.equal(isWarmingPlanDueForDay(new Date(now - 24 * 3600 * 1000).toISOString(), now), true);

  assert.equal(calculateWarmingCompletionPct({ currentDay: 1, totalDays: 14, isCompleted: false }), 0);
  assert.equal(calculateWarmingCompletionPct({ currentDay: 8, totalDays: 14, isCompleted: false }), 50);
  assert.equal(calculateWarmingCompletionPct({ currentDay: 14, totalDays: 14, isCompleted: true }), 100);
});

test('parseBatchChatTargets & filterScrapedLeads & computeTrustBreakdown normalize and filter accurately', () => {
  const targets = parseBatchChatTargets(
    '@channel_one\nhttps://t.me/channel_two, channel_one\nhttps://t.me/+AbC123xyz\n# ignore comment'
  );
  assert.deepEqual(targets, ['@channel_one', '@channel_two', 'https://t.me/+AbC123xyz']);

  const filtered = filterScrapedLeads(
    [
      {
        id: '1',
        userId: '1',
        username: '@active_user',
        displayName: 'Active',
        bio: '',
        isBot: false,
        isAdmin: false,
        isDeleted: false,
        hasPhoto: true,
        isPremium: false,
        lastSeen: 'online',
        sourceGroup: '@src',
        recentMessage: 'مهتم جداً بالتفاصيل',
        inDmFallbackQueue: false,
      },
      {
        id: '2',
        userId: '2',
        username: '@helper_bot',
        displayName: 'Bot',
        bio: '',
        isBot: true,
        isAdmin: false,
        isDeleted: false,
        hasPhoto: false,
        isPremium: false,
        lastSeen: 'recently',
        sourceGroup: '@src',
        recentMessage: 'hi',
        inDmFallbackQueue: false,
      },
      {
        id: '3',
        userId: '3',
        username: '',
        displayName: 'No Username',
        bio: '',
        isBot: false,
        isAdmin: false,
        isDeleted: false,
        hasPhoto: false,
        isPremium: false,
        lastSeen: 'recently',
        sourceGroup: '@src',
        inDmFallbackQueue: false,
      },
    ],
    { excludeBots: true, onlyWithUsername: true, minMessageLength: 5 }
  );
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].id, '1');

  const tb = computeTrustBreakdown({
    sessionAgeDays: 50,
    has2FA: true,
    hasAvatar: true,
    hasBio: false,
    warmingHours: 8,
  });
  assert.equal(tb.basePts, 15);
  assert.equal(tb.agePts, 25);
  assert.equal(tb.twoFaPts, 20);
  assert.equal(tb.avatarPts, 10);
  assert.equal(tb.bioPts, 0);
  assert.equal(tb.warmPts, 10);
});
