import React, { useMemo, useState } from 'react';
import {
  Activity,
  Bot,
  Copy,
  Download,
  Edit3,
  FolderPlus,
  KeyRound,
  Lock,
  LogOut,
  MessageCircleWarning,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { ACCOUNT_STATE_META } from '../../data/navigation';
import {
  extractPhoneCountryCode,
  filterVaultAccounts,
  getCountryCodeLabel,
} from '../../engine/accountVaultLogic';
import { generateRandomDeviceFingerprint } from '../../engine/omniLogic';
import type {
  AccountContactEntry,
  AccountFolder,
  ApiKeyEntry,
  BotTokenSummary,
  DeviceFingerprintRecord,
  ProxyNode,
  SessionFormat,
  TelegramAccount,
} from '../../types/omni';
import { FingerprintsDbPanel } from './FingerprintsDbPanel';
import { SmsRegistrationPanel } from './SmsRegistrationPanel';

interface AccountVaultViewProps {
  subModule: string;
  onChangeSubModule: (subId: string) => void;
  accounts: TelegramAccount[];
  accountFolders: AccountFolder[];
  fingerprints: DeviceFingerprintRecord[];
  apiKeys: ApiKeyEntry[];
  botTokens: BotTokenSummary[];
  proxies: ProxyNode[];
  onRefreshState: () => Promise<void>;
  onAddApiKey: (apiId: string, apiHash: string, appTitle: string, boundProxyId: string | null) => Promise<void>;
  onDeleteApiKey: (id: string) => Promise<void>;
  onAddBotToken: (token: string) => Promise<void>;
  onDeleteBotToken: (id: string) => Promise<void>;
  onDeleteAccount: (id: string) => Promise<void>;
  onCheckSpamBot: (accountId: string) => Promise<void>;
  onReleaseQuarantine: (accountId: string) => Promise<void>;
}

function formatRemainingQuarantine(iso: string | null): string | null {
  if (!iso) return null;
  const diffMs = Date.parse(iso) - Date.now();
  if (!Number.isFinite(diffMs) || diffMs <= 0) return 'جاهز لفك الحجر';
  const totalMin = Math.ceil(diffMs / 60000);
  const hours = Math.floor(totalMin / 60);
  const mins = totalMin % 60;
  return `ينتهي بعد ${hours}س ${mins}د`;
}

export const AccountVaultView: React.FC<AccountVaultViewProps> = ({
  subModule,
  onChangeSubModule,
  accounts,
  accountFolders,
  fingerprints,
  apiKeys,
  botTokens,
  proxies,
  onRefreshState,
  onAddApiKey,
  onDeleteApiKey,
  onAddBotToken,
  onDeleteBotToken,
  onDeleteAccount,
  onCheckSpamBot,
  onReleaseQuarantine,
}) => {
  // Real MTProto Interactive Login Modal
  const [loginModalOpen, setLoginModalOpen] = useState(false);
  const [loginStep, setLoginStep] = useState<1 | 2 | 3>(1);
  const [loginToken, setLoginToken] = useState('');
  const [phoneInput, setPhoneInput] = useState('');
  const [displayNameInput, setDisplayNameInput] = useState('');
  const [selectedApiKeyId, setSelectedApiKeyId] = useState(apiKeys[0]?.id ?? '');
  const [selectedProxyId, setSelectedProxyId] = useState(apiKeys[0]?.boundProxyId ?? '');
  const [loginFingerprintId, setLoginFingerprintId] = useState('');
  const [otpInput, setOtpInput] = useState('');
  const [twoFaInput, setTwoFaInput] = useState('');
  const [fingerprintSeed, setFingerprintSeed] = useState(0);
  const [loginLoading, setLoginLoading] = useState(false);
  const [formError, setFormError] = useState('');

  // Import Session Box (GramJS / Telethon / Pyrogram / JSON)
  const [importOpen, setImportOpen] = useState(false);
  const [importSessionStr, setImportSessionStr] = useState('');
  const [importFormat, setImportFormat] = useState<SessionFormat>('StringSession');
  const [importApiKeyId, setImportApiKeyId] = useState(apiKeys[0]?.id ?? '');
  const [importProxyId, setImportProxyId] = useState(apiKeys[0]?.boundProxyId ?? '');
  const [importFingerprintId, setImportFingerprintId] = useState('');
  const [importStatus, setImportStatus] = useState('');
  const [importError, setImportError] = useState('');

  // Folders, Search, Country Filter & Bulk Actions
  const [folderFilter, setFolderFilter] = useState<number | 'all'>('all');
  const [countryFilter, setCountryFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [newFolderColor, setNewFolderColor] = useState('#0284c7');
  const [targetMoveFolderId, setTargetMoveFolderId] = useState('1');
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulk2faOpen, setBulk2faOpen] = useState(false);
  const [bulk2faPassword, setBulk2faPassword] = useState('');
  const [bulk2faCurrent, setBulk2faCurrent] = useState('');
  const [vaultError, setVaultError] = useState('');

  // Account Contacts Modal (DB-18)
  const [contactsAcc, setContactsAcc] = useState<TelegramAccount | null>(null);
  const [contactsList, setContactsList] = useState<AccountContactEntry[]>([]);
  const [contactsImportText, setContactsImportText] = useState('');
  const [contactsBusy, setContactsBusy] = useState(false);
  const [contactsNotice, setContactsNotice] = useState('');
  const [contactsError, setContactsError] = useState('');

  // Export Session Bundle Modal
  const [exportBundle, setExportBundle] = useState<{
    phone: string;
    displayName: string;
    format: string;
    stringSession: string;
    jsonBundle: Record<string, unknown>;
  } | null>(null);
  const [exportCopied, setExportCopied] = useState(false);

  // Account Profile, Username & Limits Modal
  const [editingAcc, setEditingAcc] = useState<TelegramAccount | null>(null);
  const [profFirst, setProfFirst] = useState('');
  const [profLast, setProfLast] = useState('');
  const [profUsername, setProfUsername] = useState('');
  const [profBio, setProfBio] = useState('');
  const [profDailyCap, setProfDailyCap] = useState(35);
  const [profBusy, setProfBusy] = useState(false);
  const [profErr, setProfErr] = useState('');
  const [vaultNotice, setVaultNotice] = useState('');

  // Real API Key Form
  const [apiIdInput, setApiIdInput] = useState('');
  const [apiHashInput, setApiHashInput] = useState('');
  const [apiTitleInput, setApiTitleInput] = useState('');
  const [apiProxyInput, setApiProxyInput] = useState('');
  const [apiKeyError, setApiKeyError] = useState('');

  // Real Bot Token Form
  const [botTokenInput, setBotTokenInput] = useState('');
  const [botError, setBotError] = useState('');

  // SpamBot status & Bulk Check & Appeal
  const [spamBotBusyId, setSpamBotBusyId] = useState<string | null>(null);
  const [bulkCheckBusy, setBulkCheckBusy] = useState(false);
  const [spamBotNotice, setSpamBotNotice] = useState('');
  const [spamBotError, setSpamBotError] = useState('');
  const [appealAccId, setAppealAccId] = useState<string | null>(null);
  const [appealText, setAppealText] = useState(
    'Hello Telegram Team, I believe my account was restricted by mistake during normal personal conversations. Please review and restore my account.'
  );
  const [appealBusy, setAppealBusy] = useState(false);

  const previewFingerprint = generateRandomDeviceFingerprint(fingerprintSeed);

  const countryOptions = useMemo(() => {
    const set = new Set<string>();
    for (const acc of accounts) {
      const code = acc.phoneCountryCode || extractPhoneCountryCode(acc.phone);
      if (code) set.add(code);
    }
    return Array.from(set).sort();
  }, [accounts]);

  const filteredAccounts = useMemo(
    () =>
      filterVaultAccounts(accounts, {
        folderId: folderFilter,
        countryCode: countryFilter,
        query: searchQuery,
      }),
    [accounts, folderFilter, countryFilter, searchQuery]
  );

  const folderNameById = useMemo(() => {
    const map = new Map<number, string>();
    for (const f of accountFolders) {
      map.set(f.id, f.name);
    }
    return map;
  }, [accountFolders]);

  const handleSelectLoginApiKey = (keyId: string) => {
    setSelectedApiKeyId(keyId);
    const hit = apiKeys.find((k) => k.id === keyId);
    if (hit?.boundProxyId) setSelectedProxyId(hit.boundProxyId);
  };

  const handleSelectImportApiKey = (keyId: string) => {
    setImportApiKeyId(keyId);
    const hit = apiKeys.find((k) => k.id === keyId);
    if (hit?.boundProxyId) setImportProxyId(hit.boundProxyId);
  };

  const handleLoginSubmit = async () => {
    setFormError('');
    setLoginLoading(true);
    try {
      if (loginStep === 1) {
        const res = await fetch('/api/accounts/login/start', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            phone: phoneInput.trim(),
            displayName: displayNameInput.trim(),
            apiKeyId: selectedApiKeyId || apiKeys[0]?.id,
            proxyId: selectedProxyId || null,
            fingerprintSeed,
            fingerprintId: loginFingerprintId ? Number(loginFingerprintId) : null,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'تعذر إرسال رمز التحقق.');
        setLoginToken(data.loginToken);
        setLoginStep(2);
      } else if (loginStep === 2) {
        const res = await fetch('/api/accounts/login/complete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ loginToken, code: otpInput.trim() }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'فشل التحقق من الرمز.');
        if (data.needs2FA) {
          setLoginStep(3);
        } else {
          await onRefreshState();
          setLoginModalOpen(false);
          setLoginStep(1);
          setPhoneInput('');
          setOtpInput('');
        }
      } else {
        const res = await fetch('/api/accounts/login/complete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ loginToken, password: twoFaInput }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'كلمة مرور 2FA غير صحيحة.');
        await onRefreshState();
        setLoginModalOpen(false);
        setLoginStep(1);
        setPhoneInput('');
        setOtpInput('');
        setTwoFaInput('');
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'حدث خطأ أثناء الاتصال بتيليغرام.');
    } finally {
      setLoginLoading(false);
    }
  };

  const handleImportSession = async (e: React.FormEvent) => {
    e.preventDefault();
    setImportError('');
    setImportStatus('');
    try {
      const res = await fetch('/api/accounts/import-session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionString: importSessionStr,
          apiKeyId: importApiKeyId || apiKeys[0]?.id,
          proxyId: importProxyId || null,
          format: importFormat,
          fingerprintId: importFingerprintId ? Number(importFingerprintId) : null,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'تعذر استيراد الجلسة.');
      await onRefreshState();
      setImportSessionStr('');
      setImportStatus(`تم تحويل الجلسة (${importFormat}) وربط الحساب ${data.account?.displayName ?? ''} بنجاح.`);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'فشل التحقق من الجلسة.');
    }
  };

  const handleOpenExportSession = async (accountId: string) => {
    setVaultNotice('');
    try {
      const res = await fetch(`/api/accounts/${accountId}/export-session`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'تعذر تصدير الجلسة.');
      setExportCopied(false);
      setExportBundle(data);
    } catch (err) {
      setSpamBotError(err instanceof Error ? err.message : 'تعذر تصدير الجلسة.');
    }
  };

  const handleRebindProxy = async (accountId: string, proxyId: string) => {
    setVaultNotice('');
    const res = await fetch(`/api/accounts/${accountId}/proxy`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ proxyId: proxyId || null }),
    });
    if (res.ok) {
      await onRefreshState();
      setVaultNotice('تم تحديث ارتباط البروكسي للحساب.');
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingAcc) return;
    setProfBusy(true);
    setProfErr('');
    try {
      if (profDailyCap !== editingAcc.dailyAddsCap) {
        const capRes = await fetch(`/api/accounts/${editingAcc.id}/limits`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ dailyAddsCap: profDailyCap }),
        });
        if (!capRes.ok) {
          const capData = await capRes.json();
          throw new Error(capData.error || 'تعذر تحديث الحد اليومي.');
        }
      }

      if (editingAcc.hasConnectedSession) {
        const res = await fetch(`/api/accounts/${editingAcc.id}/profile`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            firstName: profFirst.trim(),
            lastName: profLast.trim(),
            bio: profBio.trim(),
            username: profUsername.trim() || undefined,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'فشل تحديث الملف الشخصي على تيليغرام.');
      }

      await onRefreshState();
      setEditingAcc(null);
      setVaultNotice('تم حفظ إعدادات الحساب والملف الشخصي على تيليغرام بنجاح.');
    } catch (err) {
      setProfErr(err instanceof Error ? err.message : 'تعذر تحديث الحساب.');
    } finally {
      setProfBusy(false);
    }
  };

  const handleCreateFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    setVaultError('');
    setVaultNotice('');
    try {
      const res = await fetch('/api/accounts/folders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: newFolderName.trim(), color: newFolderColor }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'تعذر إنشاء المجلد.');
      await onRefreshState();
      setNewFolderName('');
      setNewFolderOpen(false);
      setVaultNotice(`تم إنشاء مجلد «${data.folder?.name ?? ''}» بنجاح.`);
    } catch (err) {
      setVaultError(err instanceof Error ? err.message : 'فشل إنشاء المجلد.');
    }
  };

  const handleDeleteFolder = async (folderId: number) => {
    setVaultError('');
    setVaultNotice('');
    try {
      const res = await fetch(`/api/accounts/folders/${folderId}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'تعذر حذف المجلد.');
      if (folderFilter === folderId) setFolderFilter('all');
      await onRefreshState();
      setVaultNotice('تم حذف المجلد ونقل حساباته إلى المجلد النشط.');
    } catch (err) {
      setVaultError(err instanceof Error ? err.message : 'فشل حذف المجلد.');
    }
  };

  const handleRunSilentCheck = async (ids?: string[]) => {
    setBulkBusy(true);
    setVaultError('');
    setVaultNotice('');
    try {
      const res = await fetch('/api/accounts/silent-check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accountIds: ids && ids.length > 0 ? ids : undefined }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'فشل الفحص الصامت للحسابات.');
      await onRefreshState();
      setVaultNotice(`تم تنفيذ الفحص الصامت لـ ${data.checkedCount ?? 0} حساب بدون مراسلة @SpamBot.`);
    } catch (err) {
      setVaultError(err instanceof Error ? err.message : 'فشل الفحص الصامت.');
    } finally {
      setBulkBusy(false);
    }
  };

  const handleBulkMoveFolder = async () => {
    if (selectedIds.length === 0) return;
    setBulkBusy(true);
    setVaultError('');
    setVaultNotice('');
    try {
      const res = await fetch('/api/accounts/move-folder', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accountIds: selectedIds, folderId: Number(targetMoveFolderId) }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'تعذر نقل الحسابات.');
      await onRefreshState();
      setSelectedIds([]);
      setVaultNotice(`تم نقل ${data.movedCount ?? 0} حساب إلى المجلد المحدد.`);
    } catch (err) {
      setVaultError(err instanceof Error ? err.message : 'فشل نقل الحسابات.');
    } finally {
      setBulkBusy(false);
    }
  };

  const handleBulkAction = async (action: 'set_2fa' | 'reset_sessions' | 'delete') => {
    if (selectedIds.length === 0) return;
    setBulkBusy(true);
    setVaultError('');
    setVaultNotice('');
    try {
      const res = await fetch('/api/accounts/bulk-action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          accountIds: selectedIds,
          ...(action === 'set_2fa'
            ? { newPassword: bulk2faPassword, currentPassword: bulk2faCurrent || undefined }
            : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'فشل تنفيذ الإجراء الجماعي.');
      await onRefreshState();
      setSelectedIds([]);
      if (action === 'set_2fa') {
        setBulk2faOpen(false);
        setBulk2faPassword('');
        setBulk2faCurrent('');
        setVaultNotice(`تم تعيين التحقق بخطوتين لـ ${data.updatedCount ?? 0} حساب.`);
      } else if (action === 'reset_sessions') {
        setVaultNotice(`تم إنهاء الجلسات الأخرى لـ ${data.resetCount ?? 0} حساب.`);
      } else {
        setVaultNotice(`تمت إزالة ${data.deletedCount ?? 0} حساب من الخزينة.`);
      }
    } catch (err) {
      setVaultError(err instanceof Error ? err.message : 'فشل الإجراء الجماعي.');
    } finally {
      setBulkBusy(false);
    }
  };

  const handleOpenContacts = async (acc: TelegramAccount) => {
    setContactsAcc(acc);
    setContactsList([]);
    setContactsNotice('');
    setContactsError('');
    setContactsImportText('');
    setContactsBusy(true);
    try {
      const res = await fetch(`/api/accounts/${acc.id}/contacts`);
      const data = await res.json();
      if (res.ok) setContactsList(data.contacts ?? []);
    } catch {
      // ignore initial read error
    } finally {
      setContactsBusy(false);
    }
  };

  const handleSyncContacts = async () => {
    if (!contactsAcc) return;
    setContactsBusy(true);
    setContactsError('');
    setContactsNotice('');
    try {
      const res = await fetch(`/api/accounts/${contactsAcc.id}/contacts/sync`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'تعذر مزامنة جهات الاتصال.');
      setContactsList(data.contacts ?? []);
      setContactsNotice(`تمت مزامنة ${data.savedCount ?? 0} جهة اتصال من تيليغرام.`);
    } catch (err) {
      setContactsError(err instanceof Error ? err.message : 'فشل مزامنة جهات الاتصال.');
    } finally {
      setContactsBusy(false);
    }
  };

  const handleImportContacts = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!contactsAcc) return;
    setContactsBusy(true);
    setContactsError('');
    setContactsNotice('');
    try {
      const res = await fetch(`/api/accounts/${contactsAcc.id}/contacts/import`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rawText: contactsImportText }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'تعذر استيراد جهات الاتصال.');
      setContactsList(data.contacts ?? []);
      setContactsImportText('');
      setContactsNotice(`تم إرسال ${data.totalSubmitted ?? 0} رقم وإضافة ${data.importedCount ?? 0} جهة اتصال.`);
    } catch (err) {
      setContactsError(err instanceof Error ? err.message : 'فشل استيراد جهات الاتصال.');
    } finally {
      setContactsBusy(false);
    }
  };

  const handleDeleteContact = async (contactId: number) => {
    if (!contactsAcc) return;
    const res = await fetch(`/api/accounts/${contactsAcc.id}/contacts/${contactId}`, { method: 'DELETE' });
    const data = await res.json();
    if (res.ok) setContactsList(data.contacts ?? []);
  };

  const toggleSelectAccount = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const allFilteredSelected =
    filteredAccounts.length > 0 && filteredAccounts.every((acc) => selectedIds.includes(acc.id));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">خزينة الحسابات والبوتات الفعلية</h1>
          <p className="text-sm text-slate-600 mt-0.5">
            تسجيل دخول MTProto حقيقي، محوّل جلسات متعدد الصيغ (Telethon/Pyrogram/JSON)، وربط البوتات ومفاتيح API
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg w-full sm:w-auto">
          {[
            { id: 'sessions', label: '2.1 الجلسات والمجلدات' },
            { id: 'converter', label: '2.2 البوتات (Bot API)' },
            { id: 'api-gen', label: '2.3 مفاتيح API' },
            { id: 'spambot', label: '2.4 فحص @SpamBot' },
            { id: 'fingerprints', label: '2.5 بصمات الأجهزة' },
            { id: 'sms-reg', label: '2.6 التسجيل التلقائي SMS' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => onChangeSubModule(tab.id)}
              className={`min-h-[38px] px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                subModule === tab.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* 2.1 Real Sessions & Folders */}
      {subModule === 'sessions' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-sm text-slate-600">
              الحسابات المعروضة:{' '}
              <strong className="font-mono-tabular text-slate-900">
                {filteredAccounts.length} / {accounts.length}
              </strong>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {accounts.some((a) => a.hasConnectedSession) && (
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={() => handleRunSilentCheck()}
                  className="min-h-[44px] px-3.5 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-50 text-xs font-medium text-slate-800 flex items-center gap-1.5"
                >
                  <Activity className="w-4 h-4 text-sky-600" />
                  <span>{bulkBusy ? 'جاري الفحص...' : 'فحص صامت للكل'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setImportOpen((v) => !v)}
                className="min-h-[44px] px-4 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-800 flex items-center gap-1.5"
              >
                <Upload className="w-4 h-4" />
                <span>استيراد وتحويل جلسة</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setFormError('');
                  setLoginStep(1);
                  setLoginModalOpen(true);
                }}
                className="min-h-[44px] px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold flex items-center gap-1.5"
              >
                <Plus className="w-4 h-4" />
                <span>تسجيل دخول حقيقي</span>
              </button>
            </div>
          </div>

          {/* Folders & Country/Search Filter Bar */}
          <div className="bg-white border border-slate-200 rounded-xl p-3.5 space-y-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setFolderFilter('all')}
                className={`min-h-[34px] px-3 rounded-lg text-xs font-medium border transition-colors ${
                  folderFilter === 'all'
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                الكل (<span className="font-mono-tabular">{accounts.length}</span>)
              </button>

              {accountFolders.map((folder) => (
                <div
                  key={folder.id}
                  className={`inline-flex items-center rounded-lg border transition-colors ${
                    folderFilter === folder.id
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setFolderFilter(folder.id)}
                    className="min-h-[34px] px-3 text-xs font-medium flex items-center gap-1.5"
                  >
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: folder.color || '#0284c7' }}
                    />
                    <span>{folder.name}</span>
                    <span className="font-mono-tabular opacity-75">({folder.accountCount})</span>
                  </button>
                  {!folder.isSystem && (
                    <button
                      type="button"
                      aria-label={`حذف مجلد ${folder.name}`}
                      onClick={() => handleDeleteFolder(folder.id)}
                      className={`pe-2 ps-1 min-h-[34px] flex items-center transition-colors ${
                        folderFilter === folder.id
                          ? 'text-slate-300 hover:text-white'
                          : 'text-slate-400 hover:text-rose-600'
                      }`}
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}

              <button
                type="button"
                onClick={() => setNewFolderOpen((v) => !v)}
                className="min-h-[34px] px-2.5 rounded-lg border border-dashed border-slate-300 hover:border-slate-400 text-xs text-slate-600 flex items-center gap-1"
              >
                <FolderPlus className="w-3.5 h-3.5" />
                <span>مجلد جديد</span>
              </button>
            </div>

            {newFolderOpen && (
              <form onSubmit={handleCreateFolder} className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                <input
                  type="text"
                  required
                  placeholder="اسم المجلد الجديد (مثال: عملاء VIP)"
                  value={newFolderName}
                  onChange={(e) => setNewFolderName(e.target.value)}
                  className="flex-1 min-w-[180px] min-h-[38px] px-3 rounded-lg border border-slate-300 text-xs"
                />
                <input
                  type="color"
                  aria-label="لون المجلد"
                  value={newFolderColor}
                  onChange={(e) => setNewFolderColor(e.target.value)}
                  className="w-10 h-[38px] rounded border border-slate-300 bg-white p-0.5 cursor-pointer"
                />
                <button
                  type="submit"
                  className="min-h-[38px] px-3.5 rounded-lg bg-slate-900 text-white text-xs font-semibold"
                >
                  حفظ المجلد
                </button>
              </form>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
              <div className="relative sm:col-span-2">
                <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  placeholder="بحث بالاسم أو الرقم أو اسم المستخدم أو الحالة..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full min-h-[38px] pr-9 pl-3 rounded-lg border border-slate-200 text-xs"
                />
              </div>
              <select
                aria-label="تصفية حسب كود الدولة"
                value={countryFilter}
                onChange={(e) => setCountryFilter(e.target.value)}
                className="min-h-[38px] px-3 rounded-lg border border-slate-200 bg-white text-xs text-slate-700"
              >
                <option value="all">كل الدول ({accounts.length})</option>
                {countryOptions.map((code) => (
                  <option key={code} value={code}>
                    {getCountryCodeLabel(code)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {apiKeys.length === 0 && (
            <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex flex-wrap items-center justify-between gap-2">
              <span>لتسجيل الدخول إلى تيليغرام، أضف أولاً API ID و API Hash من my.telegram.org في تبويب 2.3 مفاتيح API.</span>
              <button
                type="button"
                onClick={() => onChangeSubModule('api-gen')}
                className="px-3 py-1.5 rounded-lg bg-amber-900 text-white font-semibold"
              >
                إضافة مفتاح API الآن
              </button>
            </div>
          )}

          {importOpen && (
            <form onSubmit={handleImportSession} className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
              <div className="text-sm font-semibold text-slate-900">
                استيراد وتحويل الجلسة (GramJS / Telethon / Pyrogram / JSON)
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <label htmlFor="imp-api" className="block text-xs font-medium text-slate-700 mb-1">
                    مفتاح API المرتبط
                  </label>
                  <select
                    id="imp-api"
                    value={importApiKeyId || apiKeys[0]?.id || ''}
                    onChange={(e) => handleSelectImportApiKey(e.target.value)}
                    className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 text-sm bg-white"
                  >
                    {apiKeys.length === 0 && <option value="">أضف مفتاح API أولاً</option>}
                    {apiKeys.map((k) => (
                      <option key={k.id} value={k.id}>
                        {k.appTitle} ({k.apiId})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="imp-fmt" className="block text-xs font-medium text-slate-700 mb-1">
                    صيغة المصدر (تحويل تلقائي لـ GramJS)
                  </label>
                  <select
                    id="imp-fmt"
                    value={importFormat}
                    onChange={(e) => setImportFormat(e.target.value as SessionFormat)}
                    className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 text-sm bg-white"
                  >
                    <option value="StringSession">GramJS StringSession</option>
                    <option value="Telethon">Telethon StringSession</option>
                    <option value="Pyrogram">Pyrogram StringSession (v1 / v2)</option>
                    <option value="JSON">حزمة JSON (session_string)</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="imp-fp" className="block text-xs font-medium text-slate-700 mb-1">
                    بصمة الجهاز (DB-15)
                  </label>
                  <select
                    id="imp-fp"
                    value={importFingerprintId}
                    onChange={(e) => setImportFingerprintId(e.target.value)}
                    className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 text-sm bg-white"
                  >
                    <option value="">توليد تلقائي عشوائي</option>
                    {fingerprints.map((fp) => (
                      <option key={fp.id} value={String(fp.id)}>
                        {fp.name} ({fp.platform})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="imp-proxy" className="block text-xs font-medium text-slate-700 mb-1">
                    البروكسي (اختياري)
                  </label>
                  <select
                    id="imp-proxy"
                    value={importProxyId}
                    onChange={(e) => setImportProxyId(e.target.value)}
                    className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 text-sm bg-white"
                  >
                    <option value="">اتصال مباشر</option>
                    {proxies.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.protocol} · {p.host}:{p.port}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label htmlFor="imp-str" className="block text-xs font-medium text-slate-700 mb-1">
                  نص الجلسة أو محتوى ملف JSON
                </label>
                <textarea
                  id="imp-str"
                  rows={3}
                  dir="ltr"
                  value={importSessionStr}
                  onChange={(e) => setImportSessionStr(e.target.value)}
                  placeholder='1BVtsOHwBu... أو {"session_string": "..."}'
                  className="w-full p-3 rounded-lg border border-slate-300 text-xs font-mono-tabular text-left"
                />
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="submit"
                  className="min-h-[40px] px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold"
                >
                  تحويل وحفظ الجلسة الفعلية
                </button>
                {importStatus && <span className="text-xs text-emerald-700">{importStatus}</span>}
                {importError && <span className="text-xs text-rose-700">{importError}</span>}
              </div>
            </form>
          )}

          {vaultNotice && <div className="text-xs text-emerald-700 font-medium">{vaultNotice}</div>}
          {vaultError && <div className="text-xs text-rose-700 font-medium">{vaultError}</div>}

          {selectedIds.length > 0 && (
            <div className="bg-slate-900 text-white rounded-xl p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span>
                  تم تحديد <strong className="font-mono-tabular">{selectedIds.length}</strong> حساب
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label="المجلد الهدف للنقل"
                    value={targetMoveFolderId}
                    onChange={(e) => setTargetMoveFolderId(e.target.value)}
                    className="min-h-[34px] px-2.5 rounded-lg bg-slate-800 border border-slate-700 text-xs text-white"
                  >
                    {accountFolders.map((f) => (
                      <option key={f.id} value={String(f.id)}>
                        {f.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={bulkBusy}
                    onClick={handleBulkMoveFolder}
                    className="min-h-[34px] px-3 rounded-lg bg-sky-600 hover:bg-sky-700 disabled:opacity-50 font-semibold"
                  >
                    نقل للمجلد
                  </button>
                  <button
                    type="button"
                    disabled={bulkBusy}
                    onClick={() => handleRunSilentCheck(selectedIds)}
                    className="min-h-[34px] px-3 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-50 flex items-center gap-1"
                  >
                    <Activity className="w-3.5 h-3.5" />
                    <span>فحص صامت</span>
                  </button>
                  <button
                    type="button"
                    disabled={bulkBusy}
                    onClick={() => setBulk2faOpen((v) => !v)}
                    className="min-h-[34px] px-3 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-50 flex items-center gap-1"
                  >
                    <Lock className="w-3.5 h-3.5" />
                    <span>تعيين 2FA</span>
                  </button>
                  <button
                    type="button"
                    disabled={bulkBusy}
                    onClick={() => handleBulkAction('reset_sessions')}
                    className="min-h-[34px] px-3 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-50 flex items-center gap-1"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>إنهاء الجلسات الأخرى</span>
                  </button>
                  <button
                    type="button"
                    disabled={bulkBusy}
                    onClick={() => handleBulkAction('delete')}
                    className="min-h-[34px] px-3 rounded-lg bg-rose-700 hover:bg-rose-800 disabled:opacity-50 flex items-center gap-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>حذف المحدد</span>
                  </button>
                </div>
              </div>

              {bulk2faOpen && (
                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-800 text-xs">
                  <input
                    type="password"
                    dir="ltr"
                    aria-label="كلمة مرور 2FA الجديدة"
                    placeholder="New 2FA password..."
                    value={bulk2faPassword}
                    onChange={(e) => setBulk2faPassword(e.target.value)}
                    className="flex-1 min-w-[160px] min-h-[36px] px-3 rounded-lg bg-slate-800 border border-slate-700 text-white text-left"
                  />
                  <input
                    type="password"
                    dir="ltr"
                    aria-label="كلمة المرور الحالية"
                    placeholder="Current 2FA (optional)"
                    value={bulk2faCurrent}
                    onChange={(e) => setBulk2faCurrent(e.target.value)}
                    className="flex-1 min-w-[160px] min-h-[36px] px-3 rounded-lg bg-slate-800 border border-slate-700 text-white text-left"
                  />
                  <button
                    type="button"
                    disabled={bulkBusy}
                    onClick={() => handleBulkAction('set_2fa')}
                    className="min-h-[36px] px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 font-semibold"
                  >
                    تطبيق 2FA
                  </button>
                </div>
              )}
            </div>
          )}

          {filteredAccounts.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
              {accounts.length === 0
                ? 'لا توجد حسابات تيليغرام مسجلة حالياً. اضغط «تسجيل دخول حقيقي» للاتصال بحساب فعلي.'
                : 'لا توجد حسابات مطابقة لمعايير التصفية الحالية.'}
            </div>
          ) : (
            <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-200">
              <div className="px-4 py-2.5 flex items-center justify-between text-xs text-slate-600 bg-slate-50 rounded-t-xl">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={allFilteredSelected}
                    onChange={(e) => {
                      if (e.target.checked) {
                        setSelectedIds(filteredAccounts.map((a) => a.id));
                      } else {
                        setSelectedIds([]);
                      }
                    }}
                    className="rounded border-slate-300"
                  />
                  <span>تحديد الكل ({filteredAccounts.length})</span>
                </label>
                {selectedIds.length > 0 && (
                  <button type="button" onClick={() => setSelectedIds([])} className="text-sky-700 hover:underline">
                    إلغاء التحديد
                  </button>
                )}
              </div>

              {filteredAccounts.map((acc) => {
                const meta = ACCOUNT_STATE_META[acc.state];
                const folderName = folderNameById.get(acc.folderId ?? 1);
                const countryCode = acc.phoneCountryCode || extractPhoneCountryCode(acc.phone);
                return (
                  <div key={acc.id} className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                    <div className="min-w-0 flex items-start gap-3">
                      <input
                        type="checkbox"
                        aria-label={`تحديد ${acc.displayName}`}
                        checked={selectedIds.includes(acc.id)}
                        onChange={() => toggleSelectAccount(acc.id)}
                        className="mt-1 rounded border-slate-300"
                      />
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2 text-sm">
                          <span className="font-semibold text-slate-900">{acc.displayName}</span>
                          <span className="font-mono-tabular text-xs text-slate-500" dir="ltr">
                            {acc.phone}
                          </span>
                          {countryCode && (
                            <span className="font-mono-tabular text-xs text-slate-400" dir="ltr">
                              ({countryCode})
                            </span>
                          )}
                          {acc.username && (
                            <span className="font-mono-tabular text-xs text-slate-500" dir="ltr">
                              {acc.username}
                            </span>
                          )}
                          <span className={`text-xs font-semibold ${meta.textColor}`}>· {meta.labelAr}</span>
                          {folderName && <span className="text-xs text-slate-500">· {folderName}</span>}
                        </div>
                        <div className="text-xs text-slate-600">
                          <span className="font-mono-tabular">{acc.sessionFormat}</span> · ثقة{' '}
                          <span className="font-mono-tabular">{acc.trustScore}%</span> · إضافة{' '}
                          <span className="font-mono-tabular">
                            {acc.dailyAddsUsed}/{acc.dailyAddsCap}
                          </span>{' '}
                          · دعوات <span className="font-mono-tabular">{acc.totalInvitesCount ?? 0}</span> · رسائل{' '}
                          <span className="font-mono-tabular">{acc.totalDmsCount ?? 0}</span> ·{' '}
                          <span className="font-mono-tabular" dir="ltr">
                            {acc.fingerprint.deviceModel}
                          </span>
                          {acc.silentCheckStatus && (
                            <span className="font-mono-tabular text-sky-700" dir="ltr">
                              {' '}
                              · check:{acc.silentCheckStatus}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <select
                        aria-label={`بروكسي الحساب ${acc.displayName}`}
                        value={acc.proxyId ?? ''}
                        onChange={(e) => handleRebindProxy(acc.id, e.target.value)}
                        className="min-h-[40px] px-2.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-700"
                      >
                        <option value="">بدون بروكسي</option>
                        {proxies.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.protocol} · {p.host}:{p.port}
                          </option>
                        ))}
                      </select>

                      {acc.hasConnectedSession && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleOpenContacts(acc)}
                            className="min-h-[40px] px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs flex items-center gap-1.5 text-slate-800"
                          >
                            <Users className="w-3.5 h-3.5" />
                            <span>جهات الاتصال</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleOpenExportSession(acc.id)}
                            className="min-h-[40px] px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs flex items-center gap-1.5 text-slate-800"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>تصدير</span>
                          </button>
                        </>
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          const [first = '', ...rest] = acc.displayName.split(' ');
                          setEditingAcc(acc);
                          setProfFirst(first);
                          setProfLast(rest.join(' '));
                          setProfUsername(acc.username.replace(/^@/, ''));
                          setProfBio(acc.bio ?? '');
                          setProfDailyCap(acc.dailyAddsCap);
                          setProfErr('');
                        }}
                        className="min-h-[40px] px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs flex items-center gap-1.5 text-slate-800"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>الملف والحد اليومي</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => onDeleteAccount(acc.id)}
                        aria-label={`حذف حساب ${acc.displayName}`}
                        className="min-h-[40px] px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-rose-50 hover:text-rose-700 text-xs flex items-center gap-1.5"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>إزالة</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 2.2 Telegram Bot API Tokens */}
      {subModule === 'converter' && (
        <div className="space-y-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setBotError('');
              try {
                await onAddBotToken(botTokenInput);
                setBotTokenInput('');
              } catch (err) {
                setBotError(err instanceof Error ? err.message : 'فشل التحقق من التوكن.');
              }
            }}
            className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4"
          >
            <div className="flex items-center gap-2 text-base font-semibold text-slate-900">
              <Bot className="w-5 h-5 text-sky-600" />
              <span>ربط بوت رسمي عبر Telegram Bot API (@BotFather)</span>
            </div>
            <p className="text-xs text-slate-600">
              يتحقق الخادم فعلياً من التوكن عبر api.telegram.org/getMe لإتاحة استقبال الرسائل ونشر الاستطلاعات وفحص القنوات
            </p>
            <div className="flex flex-col sm:flex-row gap-3">
              <input
                type="password"
                aria-label="توكن البوت من BotFather"
                placeholder="123456789:ABCdefGhIjKlmNoPqRsTuVwXyZ..."
                value={botTokenInput}
                onChange={(e) => setBotTokenInput(e.target.value)}
                className="flex-1 min-h-[44px] px-3 rounded-lg border border-slate-300 text-sm font-mono-tabular"
              />
              <button
                type="submit"
                className="min-h-[44px] px-5 py-2 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold shrink-0"
              >
                تحقق وربط البوت
              </button>
            </div>
            {botError && <div className="text-xs text-rose-700 font-medium">{botError}</div>}
          </form>

          <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-200">
            {botTokens.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">لا توجد بوتات مربوطة حتى الآن.</div>
            ) : (
              botTokens.map((b) => (
                <div key={b.id} className="p-4 flex items-center justify-between gap-2 text-xs">
                  <div>
                    <div className="font-semibold text-sm text-slate-900">
                      {b.botName} <span className="font-mono-tabular text-sky-700">{b.botUsername}</span>
                    </div>
                    <div className="font-mono-tabular text-slate-500 mt-0.5">
                      Token: {b.maskedToken} · أُضيف {b.createdAt}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onDeleteBotToken(b.id)}
                    aria-label={`حذف البوت ${b.botUsername}`}
                    className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-slate-500 hover:text-rose-700 hover:bg-rose-50"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* 2.3 Real API Keys */}
      {subModule === 'api-gen' && (
        <div className="space-y-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setApiKeyError('');
              try {
                await onAddApiKey(apiIdInput, apiHashInput, apiTitleInput, apiProxyInput || null);
                setApiIdInput('');
                setApiHashInput('');
                setApiTitleInput('');
              } catch (err) {
                setApiKeyError(err instanceof Error ? err.message : 'تعذر حفظ مفاتيح API.');
              }
            }}
            className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4"
          >
            <h2 className="text-base font-semibold text-slate-900">إضافة مفاتيح my.telegram.org الفعلية</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <div>
                <label htmlFor="real-api-id" className="block text-xs font-medium text-slate-700 mb-1">
                  API ID (رقمي)
                </label>
                <input
                  id="real-api-id"
                  type="text"
                  placeholder="24891032"
                  value={apiIdInput}
                  onChange={(e) => setApiIdInput(e.target.value)}
                  className="w-full min-h-[44px] px-3 rounded-lg border border-slate-300 text-sm font-mono-tabular"
                />
              </div>
              <div>
                <label htmlFor="real-api-hash" className="block text-xs font-medium text-slate-700 mb-1">
                  API Hash
                </label>
                <input
                  id="real-api-hash"
                  type="password"
                  placeholder="32-char hex hash"
                  value={apiHashInput}
                  onChange={(e) => setApiHashInput(e.target.value)}
                  className="w-full min-h-[44px] px-3 rounded-lg border border-slate-300 text-sm font-mono-tabular"
                />
              </div>
              <div>
                <label htmlFor="real-api-title" className="block text-xs font-medium text-slate-700 mb-1">
                  اسم التطبيق
                </label>
                <input
                  id="real-api-title"
                  type="text"
                  placeholder="MyTelegramApp"
                  value={apiTitleInput}
                  onChange={(e) => setApiTitleInput(e.target.value)}
                  className="w-full min-h-[44px] px-3 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label htmlFor="real-api-proxy" className="block text-xs font-medium text-slate-700 mb-1">
                  ربط ببروكسي (تلقائي للحسابات)
                </label>
                <select
                  id="real-api-proxy"
                  value={apiProxyInput}
                  onChange={(e) => setApiProxyInput(e.target.value)}
                  className="w-full min-h-[44px] px-3 rounded-lg border border-slate-300 text-sm bg-white"
                >
                  <option value="">بدون ربط مخصص</option>
                  {proxies.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.protocol} · {p.host}:{p.port}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex items-end">
                <button
                  type="submit"
                  className="w-full min-h-[44px] px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center justify-center gap-2"
                >
                  <KeyRound className="w-4 h-4" />
                  <span>حفظ مفتاح API</span>
                </button>
              </div>
            </div>
            {apiKeyError && <div className="text-xs text-rose-700 font-medium">{apiKeyError}</div>}
          </form>

          <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-200">
            {apiKeys.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">لا توجد مفاتيح API مضافة بعد.</div>
            ) : (
              apiKeys.map((k) => {
                const boundPx = k.boundProxyId ? proxies.find((p) => p.id === k.boundProxyId) : null;
                return (
                  <div key={k.id} className="p-4 flex items-center justify-between gap-2 text-xs">
                    <div>
                      <div className="font-semibold text-sm text-slate-900">{k.appTitle}</div>
                      <div className="font-mono-tabular text-slate-600 mt-0.5">
                        API ID: {k.apiId} · Hash: {k.apiHash}
                        {boundPx ? ` · بروكسي: ${boundPx.host}:${boundPx.port}` : ''}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onDeleteApiKey(k.id)}
                      aria-label={`حذف مفتاح ${k.apiId}`}
                      className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-slate-500 hover:text-rose-700 hover:bg-rose-50"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* 2.4 Real SpamBot Check + Bulk Check + Appeal */}
      {subModule === 'spambot' && (
        <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-200">
          <div className="p-4 sm:px-5 flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <h2 className="text-base font-semibold text-slate-900">فحص @SpamBot الفعلي والالتماس الآلي (Spam Appeal)</h2>
              <p className="text-xs text-slate-600">
                يقرأ الخادم تواريخ فك التقييد الفعلية (UTC) ويحسب مؤقت الحجر التلقائي أو يرسل التماساً رسمياً عبر @SpamBot
              </p>
              {spamBotNotice && <div className="text-xs text-emerald-700 font-medium pt-1">{spamBotNotice}</div>}
              {spamBotError && <div className="text-xs text-rose-700 font-medium pt-1">{spamBotError}</div>}
            </div>
            {accounts.some((a) => a.hasConnectedSession) && (
              <button
                type="button"
                disabled={bulkCheckBusy}
                onClick={async () => {
                  setBulkCheckBusy(true);
                  setSpamBotError('');
                  setSpamBotNotice('');
                  try {
                    const res = await fetch('/api/accounts/bulk-health-check', { method: 'POST' });
                    const data = await res.json();
                    if (!res.ok) throw new Error(data.error || 'تعذر الفحص الجماعي.');
                    await onRefreshState();
                    setSpamBotNotice(`تم فحص ${data.checkedCount} جلسة عبر @SpamBot بنجاح.`);
                  } catch (err) {
                    setSpamBotError(err instanceof Error ? err.message : 'فشل الفحص الجماعي.');
                  } finally {
                    setBulkCheckBusy(false);
                  }
                }}
                className="min-h-[40px] px-4 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5 shrink-0"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>{bulkCheckBusy ? 'جاري الفحص الجماعي...' : 'فحص جماعي لجميع الجلسات'}</span>
              </button>
            )}
          </div>

          {accounts.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">لا توجد حسابات متصلة لفحصها.</div>
          ) : (
            accounts.map((acc) => {
              const meta = ACCOUNT_STATE_META[acc.state];
              const isRestricted = acc.state === 'Quarantined' || acc.state === 'PeerFlood' || acc.state === 'FloodWait';
              const quarantineEta = formatRemainingQuarantine(acc.quarantineUntilIso);
              return (
                <div key={acc.id} className="p-4 sm:px-5 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-sm">
                        <span className="font-semibold text-slate-900">{acc.displayName}</span>
                        <span className="font-mono-tabular text-xs text-slate-500">{acc.phone}</span>
                        <span className={`text-xs font-semibold ${meta.textColor}`}>· {meta.labelAr}</span>
                        {quarantineEta && (
                          <span className="font-mono-tabular text-xs text-amber-700 font-semibold">· {quarantineEta}</span>
                        )}
                      </div>
                      <p className="text-xs text-slate-600">{acc.spamBotSummary}</p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={spamBotBusyId === acc.id}
                        onClick={async () => {
                          setSpamBotBusyId(acc.id);
                          setSpamBotError('');
                          try {
                            await onCheckSpamBot(acc.id);
                          } catch (err) {
                            setSpamBotError(err instanceof Error ? err.message : 'تعذر فحص @SpamBot.');
                          } finally {
                            setSpamBotBusyId(null);
                          }
                        }}
                        className="min-h-[40px] px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-800 flex items-center gap-1.5"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>{spamBotBusyId === acc.id ? 'جاري الفحص...' : 'فحص @SpamBot'}</span>
                      </button>

                      {acc.hasConnectedSession && (
                        <button
                          type="button"
                          onClick={() => setAppealAccId(appealAccId === acc.id ? null : acc.id)}
                          className="min-h-[40px] px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-800 flex items-center gap-1.5"
                        >
                          <MessageCircleWarning className="w-3.5 h-3.5 text-amber-600" />
                          <span>إرسال التماس</span>
                        </button>
                      )}

                      {isRestricted && (
                        <button
                          type="button"
                          onClick={() => onReleaseQuarantine(acc.id)}
                          className="min-h-[40px] px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-medium flex items-center gap-1.5"
                        >
                          <ShieldCheck className="w-3.5 h-3.5" />
                          <span>فك الحجر</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {appealAccId === acc.id && (
                    <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-2.5">
                      <label htmlFor={`appeal-${acc.id}`} className="block text-xs font-semibold text-slate-800">
                        نص التماس فك التقييد المرسل لـ @SpamBot
                      </label>
                      <textarea
                        id={`appeal-${acc.id}`}
                        rows={2}
                        value={appealText}
                        onChange={(e) => setAppealText(e.target.value)}
                        className="w-full p-2.5 rounded-lg border border-slate-300 text-xs"
                      />
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setAppealAccId(null)}
                          className="min-h-[36px] px-3 rounded-lg border border-slate-200 text-xs text-slate-600"
                        >
                          إلغاء
                        </button>
                        <button
                          type="button"
                          disabled={appealBusy}
                          onClick={async () => {
                            setAppealBusy(true);
                            setSpamBotError('');
                            setSpamBotNotice('');
                            try {
                              const res = await fetch(`/api/accounts/${acc.id}/spambot-appeal`, {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({ appealText }),
                              });
                              const data = await res.json();
                              if (!res.ok) throw new Error(data.error || 'فشل إرسال الالتماس.');
                              await onRefreshState();
                              setAppealAccId(null);
                              setSpamBotNotice(`تم إرسال الالتماس إلى @SpamBot: ${data.reply ?? ''}`);
                            } catch (err) {
                              setSpamBotError(err instanceof Error ? err.message : 'تعذر الإرسال.');
                            } finally {
                              setAppealBusy(false);
                            }
                          }}
                          className="min-h-[36px] px-4 rounded-lg bg-amber-700 hover:bg-amber-800 disabled:opacity-50 text-white text-xs font-semibold"
                        >
                          {appealBusy ? 'جاري الإرسال...' : 'تأكيد إرسال الالتماس'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* 2.5 Device Fingerprints Database */}
      {subModule === 'fingerprints' && (
        <FingerprintsDbPanel fingerprints={fingerprints} onRefreshState={onRefreshState} />
      )}

      {/* 2.6 SMS Auto-Registration */}
      {subModule === 'sms-reg' && (
        <SmsRegistrationPanel
          apiKeys={apiKeys}
          fingerprints={fingerprints}
          proxies={proxies}
          onRefreshState={onRefreshState}
        />
      )}

      {/* Real MTProto Login Modal */}
      {loginModalOpen && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-900/50 backdrop-blur-xs">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="login-modal-title"
            className="w-full sm:max-w-lg bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200 shadow-xl p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 id="login-modal-title" className="text-base font-bold text-slate-900">
                اتصال MTProto حقيقي بحساب تيليغرام (خطوة {loginStep} من 3)
              </h2>
              <button
                type="button"
                onClick={() => setLoginModalOpen(false)}
                aria-label="إغلاق"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {formError && (
              <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 shrink-0" />
                <span>{formError}</span>
              </div>
            )}

            {loginStep === 1 && (
              <div className="space-y-3">
                <div>
                  <label htmlFor="login-phone" className="block text-xs font-medium text-slate-700 mb-1">
                    رقم الهاتف الدولي
                  </label>
                  <input
                    id="login-phone"
                    type="tel"
                    placeholder="+966501234567"
                    value={phoneInput}
                    onChange={(e) => setPhoneInput(e.target.value)}
                    className="w-full min-h-[44px] px-3 rounded-lg border border-slate-300 text-sm font-mono-tabular"
                  />
                </div>
                <div>
                  <label htmlFor="login-name" className="block text-xs font-medium text-slate-700 mb-1">
                    تسمية محلية (اختياري)
                  </label>
                  <input
                    id="login-name"
                    type="text"
                    placeholder="حساب العمل الرئيسي"
                    value={displayNameInput}
                    onChange={(e) => setDisplayNameInput(e.target.value)}
                    className="w-full min-h-[44px] px-3 rounded-lg border border-slate-300 text-sm"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="login-api" className="block text-xs font-medium text-slate-700 mb-1">
                      مفتاح API الفعلي
                    </label>
                    <select
                      id="login-api"
                      value={selectedApiKeyId || apiKeys[0]?.id || ''}
                      onChange={(e) => handleSelectLoginApiKey(e.target.value)}
                      className="w-full min-h-[44px] px-3 rounded-lg border border-slate-300 text-xs bg-white"
                    >
                      {apiKeys.length === 0 && <option value="">لا يوجد مفتاح API</option>}
                      {apiKeys.map((k) => (
                        <option key={k.id} value={k.id}>
                          {k.appTitle} ({k.apiId})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="login-proxy" className="block text-xs font-medium text-slate-700 mb-1">
                      البروكسي (اختياري)
                    </label>
                    <select
                      id="login-proxy"
                      value={selectedProxyId}
                      onChange={(e) => setSelectedProxyId(e.target.value)}
                      className="w-full min-h-[44px] px-3 rounded-lg border border-slate-300 text-xs bg-white"
                    >
                      <option value="">اتصال مباشر (بدون بروكسي)</option>
                      {proxies.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.protocol} · {p.host}:{p.port}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label htmlFor="login-fp" className="block text-xs font-medium text-slate-700 mb-1">
                    قالب بصمة الجهاز (DB-15)
                  </label>
                  <select
                    id="login-fp"
                    value={loginFingerprintId}
                    onChange={(e) => setLoginFingerprintId(e.target.value)}
                    className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 text-xs bg-white"
                  >
                    <option value="">توليد بصمة تلقائية عشوائية</option>
                    {fingerprints.map((fp) => (
                      <option key={fp.id} value={String(fp.id)}>
                        {fp.name} ({fp.platform} · {fp.deviceModel})
                      </option>
                    ))}
                  </select>
                </div>

                {!loginFingerprintId && (
                  <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between gap-2">
                    <div className="text-xs text-slate-700">
                      <div className="font-semibold">البصمة المرسلة لتيليغرام:</div>
                      <div className="font-mono-tabular text-[11px] text-slate-500 mt-0.5" dir="ltr">
                        {previewFingerprint.deviceModel} · {previewFingerprint.systemVersion}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setFingerprintSeed((s) => s + 1)}
                      className="min-h-[36px] px-3 py-1 rounded-md border border-slate-200 bg-white text-xs font-medium text-slate-700"
                    >
                      تغيير
                    </button>
                  </div>
                )}
              </div>
            )}

            {loginStep === 2 && (
              <div className="space-y-3">
                <p className="text-xs text-slate-600">
                  أرسل تيليغرام رمز التحقق الفعلي إلى الرقم{' '}
                  <span className="font-mono-tabular font-semibold">{phoneInput}</span>. أدخل الرمز أدناه:
                </p>
                <input
                  type="text"
                  aria-label="رمز التحقق OTP"
                  placeholder="12345"
                  value={otpInput}
                  onChange={(e) => setOtpInput(e.target.value)}
                  className="w-full min-h-[44px] px-3 rounded-lg border border-slate-300 text-sm font-mono-tabular"
                />
              </div>
            )}

            {loginStep === 3 && (
              <div className="space-y-3">
                <p className="text-xs text-slate-600">الحساب محمي بالتحقق بخطوتين (2FA). أدخل كلمة المرور:</p>
                <input
                  type="password"
                  aria-label="كلمة مرور 2FA"
                  placeholder="••••••••"
                  value={twoFaInput}
                  onChange={(e) => setTwoFaInput(e.target.value)}
                  className="w-full min-h-[44px] px-3 rounded-lg border border-slate-300 text-sm"
                />
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setLoginModalOpen(false)}
                className="min-h-[44px] px-4 py-2 rounded-lg border border-slate-200 text-xs font-medium text-slate-700"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={loginLoading}
                onClick={handleLoginSubmit}
                className="min-h-[44px] px-5 py-2 rounded-lg bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white text-xs font-semibold"
              >
                {loginLoading ? 'جاري الاتصال بتيليغرام...' : loginStep === 1 ? 'إرسال رمز التحقق' : 'تأكيد الدخول'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Telegram Profile Modal */}
      {editingAcc && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-900/50 backdrop-blur-xs">
          <form
            onSubmit={handleSaveProfile}
            role="dialog"
            aria-modal="true"
            className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200 shadow-xl p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900">تحديث الملف والمعرّف على تيليغرام</h2>
              <button
                type="button"
                onClick={() => setEditingAcc(null)}
                aria-label="إغلاق"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="prof-first" className="block text-xs font-medium text-slate-700 mb-1">
                  الاسم الأول
                </label>
                <input
                  id="prof-first"
                  type="text"
                  value={profFirst}
                  onChange={(e) => setProfFirst(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label htmlFor="prof-last" className="block text-xs font-medium text-slate-700 mb-1">
                  الاسم الأخير
                </label>
                <input
                  id="prof-last"
                  type="text"
                  value={profLast}
                  onChange={(e) => setProfLast(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 text-sm"
                />
              </div>
            </div>
            <div>
              <label htmlFor="prof-username" className="block text-xs font-medium text-slate-700 mb-1">
                اسم المستخدم العام (Username بدون @)
              </label>
              <input
                id="prof-username"
                type="text"
                value={profUsername}
                onChange={(e) => setProfUsername(e.target.value)}
                placeholder="username"
                className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 text-sm font-mono-tabular"
              />
            </div>
            <div>
              <label htmlFor="prof-bio" className="block text-xs font-medium text-slate-700 mb-1">
                النبذة التعريفية (Bio)
              </label>
              <textarea
                id="prof-bio"
                rows={3}
                value={profBio}
                onChange={(e) => setProfBio(e.target.value)}
                placeholder="اكتب النبذة الجديدة للحساب..."
                className="w-full p-3 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label htmlFor="prof-cap" className="block text-xs font-medium text-slate-700 mb-1">
                الحد اليومي للإضافة (5–100 عضو/يوم)
              </label>
              <input
                id="prof-cap"
                type="number"
                min={5}
                max={100}
                value={profDailyCap}
                onChange={(e) => setProfDailyCap(Number(e.target.value))}
                className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 text-sm font-mono-tabular"
              />
            </div>
            {profErr && <div className="text-xs text-rose-700">{profErr}</div>}
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingAcc(null)}
                className="min-h-[42px] px-4 py-2 rounded-lg border border-slate-200 text-xs font-medium text-slate-700"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={profBusy}
                className="min-h-[42px] px-5 py-2 rounded-lg bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white text-xs font-semibold"
              >
                {profBusy ? 'جاري التحديث...' : 'حفظ التعديلات'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Export Session Modal */}
      {exportBundle && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-900/50 backdrop-blur-xs">
          <div
            role="dialog"
            aria-modal="true"
            className="w-full sm:max-w-lg bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200 shadow-xl p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900">
                تصدير جلسة {exportBundle.displayName} ({exportBundle.phone})
              </h2>
              <button
                type="button"
                onClick={() => setExportBundle(null)}
                aria-label="إغلاق"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-xs text-amber-800">
              تحذير أمني: يتيح هذا النص الدخول المباشر إلى حساب تيليغرام. احتفظ به في مكان آمن.
            </p>
            <div>
              <label htmlFor="export-session-box" className="block text-xs font-medium text-slate-700 mb-1">
                StringSession (GramJS)
              </label>
              <textarea
                id="export-session-box"
                readOnly
                rows={4}
                value={exportBundle.stringSession}
                className="w-full p-3 rounded-lg border border-slate-300 bg-slate-50 text-xs font-mono-tabular"
              />
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={async () => {
                  await navigator.clipboard.writeText(exportBundle.stringSession);
                  setExportCopied(true);
                }}
                className="min-h-[42px] px-4 py-2 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-semibold flex items-center gap-1.5"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>{exportCopied ? 'تم النسخ' : 'نسخ StringSession'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const blob = new Blob([JSON.stringify(exportBundle.jsonBundle, null, 2)], { type: 'application/json' });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = `session-${exportBundle.phone.replace(/\+/g, '')}.json`;
                  document.body.appendChild(a);
                  a.click();
                  document.body.removeChild(a);
                  URL.revokeObjectURL(url);
                }}
                className="min-h-[42px] px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                <span>تنزيل حزمة JSON</span>
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Account Contacts Modal (DB-18) */}
      {contactsAcc && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-900/50 backdrop-blur-xs">
          <div
            role="dialog"
            aria-modal="true"
            className="w-full sm:max-w-xl bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200 shadow-xl p-5 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  جهات اتصال الحساب: {contactsAcc.displayName}
                </h2>
                <div className="text-xs text-slate-500 font-mono-tabular" dir="ltr">
                  {contactsAcc.phone}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setContactsAcc(null)}
                aria-label="إغلاق"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs text-slate-600">
                المحفوظة محلياً: <strong className="font-mono-tabular">{contactsList.length}</strong>
              </span>
              <button
                type="button"
                disabled={contactsBusy}
                onClick={handleSyncContacts}
                className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>{contactsBusy ? 'جاري المزامنة...' : 'مزامنة من تيليغرام'}</span>
              </button>
            </div>

            <form onSubmit={handleImportContacts} className="space-y-2 border-t border-slate-100 pt-3">
              <label htmlFor="contacts-import-box" className="block text-xs font-medium text-slate-700">
                استيراد أرقام إلى دفتر الحساب (سطر لكل رقم: الهاتف,الاسم الأول,الاسم الأخير)
              </label>
              <textarea
                id="contacts-import-box"
                rows={3}
                dir="ltr"
                value={contactsImportText}
                onChange={(e) => setContactsImportText(e.target.value)}
                placeholder={'+966501234567,Ahmed,Otaibi\n+971509876543,Sara'}
                className="w-full p-2.5 rounded-lg border border-slate-300 text-xs font-mono-tabular text-left"
              />
              <button
                type="submit"
                disabled={contactsBusy}
                className="min-h-[38px] px-4 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white text-xs font-semibold"
              >
                استيراد وحفظ في تيليغرام
              </button>
            </form>

            {contactsNotice && <div className="text-xs text-emerald-700 font-medium">{contactsNotice}</div>}
            {contactsError && <div className="text-xs text-rose-700 font-medium">{contactsError}</div>}

            <div className="border border-slate-200 rounded-xl divide-y divide-slate-200 max-h-60 overflow-y-auto">
              {contactsList.length === 0 ? (
                <div className="p-4 text-center text-xs text-slate-500">
                  لا توجد جهات اتصال محفوظة لهذا الحساب بعد.
                </div>
              ) : (
                contactsList.map((c) => (
                  <div key={c.id} className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
                    <div>
                      <div className="font-semibold text-slate-900">
                        {[c.firstName, c.lastName].filter(Boolean).join(' ') || 'بدون اسم'}
                        {c.isMutual && <span className="text-emerald-700 font-normal"> · متبادل</span>}
                      </div>
                      <div className="font-mono-tabular text-slate-500" dir="ltr">
                        {c.phone}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDeleteContact(c.id)}
                      aria-label={`حذف ${c.phone}`}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-700 hover:bg-rose-50"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
