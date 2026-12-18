import React, { useState } from 'react';
import { Cpu, Plus, Sparkles, Trash2 } from 'lucide-react';
import { getFingerprintPlatformDefaults, type FingerprintPlatform } from '../../engine/accountVaultLogic';
import { apiFetch } from '../../lib/apiClient';
import type { DeviceFingerprintRecord } from '../../types/omni';

interface FingerprintsDbPanelProps {
  fingerprints: DeviceFingerprintRecord[];
  onRefreshState: () => Promise<void>;
}

const PLATFORMS: FingerprintPlatform[] = ['Android', 'iOS', 'Desktop', 'macOS', 'Web'];

export const FingerprintsDbPanel: React.FC<FingerprintsDbPanelProps> = ({ fingerprints, onRefreshState }) => {
  const initialDefaults = getFingerprintPlatformDefaults('Android');

  const [name, setName] = useState('');
  const [platform, setPlatform] = useState<FingerprintPlatform>('Android');
  const [apiId, setApiId] = useState('');
  const [apiHash, setApiHash] = useState('');
  const [deviceModel, setDeviceModel] = useState(initialDefaults.deviceModel);
  const [systemVersion, setSystemVersion] = useState(initialDefaults.systemVersion);
  const [appVersion, setAppVersion] = useState(initialDefaults.appVersion);
  const [systemLangCode, setSystemLangCode] = useState(initialDefaults.systemLangCode);
  const [langPack, setLangPack] = useState(initialDefaults.langPack);
  const [langCode, setLangCode] = useState(initialDefaults.langCode);
  const [timezone, setTimezone] = useState(initialDefaults.timezone);
  const [paramsJson, setParamsJson] = useState('{}');

  const [busy, setBusy] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const applyPlatformDefaults = (nextPlatform: FingerprintPlatform) => {
    setPlatform(nextPlatform);
    const d = getFingerprintPlatformDefaults(nextPlatform);
    setDeviceModel(d.deviceModel);
    setSystemVersion(d.systemVersion);
    setAppVersion(d.appVersion);
    setSystemLangCode(d.systemLangCode);
    setLangPack(d.langPack);
    setLangCode(d.langCode);
    setTimezone(d.timezone);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setNotice('');
    setError('');
    try {
      const res = await apiFetch('/api/fingerprints', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          platform,
          apiId: apiId.trim() || null,
          apiHash: apiHash.trim() || null,
          deviceModel,
          systemVersion,
          appVersion,
          systemLangCode,
          langPack,
          langCode,
          timezone,
          paramsJson,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'تعذر حفظ بصمة الجهاز.');
      await onRefreshState();
      setName('');
      setApiId('');
      setApiHash('');
      setNotice(`تم حفظ البصمة «${data.fingerprint?.name ?? ''}» في قاعدة البيانات.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'فشل حفظ البصمة.');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (id: number) => {
    setDeletingId(id);
    setNotice('');
    setError('');
    try {
      const res = await apiFetch(`/api/fingerprints/${id}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'تعذر حذف البصمة.');
      await onRefreshState();
      setNotice('تمت إزالة البصمة من القاعدة.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حذف البصمة.');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-4">
      <form onSubmit={handleSubmit} className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-base font-semibold text-slate-900">
            <Cpu className="w-5 h-5 text-sky-600" />
            <span>قاعدة بصمات الأجهزة المخصصة (Device Fingerprints DB)</span>
          </div>
          <button
            type="button"
            onClick={() => applyPlatformDefaults(platform)}
            className="min-h-[36px] px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 flex items-center gap-1.5"
          >
            <Sparkles className="w-3.5 h-3.5 text-sky-600" />
            <span>تعبئة قيم المنصة الافتراضية</span>
          </button>
        </div>

        <p className="text-xs text-slate-600">
          أنشئ قوالب أجهزة كاملة (موديل الهاتف، إصدار النظام والتطبيق، حزمة اللغة، والمنطقة الزمنية) لاستخدامها عند تسجيل الدخول أو التسجيل عبر SMS.
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label htmlFor="fp-name" className="block text-xs font-medium text-slate-700 mb-1">
              اسم البصمة
            </label>
            <input
              id="fp-name"
              type="text"
              required
              placeholder="مثال: Android S24 عربي"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 text-sm"
            />
          </div>

          <div>
            <label htmlFor="fp-platform" className="block text-xs font-medium text-slate-700 mb-1">
              المنصة (Platform)
            </label>
            <select
              id="fp-platform"
              value={platform}
              onChange={(e) => applyPlatformDefaults(e.target.value as FingerprintPlatform)}
              className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 text-sm bg-white"
            >
              {PLATFORMS.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="fp-model" className="block text-xs font-medium text-slate-700 mb-1">
              موديل الجهاز (Device Model)
            </label>
            <input
              id="fp-model"
              type="text"
              dir="ltr"
              value={deviceModel}
              onChange={(e) => setDeviceModel(e.target.value)}
              className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 text-sm font-mono-tabular text-left"
            />
          </div>

          <div>
            <label htmlFor="fp-sysver" className="block text-xs font-medium text-slate-700 mb-1">
              إصدار النظام (System Version)
            </label>
            <input
              id="fp-sysver"
              type="text"
              dir="ltr"
              value={systemVersion}
              onChange={(e) => setSystemVersion(e.target.value)}
              className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 text-sm font-mono-tabular text-left"
            />
          </div>

          <div>
            <label htmlFor="fp-appver" className="block text-xs font-medium text-slate-700 mb-1">
              إصدار التطبيق (App Version)
            </label>
            <input
              id="fp-appver"
              type="text"
              dir="ltr"
              value={appVersion}
              onChange={(e) => setAppVersion(e.target.value)}
              className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 text-sm font-mono-tabular text-left"
            />
          </div>

          <div>
            <label htmlFor="fp-langpack" className="block text-xs font-medium text-slate-700 mb-1">
              حزمة اللغة (lang_pack)
            </label>
            <input
              id="fp-langpack"
              type="text"
              dir="ltr"
              value={langPack}
              onChange={(e) => setLangPack(e.target.value)}
              className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 text-sm font-mono-tabular text-left"
            />
          </div>

          <div>
            <label htmlFor="fp-langs" className="block text-xs font-medium text-slate-700 mb-1">
              كود اللغة / لغة النظام
            </label>
            <div className="grid grid-cols-2 gap-2">
              <input
                id="fp-langs"
                type="text"
                dir="ltr"
                aria-label="lang_code"
                placeholder="ar"
                value={langCode}
                onChange={(e) => setLangCode(e.target.value)}
                className="w-full min-h-[42px] px-2.5 rounded-lg border border-slate-300 text-sm font-mono-tabular text-left"
              />
              <input
                type="text"
                dir="ltr"
                aria-label="system_lang_code"
                placeholder="ar"
                value={systemLangCode}
                onChange={(e) => setSystemLangCode(e.target.value)}
                className="w-full min-h-[42px] px-2.5 rounded-lg border border-slate-300 text-sm font-mono-tabular text-left"
              />
            </div>
          </div>

          <div>
            <label htmlFor="fp-tz" className="block text-xs font-medium text-slate-700 mb-1">
              المنطقة الزمنية (Timezone)
            </label>
            <input
              id="fp-tz"
              type="text"
              dir="ltr"
              value={timezone}
              onChange={(e) => setTimezone(e.target.value)}
              className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 text-sm font-mono-tabular text-left"
            />
          </div>

          <div>
            <label htmlFor="fp-apiid" className="block text-xs font-medium text-slate-700 mb-1">
              API ID مخصص (اختياري)
            </label>
            <input
              id="fp-apiid"
              type="text"
              dir="ltr"
              placeholder="2040"
              value={apiId}
              onChange={(e) => setApiId(e.target.value)}
              className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 text-sm font-mono-tabular text-left"
            />
          </div>

          <div>
            <label htmlFor="fp-apihash" className="block text-xs font-medium text-slate-700 mb-1">
              API Hash مخصص (اختياري ومشفر)
            </label>
            <input
              id="fp-apihash"
              type="password"
              dir="ltr"
              placeholder="32-char hex (optional)"
              value={apiHash}
              onChange={(e) => setApiHash(e.target.value)}
              className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 text-sm font-mono-tabular text-left"
            />
          </div>

          <div className="sm:col-span-2">
            <label htmlFor="fp-json" className="block text-xs font-medium text-slate-700 mb-1">
              معاملات إضافية JSON (اختياري)
            </label>
            <input
              id="fp-json"
              type="text"
              dir="ltr"
              value={paramsJson}
              onChange={(e) => setParamsJson(e.target.value)}
              className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 text-xs font-mono-tabular text-left"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="text-xs">
            {notice && <span className="text-emerald-700 font-medium">{notice}</span>}
            {error && <span className="text-rose-700 font-medium">{error}</span>}
          </div>
          <button
            type="submit"
            disabled={busy}
            className="min-h-[42px] px-5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4" />
            <span>{busy ? 'جاري الحفظ...' : 'حفظ البصمة في القاعدة'}</span>
          </button>
        </div>
      </form>

      <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-200">
        {fingerprints.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500">
            لا توجد بصمات محفوظة بعد. أضف بصمة جهاز مخصصة أعلاه لربطها مباشرة بجلسات MTProto.
          </div>
        ) : (
          fingerprints.map((fp) => (
            <div key={fp.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="font-semibold text-slate-900">{fp.name}</span>
                  <span className="text-xs font-medium text-sky-700">· {fp.platform}</span>
                  <span className="text-xs text-slate-500 font-mono-tabular" dir="ltr">
                    {fp.deviceModel}
                  </span>
                </div>
                <div className="text-xs text-slate-600 font-mono-tabular" dir="ltr">
                  {fp.systemVersion} · App {fp.appVersion} · pack:{fp.langPack} ({fp.langCode}/{fp.systemLangCode}) · {fp.timezone}
                  {fp.apiId ? ` · API:${fp.apiId}` : ''}
                  {fp.hasApiHash ? ` (${fp.apiHashMasked})` : ''}
                </div>
              </div>
              <button
                type="button"
                disabled={deletingId === fp.id}
                onClick={() => handleDelete(fp.id)}
                aria-label={`حذف البصمة ${fp.name}`}
                className="min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-rose-50 hover:text-rose-700 text-xs flex items-center gap-1.5 shrink-0"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>حذف</span>
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
