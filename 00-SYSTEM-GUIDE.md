# الدليل المعماري والتقني الموحد — Telegram Omni-Suite

> مرجع المطور الشامل لفهم البنية الفعلية للتطبيق من واجهة React الأمامية إلى خادم Express، خدمات الخلفية، العمليات المجدولة، قواعد العمل، وقاعدة بيانات SQLite الموحدة.
> الوثائق المرافقة: [`01-SCREENS-AND-FUNCTIONS.md`](./01-SCREENS-AND-FUNCTIONS.md) (الشاشات والإجراءات الـ 14 نقطة) · [`02-COVERAGE.md`](./02-COVERAGE.md) (مصفوفة التغطية والتتبع والتحقق).

---

## 1. نظرة عامة والمكونات التقنية

- **الواجهة الأمامية (`src/`)**: تطبيق React 19 SPA مبني بـ Vite 8 و TypeScript و Tailwind CSS v4 (`lucide-react` للأيقونات)، يتواصل مع الخادم عبر REST JSON و Server-Sent Events (`/api/events`).
- **الخادم الخلفي (`server.ts`, `server/*.ts`)**: Express 4 يعمل على المنفذ `PORT || 3000` (ويقدم ملفات `dist/` في الإنتاج أو `vite.middlewares` في التطوير)، بحد جسم JSON `5mb` وترويسات أمان HTTP (`X-Content-Type-Options: nosniff`، `Referrer-Policy: strict-origin-when-cross-origin`، `Permissions-Policy`).
- **قاعدة البيانات (`server/db.ts`)**: `node:sqlite` (`DatabaseSync`) في `data/omni_suite.db` بوضع `PRAGMA journal_mode = WAL` مع ترحيل تلقائي للأعمدة عند الإقلاع.
- **التشفير عند السكون (At-Rest Encryption)**: إذا عُيّن `OMNI_ENCRYPTION_KEY` في البيئة، تُشتق منه بصمة SHA-256 (256 بت) لتشفير `proxies.password`، `proxies.secret`، `api_keys.apiHash`، `bot_tokens.token`، و`accounts.sessionString` بصيغة `enc:v1:iv:tag:cipher` (AES-256-GCM). **عند غيابه تُحفظ القيم كنص صريح.**
- **متغيرات البيئة (`.env.example`)**: `GEMINI_API_KEY` (تفعيل ميزات Gemini AI)، `APP_URL` (عنوان التطبيق)، `OMNI_ENCRYPTION_KEY` (اختياري لتشفير الأسرار).

---

## 2. خريطة النظام الموحدة (System Map)

```text
+---------------------------------------------------------------------------------------------------+
|                                     الواجهة الأمامية (React 19 SPA)                               |
|  [NV] الغلاف الملاحي (TopCommandBar + SidebarNav + MobileBottomNav)                                |
|  [CC] 1. مركز القيادة   [AV] 2. خزينة الحسابات  [WM] 3. التسخين     [SC] 4. السحب  [AL] 5. المختبر |
|  [AD] 6. محرك الإضافة   [OR] 7. الاستقطاب والوارد [GR] 8. النشر     [AN] 9. التحليلات [IN] 10. البنية|
|  Client State (App.tsx): REST Fetch + SSE /api/events (300ms debounce) + Poll (15s / 4s)           |
|  Client-Side Crypto & Export: Web Crypto (PBKDF2 100k + AES-GCM-256) + CSV/JSON Blobs             |
+-------------------------------------------------+-------------------------------------------------+
                                                  | HTTP/JSON (73 API Routes) + SSE (/api/events)
                                                  v
+---------------------------------------------------------------------------------------------------+
|                                      خادم Express (server.ts)                                     |
|  [1] مسارات الحالة والتهيئة (/api/state, /api/events, /api/telemetry, /api/settings/*, /api/backup/*)|
|  [2] مسارات الحسابات والبوتات (/api/accounts/*, /api/api-keys/*, /api/bots/*)                     |
|  [3] مسارات السحب والجمهور والحملات (/api/scraper/*, /api/leads/*, /api/campaigns/*, /api/adder/*)|
|  [4] مسارات الوارد والنمو والبنية والذكاء (/api/inbox/*, /api/growth/*, /api/proxies/*, /api/ai/*) |
+---------+-----------------------+-------------------------+-----------------------+---------------+
          |                       |                         |                       |
          v                       v                         v                       v
+-------------------+   +-------------------+   +-----------------------+   +-----------------------+
|  campaignRunner   |   |  telegramService  |   |       netTools        |   |    محرك القواعد       |
|   (AUTO-06: 2s)   |   |   & pendingLogins |   | SSRF + TCP/SOCKS5     |   |      omniLogic.ts     |
| - حملات Add / DM  |   | - MTProto GramJS  |   | - validatePublicHost  |   | - Trust / Rotation    |
| - متابعة 3-5 خطوات|   | - Bot API Client  |   | - probeSocks5Proxy    |   | - Filter 12 / Spintax |
| - منشورات مجدولة  |   | - Error Mapping   |   | - DC1..DC5 Telemetry  |   | - Schedule / Parsers  |
| - Auto-Warmer+P2P |   |   (AUTO-04: 60s)  |   |   (15s Cache)         |   | - Session Converter   |
+---------+---------+   +---------+---------+   +-----------+-----------+   +-----------------------+
          |                       |                         |
          +-----------------------+-------------------------+
                                  |
          +-----------------------+-----------------------------------+
          |                                                           |
          v                                                           v
+-------------------------------------------+   +---------------------------------------------------+
|   قاعدة البيانات SQLite (data/omni_suite.db)|   |                التكاملات الخارجية                |
|  13 جدولاً + WAL + EventBus (notifyState) |   | [EXT-01] Telegram MTProto (DC1..DC5 / Proxies)    |
|  settings | proxies | api_keys | bot_tokens|   | [EXT-02] Telegram Bot API (api.telegram.org)      |
|  accounts | leads   | threads  | messages  |   | [EXT-03] Google Gemini AI (gemini-4-hydrogen)     |
|  tasks    | logs    | blacklist| daily_stats|  | [EXT-04] DNS & TCP/SOCKS5 Sockets                 |
|  scheduled_posts                          |   | [EXT-05] Browser Web Crypto & Intl Timezone API   |
+-------------------------------------------+   +---------------------------------------------------+
```

---

## 3. جرد الوحدات والشاشات والعمليات التلقائية

### 3.1 الشاشات والوحدات (11 شاشة — 34 تبويباً فرعياً)

| المعرف | الشاشة / الوحدة | المكون الأمامي | التبويبات الفرعية (`subModule`) والنوافذ المنبثقة |
| :--- | :--- | :--- | :--- |
| `NV` | الغلاف الملاحي المشترك | `TopCommandBar` · `SidebarNav` · `MobileBottomNav` | شريط القيادة العلوي، القائمة الجانبية / درج الجوال، شريط التنقل السفلي للجوال |
| `CC` | 1. مركز القيادة | `CommandCenterView` | `1.1 overview` · `1.2 live-monitor` · `1.3 health-map` (+ مصفوفة Benchmark) |
| `AV` | 2. خزينة الحسابات | `AccountVaultView` | `2.1 sessions` · `2.2 converter` · `2.3 api-gen` · `2.4 spambot` (+ 3 نوافذ منبثقة + بطاقة التماس) |
| `WM` | 3. مختبر التسخين | `WarmerAndScraperView` (`mode="warmer"`) | `3.1 auto-browse` · `3.2 mesh-chat` · `3.3 identity` |
| `SC` | 4. محرك السحب العميق | `WarmerAndScraperView` (`mode="scraper"`) | `4.1 members-chat` · `4.2 geo-radar` · `4.3 group-finder` · `4.4 media-archive` |
| `AL` | 5. مختبر البيانات | `AudienceLabView` | `5.1 list-manager` · `5.2 filters` · `5.3 ai-scoring` · `5.4 phone-checker` |
| `AD` | 6. محرك الإضافة | `AdderEngineView` | `6.1 campaign-builder` · `6.2 rotation` · `6.3 group-cloner` |
| `OR` | 7. الاستقطاب والمراسلة | `OutreachInboxView` | `7.1 dm-campaigns` · `7.2 sequences` · `7.3 unified-inbox` |
| `GR` | 8. النشر والتفاعل | `GrowthBoostView` | `8.1 views-reactions` · `8.2 poll-voter` · `8.3 auto-join-leave` |
| `AN` | 9. التحليلات والتقارير | `AnalyticsView` | `9.1 campaign-reports` · `9.2 account-perf` · `9.3 export-center` |
| `IN` | 10. البنية التحتية | `InfrastructureView` | `10.1 proxies` · `10.2 blacklist` · `10.3 scheduler` · `10.4 backup` |

### 3.2 العمليات التلقائية والخلفية (Automatic & Background Processes)

| المعرف | العملية | التوقيت / المشغّل | الوظيفة الفعلية في النظام |
| :--- | :--- | :--- | :--- |
| `AUTO-01` | بث تحديثات الحالة (SSE Push) | عند كل كتابة DB (Debounce 250ms خادم / 300ms عميل) + Heartbeat كل 20ث | تُطلق `notifyStateChanged()` حدث `state_updated` عبر `/api/events` فتُحدث الواجهة عبر `/api/state`. |
| `AUTO-02` | استطلاع القياسات (Telemetry) | عند التحميل + كل 15 ثانية (`App.tsx`) | يطلب `/api/telemetry` لقياس الذاكرة RSS والخيوط النشطة وبنج `DC1–DC5` (مخزن مؤقتاً 15ث). |
| `AUTO-03` | الاستطلاع السريع للمهام | كل 4 ثوانٍ عندما `runningTasksCount > 0` | يطلب `/api/state` لتحديث أشرطة التقدم وحالات المهام الجارية والسابِتة. |
| `AUTO-04` | منظّف جلسات الدخول المعلقة | كل 60 ثانية (`telegramService.ts`) | يفصل ويحذف جلسات `pendingLogins` التي مضى عليها أكثر من 10 دقائق. |
| `AUTO-05` | حلقة صيانة الحسابات | كل ثانية (`server.ts`) | 1) تصفير `dailyAddsUsed/dailyDmsUsed` عند تغير تاريخ UTC؛ 2) عد تنازلي لـ `floodWaitSeconds` وإرجاع الحالة إلى `Active`؛ 3) فك `Quarantined` بعد انتهاء 72 ساعة وتحويله إلى `Warming` مع إعادة حساب الثقة وسجل `System`. |
| `AUTO-06` | مشغّل الحملات والمجدولات (`campaignRunner.ts`) | كل ثانيتين (`tickLocked` مانع للتداخل) + فورياً عبر `triggerImmediateCampaignTick()` | 1) يعلق `running -> suspended` عند `killSwitch`؛ 2) ينقل `running <-> scheduled_sleep` حسب `isWithinWorkSchedule`؛ 3) ينفذ خطوة واحدة لكل حملة ناضجة (`nextRunAt <= now`) وفق التدوير ووضع السرعة؛ 4) يرسل متابعة تلقائية واحدة مستحقة (`inWorkHours && !killSwitch`)؛ 5) ينفذ حتى منشورين مجدولين مستحقين (`!killSwitch` دون اشتراط ساعات العمل)؛ 6) يشغّل جولة Auto-Warmer + P2P اختيارياً عند حلول الفاصل الزمني داخل ساعات العمل. |
| `AUTO-07` | الساعة الحية للمنطقة الزمنية | كل ثانية في تبويب `10.3 scheduler` | تحديث العرض المحلي للوقت حسب IANA Timezone المختارة عبر `Intl.DateTimeFormat`. |

---

## 4. الأدوار والصلاحيات وبوابات الوصول

لا يحتوي النظام على مصادقة مستخدمين أو تعدد أدوار (Single-Operator App: جميع مسارات `/api/*` مفتوحة على نفس الأصل). الصلاحيات الفعلية تحكمها **بوابات الأصول والاعتمادات**:

| المعرف | البوابة / الدور | الشرط الفعلي في الكود | ما تسمح به / تمنعه |
| :--- | :--- | :--- | :--- |
| `PERM-01` | مشغّل الواجهة (Operator) | الوصول للشبكة المحلية/الرابط | الوصول الكامل لجميع الشاشات (11) وتعديل الإعدادات والنسخ الاحتياطي والحذف. |
| `PERM-02` | بوابة مفتاح API | وجود سجل في `api_keys` (من `my.telegram.org`) | شرط إجباري لبدء تسجيل دخول MTProto أو استيراد/تحويل جلسة. |
| `PERM-03` | بوابة جلسة MTProto المتصلة | `hasConnectedSession === true` (`sessionString.length > 10`) | شرط للسحب، إثراء النبذ، فحص الأرقام، SpamBot/الالتماس، التسخين، P2P، تعديل الملف، استنساخ المجموعة، التعزيز، التصويت، التعليق العصبي، الانضمام/المغادرة، ومزامنة/إرسال MTProto. |
| `PERM-04` | بوابة الأهلية الإنتاجية (`RULE-02`) | `state==='Active'`، `trustScore >= minTrust` (65 افتراضياً، 0 مع `bypassTrustGate`)، `dailyAddsUsed < dailyAddsCap`، `proxyId !== null` | شرط لاختيار الحساب في `selectNextWorkerAccount` أثناء حملات الإضافة و DM. |
| `PERM-05` | بوابة توكن البوت | وجود سجل في `bot_tokens` صالح عبر `getMe` (وللنشر: كون البوت مشرفاً في القناة) | شرط لفحص المجموعات عبر Bot API، مزامنة/رد البوت، النشر الغني، الجدولة، والاستطلاعات. |
| `PERM-06` | بوابة Gemini AI | توفر `process.env.GEMINI_API_KEY` في الخادم | شرط للتقييم الدفعي، توليد Spintax، اقتراح الرد، الرد الآلي، التعليق العصبي بالذكاء، وترجمة الأرشيف. (حوار P2P التلقائي يعود لـ 3 تحيات ثابتة عند غيابه). |

---

## 5. التكاملات الخارجية (`EXT`)

| المعرف | الخدمة الخارجية | البروتوكول / الحزمة | نقاط الاستخدام الفعلية |
| :--- | :--- | :--- | :--- |
| `EXT-01` | Telegram MTProto | `telegram` (`TelegramClient`, `StringSession`, `computeCheck`) | تسجيل الدخول (SMS/App + 2FA SRP)، استيراد الجلسات، السحب بـ 5 أوضاع، اكتشاف القنوات، إثراء `GetFullUser`، فحص الأرقام `ImportContacts`، `@SpamBot`، تعديل الملف، التسخين/المشاهدة/التفاعل، الاستنساخ، الإضافة `InviteToChannel`، DM، `SendVote`، `GetDiscussionMessage`. |
| `EXT-02` | Telegram Bot API | HTTPS JSON عبر `fetch` إلى `https://api.telegram.org/bot<token>/...` | `getMe`، `getUpdates`، `sendMessage`، `sendPhoto`، `sendPoll`، `getChat`، `getChatMemberCount`. |
| `EXT-03` | Google Gemini AI | `@google/genai` (النموذج `gemini-4-hydrogen`، `ThinkingLevel.LOW`، `responseSchema`) | `/api/ai/lead-score`، `/api/ai/spintax`، `/api/ai/inbox-reply`، `/api/scraper/messages` (ترجمة)، `/api/growth/neurocomment`، `/api/inbox/sync` (رد آلي)، و`generateWarmerDialogue` في `AUTO-06`. |
| `EXT-04` | الشبكة المباشرة (TCP/DNS/SOCKS5) | `node:net` و `node:dns/promises` | فحص SSRF للمضيفين، مصافحة SOCKS5 v5 (بدون مصادقة أو Username/Password `RFC 1929`)، قياس اتصال TCP للبروكسيات ومراكز بيانات تيليغرام `DC1–DC5:443`. |
| `EXT-05` | واجهات المتصفح المحلية | `crypto.subtle` + `Intl.DateTimeFormat` + `Blob/URL` | تشفير/فك تشفير النسخ الاحتياطية (PBKDF2 100k SHA-256 + AES-GCM-256)، ساعة المناطق الزمنية، تنزيل CSV/JSON ونسخ الحافظة. |

---

## 6. خدمات الخلفية وقواعد العمل المشتركة

### 6.1 خدمات الخلفية الرئيسية (`SVC`)

- **`SVC-01` إدارة المصادقة والجلسات (`startRealPhoneLogin`, `completeRealPhoneLogin`, `importRealSessionString`, `exportAccountSessionBundle`)**: تدير جلسات `pendingLogins` في الذاكرة، ترسل `sendCode`، تتحقق من OTP ثم كلمة مرور 2FA عبر SRP (`computeCheck`)، تحول صيغ الجلسات وتتحقق منها بـ `getMe()`، وتصدر `StringSession` وحزمة JSON.
- **`SVC-02` صحة الحسابات والملف الشخصي (`runRealSpamBotCheck`, `submitSpamBotAppeal`, `updateAccountTelegramProfile`)**: تراسل `@SpamBot` بـ `/start` وتحلل الرد (`free`/`temporary`/`permanent`)، أو ترسل رسالة التماس مخصصة، وتستدعي `UpdateProfile`/`UpdateUsername` لتحديث الاسم والنبذة واليوزر.
- **`SVC-03` التسخين والتفاعل (`runRealWarmChannelAction`, `runRealMeshChat`)**: تقرأ آخر 3 منشورات في حتى 5 قنوات عبر `GetHistory` مع إمكانية التفاعل `SendReaction` وتضيف `+1` ساعة تسخين، أو ترسل رسالة P2P من حساب لآخر مع رد ثنائي الاتجاه اختياري.
- **`SVC-04` السحب والاكتشاف والإثراء (`runRealGroupScrape`, `discoverTelegramChannels`, `enrichLeadsBios`, `fetchChannelArchiveMessages`, `runRealPhoneCheck`)**: تستخرج حتى 500 عضو عبر 5 أوضاع (`public_list`, `message_history`, `channel_comments`, `admins_only`, `alpha_numeric` بـ 26 بادئة: إنجليزية وعربية وأرقام)، تبحث عبر `contacts.Search` و`GetChannelRecommendations`، تثري النبذ عبر `GetFullUser` (حتى 25 عضواً مع تأخير 350ms)، تؤرشف آخر المنشورات (5–100)، وتفحص حتى 100 رقم هاتف عبر `ImportContacts` ثم تحذف جهات الاتصال فوراً.
- **`SVC-05` الإضافة والاستنساخ (`inviteSingleLeadToGroup`, `cloneTelegramGroup`)**: تضيف عضواً لمجموعة/قناة (`InviteToChannel` أو `AddChatUser`) وتنقل قيود الخصوصية لطابور DM، أو تنشئ مجموعة/قناة وتنسخ حتى 30 رسالة تاريخية (مع الوسائط اختيارياً).
- **`SVC-06` المراسلة وصندوق الوارد (`syncRealInboxFromAccount`, `sendRealDirectMessage`, `markThreadReadOnTelegram`)**: تزامن المحادثات الخاصة عبر MTProto، ترسل نصاً أو تعيد توجيه منشور قناة (`ForwardMessages`)، وتعلم الرسائل مقروءة عبر `ReadHistory`.
- **`SVC-07` النمو والتعزيز عبر MTProto (`joinOrLeaveTelegramChat`, `batchJoinOrLeaveTelegramChat`, `reactAndViewTelegramPost`, `voteInTelegramPoll`, `postNeuroCommentOnChannel`)**: الانضمام/المغادرة (يدعم `t.me/+Hash` و`joinchat/`), تسجيل مشاهدات `GetMessagesViews` وتفاعلات، التصويت `SendVote` (مع `poll.answers[optionIndex].option`), وجلب رسالة النقاش المرتبطة عبر `GetDiscussionMessage` للتعليق عليها.
- **`SVC-08` خدمات Bot API (`registerRealBotToken`, `syncBotUpdatesToInbox`, `sendBotRichPost`, `sendBotReplyMessage`, `sendBotPollToChat`, `fetchBotChatSummary`)**: استدعاءات مباشرة لـ `api.telegram.org` مع أزرار Inline (`inline_keyboard`) ودعم الصور (`sendPhoto`) والاستطلاعات (`sendPoll`).
- **`SVC-09` محرك الشبكة وفحص SSRF (`server/netTools.ts`)**: `validatePublicHost` + `probeSocks5Proxy` + `measureTcpConnect` + `getRealTelegramDcTelemetry`.
- **`SVC-10` منسّق الحملات والمجدولات (`server/campaignRunner.ts`)**: يدير دورة تنفيذ `tasks`, `followUpRule`, `scheduled_posts`, `autoWarmerConfig`.

### 6.2 قواعد العمل والتحقق المشتركة (`RULE`)

| المعرف | القاعدة | الصيغة / السلوك الفعلي |
| :--- | :--- | :--- |
| `RULE-01` | حساب نقاط الثقة (`calculateTrustScore`) | الأساس `15` + `min(25, round(age*0.5))` + `20(2FA)` + `10(Avatar)` + `10(Bio)` + `min(20, round(warmingHours*1.25))`؛ يُخصم `-30` لـ `PeerFlood/Quarantined`، `-10` لـ `FloodWait/Proxy Dead`، وتُسقف بـ `10` لـ `Frozen/Banned/Session Revoked`، والناتج محصور `[0..100]`. |
| `RULE-02` | أهلية العامل (`isEligibleForProduction`) | يجب تحقق الأربعة معاً: `state === 'Active'` و `trustScore >= minTrust` (65 افتراضياً) و `dailyAddsUsed < dailyAddsCap` و `proxyId !== null`. |
| `RULE-03` | خوارزميات التدوير (`selectNextWorkerAccount`) | `round-robin`: تبديل 1:1؛ `dynamic-batch`: دفعة متغيرة `min(remainingCap, 2 + (idx % 4))` أي 2–5؛ `weighted-health`: يختار الأعلى في `(trustScore*2 + headroom)` بدفعة 3. |
| `RULE-04` | نطاق التأخير حسب الوضع (`getModeDelayRange`) | `conservative` (آمن): 45–90ث؛ `balanced` (متوازن): 20–45ث؛ `aggressive` (سريع): 8–18ث؛ يُضاف عشوائياً `jitter` في `campaignRunner`. |
| `RULE-05` | معالجة أخطاء تيليغرام (`mapTelegramErrorToAccountState`) | `FLOOD_WAIT`: حالة `FloodWait` + عد تنازلي + تسجيل خطأ؛ `PEER_FLOOD`: عزل `Quarantined` 72 ساعة + خصم 25 من الثقة؛ `AUTH_KEY_UNREGISTERED/SESSION_REVOKED`: `Session Revoked`؛ `PHONE_NUMBER_BANNED`: `Banned` + ثقة 0. |
| `RULE-06` | تحويل الخصوصية والأخطاء الدائمة | خطأ `USER_PRIVACY_RESTRICTED` ينقل العضو لـ `inDmFallbackQueue=true` دون إيقاف الحملة. أخطاء `USERNAME_INVALID/USER_ID_INVALID/PEER_ID_INVALID/USER_NOT_PARTICIPANT` تتخطى العضو في الحملات. |
| `RULE-07` | تبديل البروكسي الساقط (`handleProxyDropException`) | عند سقوط البروكسي (في `check-all`): يبحث عن أول بروكسي `standby` أو `online` بديل؛ إن وجد ينقل الحساب إليه وإلا يصبح الحساب `Proxy Dead`. (بروتوكول `HTTP` مرفوض لاتصالات MTProto في `buildProxyOption`). |
| `RULE-08` | بوابة أمان SSRF (`validatePublicHost`) | ترفض `localhost`، `.local`، `.internal`، عناوين IPv4 الخاصة/Loopback/Link-Local (`127/8, 10/8, 172.16-31, 192.168/16, 169.254/16, 0/8`)، وIPv6 المحلية (`::1, ::, fe80:, fc/fd, ::ffff:...`) بعد حل DNS. |
| `RULE-09` | التحقق من ساعات العمل (`isWithinWorkSchedule`) | عند `enabled=true`: يفحص اليوم والساعة `HH:MM` في `schedule.timezone` (يدعم النطاق العابر لمنتصف الليل). عند الخروج يدخل المهام في `scheduled_sleep` ويعيدها تلقائياً عند الدخول. |
| `RULE-10` | محول صيغ الجلسات (`convertSessionInputToGramJs`) | يحوّل GramJS/Telethon (بادئة `1`، طول 263/275 بايت)، Pyrogram v1/v2 (262/266/267/271 بايت)، وJSON (`session_string` أو `auth_key` hex 512 محرفاً)؛ ويرفض مجلد `TData` الثنائي مع رسالة توجيهية. |
| `RULE-11` | المصفاة ذات 12 معياراً (`filterAudienceLeads`) | تصفية نصية، استبعاد البوتات/المشرفين/المحذوفين، اشتراط `@username` أو صورة، `Premium` فقط، نافذة `lastSeen`، الحد الأدنى `aiScore`، لغة `aiLanguage`، كلمات محظورة مخصصة، والقائمة السوداء العالمية (`userId/username/keyword`). |
| `RULE-12` | القائمة السوداء والتنظيف (`isLeadBlacklisted` vs `/deduplicate`) | المصفاة وحملات `/api/campaigns/start` تطابق الأنواع الثلاثة (`keyword`, `userId`, `username`). لكن `POST /api/leads/deduplicate` يتحقق من تكرار `userId` ومن `keyword` و `userId` فقط (لا يفحص قواعد `type='username'`). |
| `RULE-13` | معالج النصوص المتغيرة (`resolveSpintax`) | يدعم التداخل حتى 4 تمريرات، يستبدل `{الاسم}` بالمتغير الممرر، ويختار من البدائل `{أ|ب|ج}` بناءً على `seed` متزايد. |
| `RULE-14` | تعقيم خلايا CSV (`sanitizeCsvCell`) | يضاعف علامات الاقتباس `"` ويسبق القيم البادئة بـ `=`, `+`, `-`, `@`, `\t`, `\r` بعلامة `'` لمنع CSV Formula Injection. |
| `RULE-15` | تطبيع المعرفات (`normalizeTelegramHandle`) | يبقي الأرقام (`chatId`) كما هي، يحافظ على روابط الدعوة الخاصة `https://t.me/+Hash` أو `joinchat/`، ويحوّل روابط `t.me/name` أو النصوص إلى `@name`. |
| `RULE-16` | محلل الاستيراد الجماعي للبروكسي والسوداء | `parseBulkProxies`: يدعم `t.me/proxy` و`tg://proxy` و`socks5://`/`http://` و`host:port[:user:pass]` (بحد 30). `parseBulkBlacklist`: يصنف تلقائياً `@` كـ `username` و5–15 رقماً كـ `userId` وما سواها حسب النوع الافتراضي (بحد 200). |
| `RULE-17` | تحليل رد `@SpamBot` (`parseSpamBotReply`) | يطابق نصوص الحرية (`no limits`/`good news`) أو التاريخ (`until ... UTC`) أو المؤقت (افتراضي 72س) أو الحظر الدائم (`permanently`). |
| `RULE-18` | المتابعة متعددة الخطوات (`shouldSendMultiStepFollowUp`) | يتوقف إذا كان `converted` أو آخر رسالة من `lead` أو بلغ الحد؛ يحفظ حتى 5 خطوات في الخادم (3 في الواجهة) بانتظار `[1..360]` ساعة بعد `lastOutboundAt`. |

---

## 7. مخطط قاعدة البيانات الموحد (`data/omni_suite.db`)

تتألف القاعدة من **13 جدولاً**؛ أي تعديل عليها يستدعي `notifyStateChanged()`.

| المعرف | الجدول | المفتاح الأساسي والصلات | الأعمدة والحقول الفعلية (`*` = مشفر عند توفر `OMNI_ENCRYPTION_KEY`) |
| :--- | :--- | :--- | :--- |
| `DB-01` | `settings` | `key` (PK) | `key`, `value` (JSON لـ: `executionMode`, `killSwitchTriggered`, `schedule`, `followUpRule`, `autoResponderRule`, `autoWarmerConfig`, `lastDailyResetDate`) |
| `DB-02` | `proxies` | `id` (PK) | `id`, `protocol`, `host`, `port`, `username`, `password*`, `secret*`, `country`, `latencyMs`, `status`, `assignedAccountCount` (يُحسب حياً بالاستعلام الفرعي من `accounts.proxyId`) |
| `DB-03` | `api_keys` | `id` (PK)، يشير منطقياً لـ `proxies.id` | `id`, `apiId`, `apiHash*`, `appTitle`, `boundProxyId`, `createdAt` (مُقنّع في `/api/state`) |
| `DB-04` | `bot_tokens` | `id` (PK) | `id`, `botUsername`, `botName`, `token*`, `createdAt` (مُقنّع في `/api/state`) |
| `DB-05` | `accounts` | `id` (PK)، يشير لـ `proxies.id` و`api_keys.id` | `id`, `phone`, `displayName`, `username`, `state`, `sessionFormat`, `sessionString*`, `proxyId`, `apiKeyId`, `fingerprintJson`, `has2FA`, `hasAvatar`, `hasBio`, `bio`, `sessionAgeDays`, `warmingHours`, `trustScore`, `dailyAddsUsed`, `dailyAddsCap`, `dailyDmsUsed`, `floodWaitSeconds`, `quarantineUntilIso`, `spamBotSummary`, `lastCheckedAt` (يشتق `hasConnectedSession` إذا طول الجلسة > 10) |
| `DB-06` | `leads` | `id` (PK) | `id`, `userId`, `username`, `displayName`, `bio`, `phone`, `isBot`, `isAdmin`, `isDeleted`, `hasPhoto`, `isPremium`, `lastSeen`, `sourceGroup`, `recentMessage`, `aiScore`, `aiCategory`, `aiLanguage`, `aiReason`, `inDmFallbackQueue` |
| `DB-07` | `threads` | `id` (PK)، يشير لـ `accounts.id` أو `bot-...` | `id`, `peerId`, `leadName`, `leadUsername`, `accountId`, `accountPhone`, `accountName`, `unreadCount`, `status`, `lastOutboundAt`, `followUpSent`, `followUpStep`, `notes` |
| `DB-08` | `messages` | `id` (PK)، `threadId` FK -> `threads.id` (`ON DELETE CASCADE`) | `id`, `threadId`, `sender` (`lead`/`account`), `text`, `timestamp` |
| `DB-09` | `tasks` | `id` (PK) | `id`, `title`, `module`, `status`, `progress`, `total`, `activeAccountPhone`, `algorithm`, `lastEvent`, `configJson` (محجوب في `/api/state`) |
| `DB-10` | `logs` | `id` (PK) | `id`, `timestamp`, `scenario`, `accountPhone`, `actionTaken`, `severity` (`listLogs` يعيد أحدث 100 سجل) |
| `DB-11` | `blacklist` | `id` (PK) | `id`, `type` (`keyword`/`userId`/`username`), `value`, `reason` |
| `DB-12` | `daily_stats` | `date` (PK `YYYY-MM-DD`) | `date`, `adds`, `dms`, `scrapes`, `errors` (`listDailyStats` يعيد 14 يوماً؛ النسخة الاحتياطية 30 يوماً) |
| `DB-13` | `scheduled_posts` | `id` (PK)، يشير لـ `bot_tokens.id` | `id`, `botId`, `chatId`, `text`, `mediaUrl`, `buttonText`, `buttonUrl`, `scheduleAtIso`, `status` (`pending`/`sent`/`failed`), `lastError` |

---

## 8. فهرس واجهات برمجة التطبيقات (`API-01` .. `API-73`)

### أ. الحالة، التهيئة، المهام، والنسخ الاحتياطي
| المعرف | الطريقة والمسار | الخدمة / القاعدة | الجداول المتأثرة | الإجراء المرتبط |
| :--- | :--- | :--- | :--- | :--- |
| `API-01` | `GET /api/health` | فحص حياة الخادم (`{ ok: true }`) | — | مسبار خادم (بدون زر واجهة) |
| `API-02` | `GET /api/state` | `getFullClientState` (يقنّع الأسرار) | `DB-01..13` (قراءة) | التحميل التلقائي + `AUTO-01/03` |
| `API-03` | `GET /api/events` | بث SSE لتغييرات الحالة | — | `AUTO-01` |
| `API-04` | `GET /api/telemetry` | `SVC-09` (`getRealTelegramDcTelemetry`) + RSS/Tasks | `DB-09` (قراءة) | `AUTO-02`, `[CC-003]` |
| `API-05` | `POST /api/settings/mode` | حفظ `executionMode` | `DB-01` | `[NV-005]` |
| `API-06` | `POST /api/settings/schedule` | حفظ `schedule` | `DB-01` | `[IN-009]` |
| `API-07` | `POST /api/settings/followup` | حفظ `followUpRule` (`RULE-18`) | `DB-01`, `DB-10` | `[OR-007]` |
| `API-08` | `POST /api/settings/auto-responder` | حفظ `autoResponderRule` | `DB-01`, `DB-10` | `[OR-008]` |
| `API-09` | `POST /api/warmer/auto-config` | حفظ `autoWarmerConfig` | `DB-01`, `DB-10` | `[WM-005]` |
| `API-10` | `POST /api/tasks/kill-switch` | تفعيل الإيقاف الطارئ وتعليق `running` | `DB-01`, `DB-09`, `DB-10` | `[NV-006]` |
| `API-11` | `POST /api/tasks/resume` | فك الإيقاف الطارئ واستئناف `suspended` | `DB-01`, `DB-09`, `DB-10` | `[NV-007]` |
| `API-12` | `POST /api/tasks/:id/toggle` | تبديل `running`/`paused` + `triggerImmediateCampaignTick` | `DB-01`, `DB-09` | `[CC-005]`, `[AD-004]` |
| `API-13` | `DELETE /api/tasks/:id` | حذف مهمة | `DB-09` | `[CC-006]`, `[AD-004]` |
| `API-14` | `DELETE /api/logs` | مسح سجل الأحداث | `DB-10` | `[CC-009]` |
| `API-15` | `POST /api/campaigns/start` | إطلاق حملة `group_add` / `dm_outreach` (`RULE-02/03/12/15`) | `DB-01`, `DB-09`, `DB-10` | `[AD-003]`, `[OR-004]` |
| `API-16` | `GET /api/backup/export-raw` | `exportFullDatabaseSnapshot` (يحوي كل الجداول مفكوكة التشفير) | `DB-01..13` (قراءة) | `[IN-010]` |
| `API-17` | `POST /api/backup/restore` | `restoreFullDatabaseSnapshot` + سجل | `DB-01..13` (استبدال) | `[IN-011]` |

### ب. الحسابات، مفاتيح API، والبوتات
| المعرف | الطريقة والمسار | الخدمة / القاعدة | الجداول المتأثرة | الإجراء المرتبط |
| :--- | :--- | :--- | :--- | :--- |
| `API-18` | `POST /api/api-keys` | إضافة مفتاح `my.telegram.org` | `DB-03` | `[AV-020]` |
| `API-19` | `DELETE /api/api-keys/:id` | حذف مفتاح API | `DB-03` | `[AV-021]` |
| `API-20` | `POST /api/bots` | `SVC-08` (`registerRealBotToken` عبر `getMe`) | `DB-04`, `DB-10` | `[AV-018]` |
| `API-21` | `DELETE /api/bots/:id` | حذف بوت | `DB-04` | `[AV-019]` |
| `API-22` | `POST /api/bots/:id/sync-inbox` | `SVC-08` (`syncBotUpdatesToInbox` عبر `getUpdates`) | `DB-07`, `DB-08` | `[OR-009]` |
| `API-23` | `POST /api/bots/:id/post-rich` | `SVC-08` (`sendBotRichPost`) | `DB-10` | `[GR-003]` |
| `API-24` | `POST /api/bots/:id/poll` | `SVC-08` (`sendBotPollToChat`) | `DB-10` | `[GR-007]` |
| `API-25` | `POST /api/bots/:id/chat-info` | `SVC-08` (`fetchBotChatSummary`) | — | `[SC-007]`, `[AD-007]`, `[GR-002]` |
| `API-26` | `POST /api/accounts/login/start` | `SVC-01` (`startRealPhoneLogin`) | `DB-10` | `[AV-006]` |
| `API-27` | `POST /api/accounts/login/complete` | `SVC-01` (`completeRealPhoneLogin` — OTP/2FA) | `DB-05`, `DB-10` | `[AV-007]`, `[AV-008]` |
| `API-28` | `POST /api/accounts/import-session` | `SVC-01` + `RULE-10` | `DB-05`, `DB-10` | `[AV-010]` |
| `API-29` | `GET /api/accounts/:id/export-session` | `SVC-01` (`exportAccountSessionBundle`) | `DB-05`, `DB-03` (قراءة) | `[AV-012]` |
| `API-30` | `POST /api/accounts/bulk-health-check` | `SVC-02` (حتى 15 جلسة بفاصل 700ms) | `DB-05`, `DB-10` | `[AV-022]` |
| `API-31` | `POST /api/accounts/:id/spambot` | `SVC-02` + `RULE-17` | `DB-05`, `DB-10` | `[AV-023]` |
| `API-32` | `POST /api/accounts/:id/spambot-appeal` | `SVC-02` (`submitSpamBotAppeal`) | `DB-10` | `[AV-024]` |
| `API-33` | `POST /api/accounts/:id/release-quarantine` | فك الحجر إلى `Warming` + `RULE-01` | `DB-05` | `[CC-010]`, `[AV-025]` |
| `API-34` | `POST /api/accounts/:id/warming` | `+1` ساعة تسخين + `RULE-01` + ترقية تلقائية عند 65% | `DB-05`, `DB-10` | `[WM-004]` |
| `API-35` | `PATCH /api/accounts/:id/proxy` | ربط/فك بروكسي (+ إحياء `Proxy Dead -> Active`) | `DB-05`, `DB-10` | `[AV-011]` |
| `API-36` | `PATCH /api/accounts/:id/limits` | تحديث `dailyAddsCap` (5–100) | `DB-05`, `DB-10` | `[AV-016]` |
| `API-37` | `POST /api/accounts/:id/profile` | `SVC-02` (`updateAccountTelegramProfile`) | `DB-05`, `DB-10` | `[AV-016]` |
| `API-38` | `POST /api/accounts/:id/warm-action` | `SVC-03` (`runRealWarmChannelAction`) | `DB-05`, `DB-10` | `[WM-003]` |
| `API-39` | `POST /api/warmer/mesh-chat` | `SVC-03` (`runRealMeshChat`) | `DB-05`, `DB-10`, `DB-12` | `[WM-006]` |
| `API-40` | `DELETE /api/accounts/:id` | حذف حساب | `DB-05` | `[AV-017]` |

### ج. السحب، المختبر، الإضافة، الوارد، النمو، البنية، والذكاء
| المعرف | الطريقة والمسار | الخدمة / القاعدة | الجداول المتأثرة | الإجراء المرتبط |
| :--- | :--- | :--- | :--- | :--- |
| `API-41` | `POST /api/scraper/extract` | `SVC-04` (5 أوضاع، حتى 500 عضو) + `RULE-15` | `DB-06`, `DB-10`, `DB-12` | `[SC-003]` |
| `API-42` | `POST /api/scraper/discover` | `SVC-04` (`contacts.Search` / `GetChannelRecommendations`) | `DB-10` | `[SC-005]` |
| `API-43` | `POST /api/scraper/enrich-bios` | `SVC-04` (`GetFullUser` حتى 25 عضواً) | `DB-06`, `DB-10` | `[AL-006]` |
| `API-44` | `POST /api/scraper/messages` | `SVC-04` + ترجمة Gemini اختيارية (حتى 20 منشوراً) | `DB-10` | `[SC-008]` |
| `API-45` | `POST /api/adder/clone-group` | `SVC-05` (`cloneTelegramGroup` حتى 30 رسالة) | `DB-10` | `[AD-008]` |
| `API-46` | `POST /api/leads/import` | حفظ سجلات مستوردة | `DB-06`, `DB-10` | `[SC-004]`, `[AL-004]` |
| `API-47` | `DELETE /api/leads/:id` | حذف سجل عضو | `DB-06` | `[AL-008]` |
| `API-48` | `POST /api/leads/:id/dm-fallback` | تبديل `inDmFallbackQueue` | `DB-06`, `DB-10` | `[AD-005]` |
| `API-49` | `POST /api/leads/deduplicate` | حذف التكرار + المحظورين (`RULE-12`) | `DB-06` | `[AL-002]` |
| `API-50` | `POST /api/leads/check-phones` | `SVC-04` (`ImportContacts` + حذف فوري، حتى 100 رقم) | `DB-10` | `[AL-010]` |
| `API-51` | `POST /api/leads/save-phone-results` | حفظ الأرقام المسجلة في الجمهور | `DB-06`, `DB-10` | `[AL-011]` |
| `API-52` | `POST /api/inbox/sync` | `SVC-06` + `EXT-03` (رد آلي لآخر محادثتين غير مقروءتين من `lead`) | `DB-07`, `DB-08`, `DB-10`, `DB-12` | `[OR-009]` |
| `API-53` | `POST /api/inbox/send` | `SVC-06` أو `SVC-08` (MTProto أو Bot) | `DB-07`, `DB-08`, `DB-10`, `DB-12` | `[OR-005]`, `[OR-016]` |
| `API-54` | `PATCH /api/inbox/threads/:id` | تحديث حالة المحادثة وتصفير `unreadCount` | `DB-07` | `[OR-012]` |
| `API-55` | `PATCH /api/inbox/threads/:id/notes` | حفظ ملاحظات CRM للمحادثة | `DB-07` | `[OR-015]` |
| `API-56` | `POST /api/inbox/threads/:id/read` | `SVC-06` (`ReadHistory` + تصفير محلي) | `DB-07` | `[OR-011]` |
| `API-57` | `POST /api/growth/join-leave` | `SVC-07` (`joinOrLeaveTelegramChat` + `RULE-15`) | `DB-10` | `[GR-009]` |
| `API-58` | `POST /api/growth/batch-join-leave` | `SVC-07` (`batchJoinOrLeaveTelegramChat`) | `DB-10` | `[GR-010]` |
| `API-59` | `POST /api/growth/react-post` | `SVC-07` (`reactAndViewTelegramPost`) | `DB-10` | `[GR-006]` |
| `API-60` | `POST /api/growth/vote-poll` | `SVC-07` (`voteInTelegramPoll`) | `DB-10` | `[GR-008]` |
| `API-61` | `POST /api/growth/neurocomment` | `SVC-07` + `EXT-03` أو `RULE-13` | `DB-10`, `DB-12` | `[OR-006]` |
| `API-62` | `POST /api/growth/scheduled-posts` | جدولة منشور بوت (`status='pending'`) | `DB-13`, `DB-10` | `[GR-004]` |
| `API-63` | `DELETE /api/growth/scheduled-posts/:id` | حذف منشور مجدول | `DB-13` | `[GR-005]` |
| `API-64` | `POST /api/proxies` | `RULE-08` + `SVC-09` (SOCKS5 / TCP) | `DB-02`, `DB-10` | `[IN-002]` |
| `API-65` | `POST /api/proxies/bulk` | `RULE-16` (بحد 30) + `RULE-08` + `SVC-09` | `DB-02`, `DB-10` | `[IN-003]` |
| `API-66` | `POST /api/proxies/check-all` | `RULE-08` + `SVC-09` + `RULE-07` (Failover) | `DB-02`, `DB-05`, `DB-10` | `[IN-004]` |
| `API-67` | `DELETE /api/proxies/:id` | حذف بروكسي | `DB-02` | `[IN-005]` |
| `API-68` | `POST /api/blacklist` | إضافة قاعدة قائمة سوداء | `DB-11` | `[OR-014]`, `[IN-006]` |
| `API-69` | `POST /api/blacklist/bulk` | `RULE-16` (بحد 200) + حفظ | `DB-11`, `DB-10` | `[IN-007]` |
| `API-70` | `DELETE /api/blacklist/:id` | حذف قاعدة قائمة سوداء | `DB-11` | `[IN-008]` |
| `API-71` | `POST /api/ai/lead-score` | `EXT-03` تقييم دفعة (حتى 15 عضواً) | `DB-06` | `[AL-009]` |
| `API-72` | `POST /api/ai/spintax` | `EXT-03` توليد قالب Spintax عربي | — | `[OR-002]` |
| `API-73` | `POST /api/ai/inbox-reply` | `EXT-03` اقتراح رد من سجل المحادثة | — | `[OR-013]` |

> **ملاحظة ترقيم**: عدد مسارات API الفعلية هو **73 مساراً** (`API-01` .. `API-73` بعد احتساب `/api/health`، `/api/state`، `/api/events`، `/api/telemetry` وكل مسارات CRUD/Action في `server.ts` حتى السطر 1782، باستثناء مسار التقاط SPA `app.get('*')`).
