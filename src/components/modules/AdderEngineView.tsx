import React, { useMemo, useState } from 'react';
import { ArrowLeftRight, Copy, Info, Pause, Play, Rocket, Send, ShieldCheck, Trash2 } from 'lucide-react';
import { selectNextWorkerAccount } from '../../engine/omniLogic';
import type { AudienceLead, BotTokenSummary, LiveTask, RotationAlgorithm, TelegramAccount } from '../../types/omni';

interface AdderEngineViewProps {
  subModule: string;
  onChangeSubModule: (subId: string) => void;
  accounts: TelegramAccount[];
  botTokens: BotTokenSummary[];
  leads: AudienceLead[];
  tasks: LiveTask[];
  stagedLeadIds?: string[] | null;
  onClearStagedLeads?: () => void;
  onToggleTask: (taskId: string) => void;
  onDeleteTask: (taskId: string) => void;
  onRefreshState: () => Promise<void>;
  onGoToVault: () => void;
}

export const AdderEngineView: React.FC<AdderEngineViewProps> = ({
  subModule,
  onChangeSubModule,
  accounts,
  botTokens,
  leads,
  tasks,
  stagedLeadIds,
  onClearStagedLeads,
  onToggleTask,
  onDeleteTask,
  onRefreshState,
  onGoToVault,
}) => {
  const [algorithm, setAlgorithm] = useState<RotationAlgorithm>('weighted-health');
  const [workerIdx, setWorkerIdx] = useState(0);
  const [busyLeadId, setBusyLeadId] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState('');
  const [actionErr, setActionErr] = useState('');

  // Campaign builder state (6.1)
  const [targetGroupInput, setTargetGroupInput] = useState('');
  const [campaignLimit, setCampaignLimit] = useState(25);
  const [bypassTrustGate, setBypassTrustGate] = useState(false);
  const [autoJoinTarget, setAutoJoinTarget] = useState(true);
  const [launching, setLaunching] = useState(false);
  const [campaignStatus, setCampaignStatus] = useState('');
  const [campaignError, setCampaignError] = useState('');

  // Channel inspection & cloner (6.3)
  const [inspectBotId, setInspectBotId] = useState('');
  const [sourceGroup, setSourceGroup] = useState('');
  const [inspectBusy, setInspectBusy] = useState(false);
  const [inspectErr, setInspectErr] = useState('');
  const [sourceSummary, setSourceSummary] = useState<{
    id: number;
    title?: string;
    username?: string;
    memberCount: number;
    description?: string;
  } | null>(null);

  const [cloneAccId, setCloneAccId] = useState('');
  const [cloneSourceGroup, setCloneSourceGroup] = useState('');
  const [cloneNewTitle, setCloneNewTitle] = useState('');
  const [cloneHistoryLimit, setCloneHistoryLimit] = useState(10);
  const [cloneIncludeMedia, setCloneIncludeMedia] = useState(false);
  const [cloneBusy, setCloneBusy] = useState(false);
  const [cloneStatus, setCloneStatus] = useState('');
  const [cloneError, setCloneError] = useState('');

  const connectedWorkers = useMemo(() => accounts.filter((a) => a.hasConnectedSession), [accounts]);
  const nextSelection = selectNextWorkerAccount(connectedWorkers, algorithm, workerIdx, bypassTrustGate ? 0 : 65);
  const readyLeads = useMemo(() => leads.filter((l) => !l.isBot && !l.inDmFallbackQueue), [leads]);
  const fallbackLeads = useMemo(() => leads.filter((l) => l.inDmFallbackQueue), [leads]);
  const adderTasks = useMemo(() => tasks.filter((t) => t.module === 'adder'), [tasks]);
  const activeBotId = inspectBotId || botTokens[0]?.id || '';
  const activeCloneAccId = cloneAccId || connectedWorkers[0]?.id || '';

  const moveToDmFallback = async (leadId: string, toFallback: boolean) => {
    setBusyLeadId(leadId);
    setActionErr('');
    setActionMsg('');
    try {
      const res = await fetch(`/api/leads/${leadId}/dm-fallback`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ inDmFallbackQueue: toFallback }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'تعذر تحديث طابور التحويل.');
      await onRefreshState();
      setWorkerIdx(nextSelection.nextIndex);
      setActionMsg(toFallback ? 'تم نقل العضو إلى طابور الرسائل الخاصة (DM Fallback).' : 'تمت إعادة العضو إلى القائمة الرئيسية.');
    } catch (err) {
      setActionErr(err instanceof Error ? err.message : 'فشل التحديث.');
    } finally {
      setBusyLeadId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">محرك التوزيع وطابور التحويل</h1>
          <p className="text-sm text-slate-600 mt-0.5">
            توزيع الحسابات المتصلة فعلياً وفق خوارزميات التدوير الثلاث، وإدارة طابور التحويل الخاص والاستنساخ بالوسائط
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg w-full sm:w-auto">
          {[
            { id: 'campaign-builder', label: '6.1 توزيع الطابور' },
            { id: 'rotation', label: '6.2 خوارزميات التدوير' },
            { id: 'group-cloner', label: '6.3 فحص واستنساخ المجموعة' },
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

      {/* 6.1 Queue & Fallback management */}
      {subModule === 'campaign-builder' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">الجلسات المتصلة المؤهلة</div>
              <div className="text-2xl font-bold font-mono-tabular text-slate-900 mt-1">{connectedWorkers.length}</div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">الأعضاء الجاهزون في القاعدة</div>
              <div className="text-2xl font-bold font-mono-tabular text-sky-700 mt-1">{readyLeads.length}</div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">طابور DM Fallback</div>
              <div className="text-2xl font-bold font-mono-tabular text-amber-700 mt-1">{fallbackLeads.length}</div>
            </div>
          </div>

          {/* Real Group Adder Campaign Launcher */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-slate-900">إطلاق حملة إضافة حقيقية إلى مجموعة هدف</h2>
              {stagedLeadIds && stagedLeadIds.length > 0 && (
                <div className="flex items-center gap-2 text-xs bg-sky-50 text-sky-900 border border-sky-200 rounded-lg px-3 py-1.5">
                  <span>قائمة مفلترة محددة: {stagedLeadIds.length} عضو</span>
                  {onClearStagedLeads && (
                    <button
                      type="button"
                      onClick={onClearStagedLeads}
                      className="underline font-semibold hover:text-sky-700"
                    >
                      إلغاء التحديد
                    </button>
                  )}
                </div>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label htmlFor="adder-target" className="block text-xs font-medium text-slate-700 mb-1">
                  المجموعة الهدف (@group أو الرابط)
                </label>
                <input
                  id="adder-target"
                  type="text"
                  placeholder="@target_group أو t.me/+invite"
                  value={targetGroupInput}
                  onChange={(e) => setTargetGroupInput(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 text-sm font-mono-tabular"
                />
              </div>
              <div>
                <label htmlFor="adder-algo" className="block text-xs font-medium text-slate-700 mb-1">
                  خوارزمية التدوير
                </label>
                <select
                  id="adder-algo"
                  value={algorithm}
                  onChange={(e) => setAlgorithm(e.target.value as RotationAlgorithm)}
                  className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 text-sm bg-white"
                >
                  <option value="weighted-health">Weighted-Health (الأعلى ثقة)</option>
                  <option value="dynamic-batch">Dynamic Batch (2–5)</option>
                  <option value="round-robin">Round-Robin (1:1)</option>
                </select>
              </div>
              <div>
                <label htmlFor="adder-limit" className="block text-xs font-medium text-slate-700 mb-1">
                  عدد الأعضاء المستهدفين (1–200)
                </label>
                <input
                  id="adder-limit"
                  type="number"
                  min={1}
                  max={200}
                  value={campaignLimit}
                  onChange={(e) => setCampaignLimit(Number(e.target.value))}
                  className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 text-sm font-mono-tabular"
                />
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-2">
                <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoJoinTarget}
                    onChange={(e) => setAutoJoinTarget(e.target.checked)}
                    className="w-4 h-4 accent-sky-600"
                  />
                  <span>انضمام تلقائي للحسابات المنفّذة إلى المجموعة الهدف قبل بدء الإضافة</span>
                </label>
                <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={bypassTrustGate}
                    onChange={(e) => setBypassTrustGate(e.target.checked)}
                    className="w-4 h-4 accent-sky-600"
                  />
                  <span>تضمين الحسابات المتصلة تحت 65% ثقة (يتطلب وجود بروكسي مربوط)</span>
                </label>
              </div>

              <button
                type="button"
                disabled={launching || !targetGroupInput.trim() || readyLeads.length === 0}
                onClick={async () => {
                  setLaunching(true);
                  setCampaignError('');
                  setCampaignStatus('');
                  try {
                    const res = await fetch('/api/campaigns/start', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({
                        kind: 'group_add',
                        targetGroup: targetGroupInput.trim(),
                        algorithm,
                        leadIds: stagedLeadIds && stagedLeadIds.length > 0 ? stagedLeadIds : undefined,
                        limit: campaignLimit,
                        bypassTrustGate,
                        autoJoinTarget,
                      }),
                    });
                    const data = await res.json();
                    if (!res.ok) throw new Error(data.error || 'تعذر إطلاق الحملة.');
                    if (onClearStagedLeads) onClearStagedLeads();
                    await onRefreshState();
                    setTargetGroupInput('');
                    setCampaignStatus('تم إطلاق الحملة بنجاح وبدأ التنفيذ المجدول في الخلفية.');
                  } catch (err) {
                    setCampaignError(err instanceof Error ? err.message : 'فشل إطلاق الحملة.');
                  } finally {
                    setLaunching(false);
                  }
                }}
                className="min-h-[44px] px-5 py-2 rounded-lg bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-2 shrink-0"
              >
                <Rocket className="w-4 h-4" />
                <span>{launching ? 'جاري البدء...' : 'بدء حملة الإضافة الفعلية'}</span>
              </button>
            </div>

            {campaignStatus && <div className="text-xs text-emerald-700 font-medium">{campaignStatus}</div>}
            {campaignError && <div className="text-xs text-rose-700 font-medium">{campaignError}</div>}
          </div>

          {adderTasks.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-200">
              <div className="p-4 text-sm font-semibold text-slate-900">حملات الإضافة النشطة ({adderTasks.length})</div>
              {adderTasks.map((t) => {
                const pct = Math.min(100, Math.round((t.progress / Math.max(1, t.total)) * 100));
                return (
                  <div key={t.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                    <div className="flex-1 min-w-0 space-y-1">
                      <div className="font-semibold text-sm text-slate-900">{t.title}</div>
                      <div className="text-slate-600">{t.lastEvent}</div>
                      <div className="font-mono-tabular text-slate-700">
                        التقدم: {t.progress}/{t.total} ({pct}%) · العامل: {t.activeAccountPhone}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {t.status !== 'completed' && (
                        <button
                          type="button"
                          onClick={() => onToggleTask(t.id)}
                          className="min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 flex items-center gap-1"
                        >
                          {t.status === 'running' ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                          <span>{t.status === 'running' ? 'إيقاف' : 'استئناف'}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onDeleteTask(t.id)}
                        aria-label={`حذف حملة ${t.title}`}
                        className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:text-rose-700 hover:bg-rose-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {actionMsg && <div className="text-xs text-emerald-700 font-medium">{actionMsg}</div>}
          {actionErr && <div className="text-xs text-rose-700 font-medium">{actionErr}</div>}

          <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-200">
            <div className="p-4 text-sm font-semibold text-slate-900">قائمة الأعضاء في قاعدة البيانات ({leads.length})</div>
            {leads.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                لا توجد سجلات جمهور حالياً — اسحب أعضاء أو استورد CSV أولاً.
              </div>
            ) : (
              leads.slice(0, 20).map((lead) => (
                <div key={lead.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                  <div>
                    <div className="font-semibold text-sm text-slate-900">
                      {lead.displayName}{' '}
                      <span className="font-mono-tabular text-xs font-normal text-slate-500">{lead.username || lead.userId}</span>
                    </div>
                    <div className="text-slate-500 mt-0.5">{lead.sourceGroup}</div>
                  </div>

                  <button
                    type="button"
                    disabled={busyLeadId === lead.id}
                    onClick={() => moveToDmFallback(lead.id, !lead.inDmFallbackQueue)}
                    className="min-h-[40px] px-3.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-800 flex items-center gap-1.5 shrink-0"
                  >
                    <ArrowLeftRight className="w-3.5 h-3.5" />
                    <span>{lead.inDmFallbackQueue ? 'إعادة للقائمة' : 'نقل لطابور DM'}</span>
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* 6.2 Real Rotation Evaluation */}
      {subModule === 'rotation' && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-4">
          <h2 className="text-base font-semibold text-slate-900">خوارزميات التدوير الثلاث (Rotation Algorithms)</h2>

          {connectedWorkers.length === 0 && (
            <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex flex-wrap items-center justify-between gap-2">
              <span>لا توجد حسابات متصلة بجلسات MTProto حقيقية لتشغيل التدوير عليها.</span>
              <button
                type="button"
                onClick={onGoToVault}
                className="px-3 py-1.5 rounded-lg bg-amber-900 text-white font-semibold"
              >
                فتح خزينة الحسابات
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {(
              [
                { id: 'round-robin', title: '1. Round-Robin (1:1)', desc: 'تبديل الحساب تلقائياً بعد كل عملية' },
                { id: 'dynamic-batch', title: '2. Dynamic Batch (2–5)', desc: 'تنفيذ دفعة متغيرة من 2 إلى 5 لكل حساب' },
                { id: 'weighted-health', title: '3. Weighted-Health', desc: 'أولوية للحساب الأعلى في Trust Score والسعة' },
              ] as const
            ).map((alg) => (
              <button
                key={alg.id}
                type="button"
                onClick={() => setAlgorithm(alg.id)}
                className={`p-3.5 text-right rounded-lg border transition-colors ${
                  algorithm === alg.id ? 'border-sky-600 bg-sky-50/70' : 'border-slate-200 hover:bg-slate-50'
                }`}
              >
                <div className="text-xs font-bold text-slate-900">{alg.title}</div>
                <div className="text-[11px] text-slate-600 mt-1">{alg.desc}</div>
              </button>
            ))}
          </div>

          <div className="p-4 rounded-lg bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="text-xs space-y-1">
              <div className="font-semibold text-slate-900 flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-emerald-700" />
                <span>
                  العامل المؤهل التالي:{' '}
                  {nextSelection.account ? `${nextSelection.account.displayName} (${nextSelection.account.phone})` : 'لا يوجد حساب مؤهل'}
                </span>
              </div>
              <div className="text-slate-600 font-mono-tabular">
                حجم الدفعة المحسوب: {nextSelection.batchSize} · يتطلب: Trust Score &ge; 65% وبروكسي مربوط
              </div>
            </div>

            {nextSelection.account && readyLeads[0] && (
              <button
                type="button"
                onClick={() => moveToDmFallback(readyLeads[0].id, true)}
                className="min-h-[42px] px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold flex items-center gap-1.5 shrink-0"
              >
                <Send className="w-3.5 h-3.5" />
                <span>تحويل {readyLeads[0].displayName} لطابور DM</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* 6.3 Real Source Group Inspection & Group Cloner */}
      {subModule === 'group-cloner' && (
        <div className="space-y-4 max-w-3xl">
          <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-4">
            <h2 className="text-base font-semibold text-slate-900">فحص وتحليل بيانات المجموعة المصدر (Bot API)</h2>
            <p className="text-xs text-slate-600 flex items-center gap-1.5">
              <Info className="w-4 h-4 text-sky-600 shrink-0" />
              <span>جلب العنوان، الوصف، وعدد الأعضاء الفعلي للمجموعة المصدر عبر Telegram Bot API.</span>
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <select
                aria-label="اختر البوت"
                value={activeBotId}
                onChange={(e) => setInspectBotId(e.target.value)}
                className="min-h-[44px] px-3 rounded-lg border border-slate-300 text-sm bg-white"
              >
                {botTokens.length === 0 && <option value="">لا يوجد بوت مربوط</option>}
                {botTokens.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.botName} ({b.botUsername})
                  </option>
                ))}
              </select>
              <input
                type="text"
                aria-label="معرف المجموعة المصدر"
                placeholder="@source_group"
                value={sourceGroup}
                onChange={(e) => setSourceGroup(e.target.value)}
                className="min-h-[44px] px-3 rounded-lg border border-slate-300 text-sm font-mono-tabular"
              />
              <button
                type="button"
                disabled={inspectBusy || !activeBotId || !sourceGroup.trim()}
                onClick={async () => {
                  setInspectBusy(true);
                  setInspectErr('');
                  setSourceSummary(null);
                  try {
                    const res = await fetch(`/api/bots/${activeBotId}/chat-info`, {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ chatId: sourceGroup.trim() }),
                    });
                    const data = await res.json();
                    if (!res.ok) throw new Error(data.error || 'تعذر قراءة المجموعة.');
                    setSourceSummary(data.info);
                  } catch (err) {
                    setInspectErr(err instanceof Error ? err.message : 'فشل الاستعلام.');
                  } finally {
                    setInspectBusy(false);
                  }
                }}
                className="min-h-[44px] px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-semibold"
              >
                {inspectBusy ? 'جاري الجلب...' : 'قراءة بيانات المجموعة'}
              </button>
            </div>
            {inspectErr && <div className="text-xs text-rose-700 font-medium">{inspectErr}</div>}
            {sourceSummary && (
              <div className="p-4 rounded-lg bg-slate-50 space-y-1 text-xs">
                <div className="font-bold text-sm text-slate-900">{sourceSummary.title}</div>
                <div className="font-mono-tabular text-slate-700">
                  الأعضاء: {sourceSummary.memberCount.toLocaleString('en-US')} · ID: {sourceSummary.id}
                </div>
                {sourceSummary.description && <div className="text-slate-600">{sourceSummary.description}</div>}
              </div>
            )}
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-4">
            <h2 className="text-base font-semibold text-slate-900">استنساخ المجموعة وتاريخ المحادثات والوسائط (MTProto)</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="clone-acc" className="block text-xs font-medium text-slate-700 mb-1">
                  الحساب المنفّذ (MTProto)
                </label>
                <select
                  id="clone-acc"
                  value={activeCloneAccId}
                  onChange={(e) => setCloneAccId(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 text-sm bg-white"
                >
                  {connectedWorkers.length === 0 && <option value="">لا توجد جلسة متصلة</option>}
                  {connectedWorkers.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.displayName} ({a.phone})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="clone-src" className="block text-xs font-medium text-slate-700 mb-1">
                  المجموعة المصدر (@username)
                </label>
                <input
                  id="clone-src"
                  type="text"
                  placeholder="@source_group"
                  value={cloneSourceGroup}
                  onChange={(e) => setCloneSourceGroup(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 text-sm font-mono-tabular"
                />
              </div>
              <div>
                <label htmlFor="clone-title" className="block text-xs font-medium text-slate-700 mb-1">
                  اسم المجموعة الجديدة
                </label>
                <input
                  id="clone-title"
                  type="text"
                  placeholder="مجموعتي الجديدة"
                  value={cloneNewTitle}
                  onChange={(e) => setCloneNewTitle(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label htmlFor="clone-hist" className="block text-xs font-medium text-slate-700 mb-1">
                  عدد الرسائل المنسوخة (1–30)
                </label>
                <input
                  id="clone-hist"
                  type="number"
                  min={1}
                  max={30}
                  value={cloneHistoryLimit}
                  onChange={(e) => setCloneHistoryLimit(Number(e.target.value))}
                  className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 text-sm font-mono-tabular"
                />
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={cloneIncludeMedia}
                onChange={(e) => setCloneIncludeMedia(e.target.checked)}
                className="w-4 h-4 accent-sky-600"
              />
              <span>نسخ الوسائط والملفات المرفقة مع الرسائل (يستغرق وقتاً إضافياً)</span>
            </label>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={cloneBusy || !activeCloneAccId || !cloneSourceGroup.trim() || !cloneNewTitle.trim()}
                onClick={async () => {
                  setCloneBusy(true);
                  setCloneError('');
                  setCloneStatus('');
                  try {
                    const res = await fetch('/api/adder/clone-group', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({
                        accountId: activeCloneAccId,
                        sourceGroup: cloneSourceGroup.trim(),
                        newTitle: cloneNewTitle.trim(),
                        historyLimit: cloneHistoryLimit,
                        includeMedia: cloneIncludeMedia,
                      }),
                    });
                    const data = await res.json();
                    if (!res.ok) throw new Error(data.error || 'فشل استنساخ المجموعة.');
                    await onRefreshState();
                    setCloneStatus(`تم إنشاء "${data.result?.title}" ونسخ ${data.result?.copiedMessages} رسالة.`);
                  } catch (err) {
                    setCloneError(err instanceof Error ? err.message : 'فشلت العملية.');
                  } finally {
                    setCloneBusy(false);
                  }
                }}
                className="min-h-[44px] px-5 py-2 rounded-lg bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-2"
              >
                <Copy className="w-4 h-4" />
                <span>{cloneBusy ? 'جاري الاستنساخ...' : 'إنشاء ونسخ المجموعة الآن'}</span>
              </button>
              {cloneStatus && <span className="text-xs text-emerald-700 font-medium">{cloneStatus}</span>}
              {cloneError && <span className="text-xs text-rose-700 font-medium">{cloneError}</span>}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
