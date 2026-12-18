import React, { useMemo, useState } from 'react';
import { LogIn, LogOut } from 'lucide-react';
import { parseBatchChatTargets } from '../../engine/warmingAndScraperLogic';
import type { BatchJoinTargetResult, TelegramAccount } from '../../types/omni';

interface BatchJoinerPanelProps {
  accounts: TelegramAccount[];
  initialTargetsText?: string;
  onRefreshState: () => Promise<void>;
  onGoToVault: () => void;
}

export const BatchJoinerPanel: React.FC<BatchJoinerPanelProps> = ({
  accounts,
  initialTargetsText = '',
  onRefreshState,
  onGoToVault,
}) => {
  const connectedAccounts = useMemo(() => accounts.filter((a) => a.hasConnectedSession), [accounts]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [rawTargets, setRawTargets] = useState(initialTargetsText);
  const [action, setAction] = useState<'join' | 'leave'>('join');
  const [delayMs, setDelayMs] = useState(900);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [summaryMsg, setSummaryMsg] = useState('');
  const [results, setResults] = useState<BatchJoinTargetResult[]>([]);

  React.useEffect(() => {
    if (initialTargetsText.trim()) {
      setRawTargets((prev) => {
        const existing = new Set(parseBatchChatTargets(prev));
        const incoming = parseBatchChatTargets(initialTargetsText);
        const merged = Array.from(new Set([...existing, ...incoming]));
        return merged.join('\n');
      });
    }
  }, [initialTargetsText]);

  const parsedTargets = useMemo(() => parseBatchChatTargets(rawTargets), [rawTargets]);

  const toggleAccount = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleRunBatch = async () => {
    const activeIds =
      selectedIds.length > 0 ? selectedIds : connectedAccounts[0] ? [connectedAccounts[0].id] : [];
    if (activeIds.length === 0) {
      setErrorMsg('يرجى تحديد حساب متصل واحد على الأقل.');
      return;
    }
    if (parsedTargets.length === 0) {
      setErrorMsg('أدخل معرف قناة أو رابط دعوة واحد على الأقل.');
      return;
    }
    setBusy(true);
    setErrorMsg('');
    setSummaryMsg('');
    setResults([]);
    try {
      const res = await fetch('/api/scraper/batch-join', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accountIds: activeIds,
          rawTargets,
          action,
          delayMs,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'فشل تنفيذ العملية الجماعية.');
      setResults(Array.isArray(data.results) ? data.results : []);
      setSummaryMsg(
        `اكتملت العملية: ${data.successCount ?? 0} نجاح · ${data.failCount ?? 0} تعذر عبر ${data.targetsCount ?? parsedTargets.length} هدف.`
      );
      await onRefreshState();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'فشل الاتصال بالخادم.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-5 max-w-4xl">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            الانضمام والمغادرة الجماعية للقنوات والمجموعات
          </h2>
          <p className="text-xs text-slate-600 mt-0.5">
            توزيع الانضمام أو المغادرة عبر عدة حسابات متصلة على قائمة قنوات أو روابط دعوة خاصة، مع تسجيل عداد الانضمامات لكل حساب.
          </p>
        </div>
        <span className="text-xs text-slate-500">
          الأهداف الصالحة:{' '}
          <strong className="font-mono-tabular text-slate-700">{parsedTargets.length}</strong>
        </span>
      </div>

      {connectedAccounts.length === 0 ? (
        <div className="p-4 rounded-xl bg-amber-50 text-xs text-amber-900 flex flex-wrap items-center justify-between gap-2">
          <span>يتطلب الانضمام الجماعي حساباً متصلاً بجلسة MTProto فعلية.</span>
          <button
            type="button"
            onClick={onGoToVault}
            className="min-h-[38px] px-3 py-1.5 rounded-lg bg-amber-900 text-white font-semibold"
          >
            ربط حساب في الخزينة
          </button>
        </div>
      ) : (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-700">
              الحسابات المنفذة ({selectedIds.length} محددة من {connectedAccounts.length} متصلة)
            </span>
            <button
              type="button"
              onClick={() =>
                setSelectedIds((prev) =>
                  prev.length === connectedAccounts.length ? [] : connectedAccounts.map((a) => a.id)
                )
              }
              className="text-xs font-medium text-sky-700 hover:text-sky-800"
            >
              {selectedIds.length === connectedAccounts.length ? 'إلغاء الكل' : 'تحديد الكل'}
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-40 overflow-y-auto border border-slate-200 rounded-lg p-2.5">
            {connectedAccounts.map((acc) => {
              const checked = selectedIds.includes(acc.id);
              return (
                <label
                  key={acc.id}
                  className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-md text-xs cursor-pointer ${
                    checked ? 'bg-sky-50 text-slate-900' : 'hover:bg-slate-50 text-slate-700'
                  }`}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleAccount(acc.id)}
                      className="w-4 h-4 accent-sky-600 shrink-0"
                    />
                    <span className="truncate font-medium">{acc.displayName}</span>
                  </span>
                  <span dir="ltr" className="font-mono-tabular text-[11px] text-slate-500 shrink-0">
                    {acc.totalJoinsCount ?? 0} joins
                  </span>
                </label>
              );
            })}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label htmlFor="batch-join-action" className="block text-xs font-medium text-slate-700 mb-1.5">
            نوع العملية
          </label>
          <select
            id="batch-join-action"
            value={action}
            onChange={(e) => setAction(e.target.value === 'leave' ? 'leave' : 'join')}
            className="w-full min-h-[44px] px-3 rounded-lg border border-slate-300 text-sm bg-white"
          >
            <option value="join">انضمام للقنوات / روابط الدعوة (Join)</option>
            <option value="leave">مغادرة القنوات المحددة (Leave)</option>
          </select>
        </div>
        <div>
          <label htmlFor="batch-join-delay" className="block text-xs font-medium text-slate-700 mb-1.5">
            الفاصل بين كل طلب (مللي ثانية)
          </label>
          <input
            id="batch-join-delay"
            type="number"
            dir="ltr"
            min={400}
            max={10000}
            value={delayMs}
            onChange={(e) => setDelayMs(Number(e.target.value))}
            placeholder="900"
            className="w-full min-h-[44px] px-3 rounded-lg border border-slate-300 text-sm font-mono-tabular text-left"
          />
        </div>
      </div>

      <div>
        <label htmlFor="batch-join-targets" className="block text-xs font-medium text-slate-700 mb-1.5">
          قائمة القنوات أو المجموعات أو روابط الدعوة الخاصة (رابط في كل سطر — حتى 25 هدفاً)
        </label>
        <textarea
          id="batch-join-targets"
          rows={4}
          dir="ltr"
          value={rawTargets}
          onChange={(e) => setRawTargets(e.target.value)}
          placeholder={'@channel_one\nhttps://t.me/channel_two\nhttps://t.me/+InviteHashCode'}
          className="w-full p-3 rounded-lg border border-slate-300 text-sm font-mono-tabular text-left"
        />
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          disabled={busy || connectedAccounts.length === 0 || parsedTargets.length === 0}
          onClick={handleRunBatch}
          className="min-h-[44px] px-5 py-2.5 rounded-lg bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-2 whitespace-nowrap"
        >
          {action === 'join' ? <LogIn className="w-4 h-4" /> : <LogOut className="w-4 h-4" />}
          <span>
            {busy
              ? 'جاري التنفيذ المتسلسل...'
              : action === 'join'
              ? `بدء الانضمام الجماعي (${parsedTargets.length})`
              : `بدء المغادرة الجماعية (${parsedTargets.length})`}
          </span>
        </button>
        {summaryMsg && <span className="text-xs text-emerald-700 font-medium">{summaryMsg}</span>}
        {errorMsg && <span className="text-xs text-rose-700 font-medium">{errorMsg}</span>}
      </div>

      {results.length > 0 && (
        <div className="divide-y divide-slate-200 border-t border-slate-200 pt-2 max-h-60 overflow-y-auto">
          {results.map((r, idx) => (
            <div key={`${r.target}-${r.accountId}-${idx}`} className="py-2.5 flex items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <span dir="ltr" className="font-mono-tabular text-slate-900 font-medium truncate">
                  {r.target}
                </span>
                <span aria-hidden="true">·</span>
                <span dir="ltr" className="font-mono-tabular text-slate-500 shrink-0">
                  {r.accountPhone}
                </span>
              </div>
              <span className={r.ok ? 'text-emerald-700 font-medium shrink-0' : 'text-rose-700 font-medium shrink-0'}>
                {r.ok ? 'تم بنجاح' : r.error || 'تعذر التنفيذ'}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
