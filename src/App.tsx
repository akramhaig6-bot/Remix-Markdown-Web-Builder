import React, { useCallback, useEffect, useState } from 'react';
import { MobileBottomNav } from './components/MobileBottomNav';
import { SidebarNav } from './components/SidebarNav';
import { TopCommandBar } from './components/TopCommandBar';
import { AccountVaultView } from './components/modules/AccountVaultView';
import { AdderEngineView } from './components/modules/AdderEngineView';
import { AnalyticsView } from './components/modules/AnalyticsView';
import { AudienceLabView } from './components/modules/AudienceLabView';
import { CommandCenterView } from './components/modules/CommandCenterView';
import { GrowthBoostView } from './components/modules/GrowthBoostView';
import { InfrastructureView } from './components/modules/InfrastructureView';
import { OutreachInboxView } from './components/modules/OutreachInboxView';
import { WarmerAndScraperView } from './components/modules/WarmerAndScraperView';
import { MODULES } from './data/navigation';
import type {
  AccountFolder,
  ApiKeyEntry,
  AudienceLead,
  AutoResponderRule,
  AutoWarmerConfig,
  BlacklistRule,
  BotTokenSummary,
  DailyStatEntry,
  DeviceFingerprintRecord,
  ExecutionMode,
  FollowUpRule,
  InboxThread,
  LiveTask,
  ModuleId,
  ProxyNode,
  RealTelemetry,
  ScheduledPostEntry,
  SystemEventLog,
  TelegramAccount,
  WarmingPlanProgress,
  WorkSchedule,
} from './types/omni';

interface ServerAppState {
  executionMode: ExecutionMode;
  killSwitchTriggered: boolean;
  schedule: WorkSchedule;
  followUpRule: FollowUpRule;
  autoResponderRule: AutoResponderRule;
  autoWarmerConfig: AutoWarmerConfig;
  accounts: TelegramAccount[];
  accountFolders?: AccountFolder[];
  fingerprints?: DeviceFingerprintRecord[];
  warmingPlans?: WarmingPlanProgress[];
  apiKeys: ApiKeyEntry[];
  botTokens: BotTokenSummary[];
  proxies: ProxyNode[];
  leads: AudienceLead[];
  threads: InboxThread[];
  tasks: LiveTask[];
  logs: SystemEventLog[];
  blacklist: BlacklistRule[];
  dailyStats: DailyStatEntry[];
  scheduledPosts: ScheduledPostEntry[];
}

const EMPTY_SCHEDULE: WorkSchedule = {
  enabled: true,
  startHour: '09:00',
  endHour: '22:00',
  timezone: 'UTC',
  activeDays: ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس'],
};

const EMPTY_FOLLOWUP: FollowUpRule = {
  enabled: false,
  delayHours: 24,
  message: '',
  steps: [],
};

const EMPTY_RESPONDER: AutoResponderRule = {
  enabled: false,
  promptContext: 'أجب بلباقة واحترافية ووضح تفاصيل الخدمة وساعات العمل.',
};

const EMPTY_WARMER: AutoWarmerConfig = {
  enabled: false,
  intervalMinutes: 30,
  channels: ['@telegram', '@durov'],
  reactEmoji: '👍',
  enableP2pAiChat: true,
  lastRunIso: null,
};

export default function App() {
  const [activeModule, setActiveModule] = useState<ModuleId>('command');
  const [activeSubModule, setActiveSubModule] = useState<string>('overview');
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [telemetry, setTelemetry] = useState<RealTelemetry | null>(null);
  const [stagedLeadIds, setStagedLeadIds] = useState<string[] | null>(null);

  const [state, setState] = useState<ServerAppState>({
    executionMode: 'balanced',
    killSwitchTriggered: false,
    schedule: EMPTY_SCHEDULE,
    followUpRule: EMPTY_FOLLOWUP,
    autoResponderRule: EMPTY_RESPONDER,
    autoWarmerConfig: EMPTY_WARMER,
    accounts: [],
    accountFolders: [],
    fingerprints: [],
    warmingPlans: [],
    apiKeys: [],
    botTokens: [],
    proxies: [],
    leads: [],
    threads: [],
    tasks: [],
    logs: [],
    blacklist: [],
    dailyStats: [],
    scheduledPosts: [],
  });

  const refreshState = useCallback(async () => {
    const res = await fetch('/api/state');
    if (!res.ok) throw new Error('تعذر تحميل البيانات من الخادم.');
    const data = (await res.json()) as ServerAppState;
    setState(data);
  }, []);

  const refreshTelemetry = useCallback(async () => {
    try {
      const res = await fetch('/api/telemetry');
      if (res.ok) {
        const data = (await res.json()) as RealTelemetry;
        setTelemetry(data);
      }
    } catch {
      // ignore transient network glitches during polling
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        await refreshState();
      } catch (err) {
        if (active) setLoadError(err instanceof Error ? err.message : 'فشل الاتصال بقاعدة البيانات.');
      } finally {
        if (active) setLoading(false);
      }
    })();

    void refreshTelemetry();

    const poll = setInterval(() => {
      void refreshTelemetry();
    }, 15000);

    // Real-time Server-Sent Events subscription
    let es: EventSource | null = null;
    let sseTimer: ReturnType<typeof setTimeout> | null = null;
    if (typeof EventSource !== 'undefined') {
      es = new EventSource('/api/events');
      es.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data) as { type?: string };
          if (msg.type === 'state_updated') {
            if (sseTimer) clearTimeout(sseTimer);
            sseTimer = setTimeout(() => {
              void refreshState().catch(() => {});
            }, 300);
          }
        } catch {
          // ignore malformed event payload
        }
      };
    }

    return () => {
      active = false;
      clearInterval(poll);
      if (sseTimer) clearTimeout(sseTimer);
      es?.close();
    };
  }, [refreshState, refreshTelemetry]);

  const currentMod = MODULES.find((m) => m.id === activeModule) ?? MODULES[0];
  const currentSub = currentMod.subModules.find((s) => s.id === activeSubModule) ?? currentMod.subModules[0];
  const runningTasksCount = state.tasks.filter((t) => t.status === 'running' || t.status === 'scheduled_sleep').length;
  const dmFallbackCount = state.leads.filter((l) => l.inDmFallbackQueue).length;

  useEffect(() => {
    if (runningTasksCount === 0) return;
    const fastPoll = setInterval(() => {
      void refreshState().catch(() => {});
    }, 4000);
    return () => clearInterval(fastPoll);
  }, [runningTasksCount, refreshState]);

  const handleSelectNavigation = (modId: ModuleId, subId: string) => {
    setActiveModule(modId);
    setActiveSubModule(subId);
  };

  const handleChangeMode = async (mode: ExecutionMode) => {
    const res = await fetch('/api/settings/mode', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode }),
    });
    if (res.ok) {
      const data = await res.json();
      if (data.state) setState(data.state);
    }
  };

  const handleTriggerKillSwitch = async () => {
    const res = await fetch('/api/tasks/kill-switch', { method: 'POST' });
    if (res.ok) {
      const data = await res.json();
      if (data.state) setState(data.state);
    }
  };

  const handleResumeAll = async () => {
    const res = await fetch('/api/tasks/resume', { method: 'POST' });
    if (res.ok) {
      const data = await res.json();
      if (data.state) setState(data.state);
    }
  };

  const handleToggleTask = async (taskId: string) => {
    const res = await fetch(`/api/tasks/${taskId}/toggle`, { method: 'POST' });
    if (res.ok) {
      const data = await res.json();
      if (data.state) setState(data.state);
    }
  };

  const handleDeleteTask = async (taskId: string) => {
    const res = await fetch(`/api/tasks/${taskId}`, { method: 'DELETE' });
    if (res.ok) {
      const data = await res.json();
      if (data.state) setState(data.state);
    }
  };

  const handleClearLogs = async () => {
    const res = await fetch('/api/logs', { method: 'DELETE' });
    if (res.ok) {
      const data = await res.json();
      if (data.state) setState(data.state);
    }
  };

  const handleReleaseQuarantine = async (accountId: string) => {
    const res = await fetch(`/api/accounts/${accountId}/release-quarantine`, { method: 'POST' });
    if (res.ok) {
      const data = await res.json();
      if (data.state) setState(data.state);
    }
  };

  const handleAddApiKey = async (
    apiId: string,
    apiHash: string,
    appTitle: string,
    boundProxyId: string | null
  ) => {
    const res = await fetch('/api/api-keys', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apiId, apiHash, appTitle, boundProxyId }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'تعذر حفظ مفتاح API.');
    if (data.state) setState(data.state);
  };

  const handleDeleteApiKey = async (id: string) => {
    const res = await fetch(`/api/api-keys/${id}`, { method: 'DELETE' });
    if (res.ok) {
      const data = await res.json();
      if (data.state) setState(data.state);
    }
  };

  const handleAddBotToken = async (token: string) => {
    const res = await fetch('/api/bots', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'فشل التحقق من توكن البوت.');
    if (data.state) setState(data.state);
  };

  const handleDeleteBotToken = async (id: string) => {
    const res = await fetch(`/api/bots/${id}`, { method: 'DELETE' });
    if (res.ok) {
      const data = await res.json();
      if (data.state) setState(data.state);
    }
  };

  const handleDeleteAccount = async (id: string) => {
    const res = await fetch(`/api/accounts/${id}`, { method: 'DELETE' });
    if (res.ok) {
      const data = await res.json();
      if (data.state) setState(data.state);
    }
  };

  const handleCheckSpamBot = async (accountId: string) => {
    const res = await fetch(`/api/accounts/${accountId}/spambot`, { method: 'POST' });
    const data = await res.json();
    if (data.state) setState(data.state);
    if (!res.ok) throw new Error(data.error || 'تعذر فحص @SpamBot.');
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex overflow-x-hidden">
      <SidebarNav
        activeModule={activeModule}
        activeSubModule={currentSub.id}
        onSelect={handleSelectNavigation}
        mobileDrawerOpen={mobileDrawerOpen}
        onCloseMobileDrawer={() => setMobileDrawerOpen(false)}
        executionMode={state.executionMode}
        onChangeMode={handleChangeMode}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        <TopCommandBar
          moduleTitle={currentMod.title}
          subModuleTitle={currentSub.label}
          activeWorkers={telemetry?.activeWorkers ?? runningTasksCount}
          maxWorkers={telemetry?.maxWorkers ?? 16}
          memoryMb={telemetry ? telemetry.memoryMb : null}
          pingMs={telemetry ? telemetry.avgPingMs : null}
          executionMode={state.executionMode}
          onChangeMode={handleChangeMode}
          hasRunningTasks={runningTasksCount > 0}
          killSwitchTriggered={state.killSwitchTriggered}
          onTriggerKillSwitch={handleTriggerKillSwitch}
          onResumeAll={handleResumeAll}
          onOpenMobileMenu={() => setMobileDrawerOpen(true)}
        />

        <main className="flex-1 p-4 sm:p-6 lg:p-8 pb-20 lg:pb-10 max-w-7xl w-full mx-auto">
          {loading ? (
            <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-600">
              جاري تحميل قاعدة البيانات...
            </div>
          ) : loadError ? (
            <div className="bg-rose-50 border border-rose-200 rounded-xl p-6 text-sm text-rose-800">{loadError}</div>
          ) : (
            <>
              {activeModule === 'command' && (
                <CommandCenterView
                  subModule={currentSub.id}
                  onChangeSubModule={setActiveSubModule}
                  accounts={state.accounts}
                  botTokens={state.botTokens}
                  proxies={state.proxies}
                  tasks={state.tasks}
                  logs={state.logs}
                  dailyStats={state.dailyStats}
                  dmFallbackCount={dmFallbackCount}
                  telemetry={telemetry}
                  onRefreshTelemetry={refreshTelemetry}
                  onToggleTask={handleToggleTask}
                  onDeleteTask={handleDeleteTask}
                  onClearLogs={handleClearLogs}
                  onRecoverAccount={handleReleaseQuarantine}
                  onGoToVault={() => handleSelectNavigation('vault', 'sessions')}
                />
              )}

              {activeModule === 'vault' && (
                <AccountVaultView
                  subModule={currentSub.id}
                  onChangeSubModule={setActiveSubModule}
                  accounts={state.accounts}
                  accountFolders={state.accountFolders ?? []}
                  fingerprints={state.fingerprints ?? []}
                  apiKeys={state.apiKeys}
                  botTokens={state.botTokens}
                  proxies={state.proxies}
                  onRefreshState={refreshState}
                  onAddApiKey={handleAddApiKey}
                  onDeleteApiKey={handleDeleteApiKey}
                  onAddBotToken={handleAddBotToken}
                  onDeleteBotToken={handleDeleteBotToken}
                  onDeleteAccount={handleDeleteAccount}
                  onCheckSpamBot={handleCheckSpamBot}
                  onReleaseQuarantine={handleReleaseQuarantine}
                />
              )}

              {(activeModule === 'warmer' || activeModule === 'scraper') && (
                <WarmerAndScraperView
                  mode={activeModule}
                  subModule={currentSub.id}
                  onChangeSubModule={setActiveSubModule}
                  accounts={state.accounts}
                  botTokens={state.botTokens}
                  leads={state.leads}
                  autoWarmerConfig={state.autoWarmerConfig}
                  warmingPlans={state.warmingPlans ?? []}
                  onRefreshState={refreshState}
                  onGoToVault={() => handleSelectNavigation('vault', 'sessions')}
                />
              )}

              {activeModule === 'audience' && (
                <AudienceLabView
                  subModule={currentSub.id}
                  onChangeSubModule={setActiveSubModule}
                  leads={state.leads}
                  accounts={state.accounts}
                  blacklist={state.blacklist}
                  onRefreshState={refreshState}
                  onLaunchCampaign={(ids, target) => {
                    setStagedLeadIds(ids);
                    if (target === 'outreach') {
                      handleSelectNavigation('outreach', 'dm-campaigns');
                    } else {
                      handleSelectNavigation('adder', 'campaign-builder');
                    }
                  }}
                />
              )}

              {activeModule === 'adder' && (
                <AdderEngineView
                  subModule={currentSub.id}
                  onChangeSubModule={setActiveSubModule}
                  accounts={state.accounts}
                  botTokens={state.botTokens}
                  leads={state.leads}
                  tasks={state.tasks}
                  stagedLeadIds={stagedLeadIds}
                  onClearStagedLeads={() => setStagedLeadIds(null)}
                  onToggleTask={handleToggleTask}
                  onDeleteTask={handleDeleteTask}
                  onRefreshState={refreshState}
                  onGoToVault={() => handleSelectNavigation('vault', 'sessions')}
                />
              )}

              {activeModule === 'outreach' && (
                <OutreachInboxView
                  subModule={currentSub.id}
                  onChangeSubModule={setActiveSubModule}
                  accounts={state.accounts}
                  botTokens={state.botTokens}
                  leads={state.leads}
                  threads={state.threads}
                  followUpRule={state.followUpRule}
                  autoResponderRule={state.autoResponderRule}
                  stagedLeadIds={stagedLeadIds}
                  onClearStagedLeads={() => setStagedLeadIds(null)}
                  onRefreshState={refreshState}
                />
              )}

              {activeModule === 'growth' && (
                <GrowthBoostView
                  subModule={currentSub.id}
                  onChangeSubModule={setActiveSubModule}
                  accounts={state.accounts}
                  botTokens={state.botTokens}
                  tasks={state.tasks}
                  scheduledPosts={state.scheduledPosts}
                  onRefreshState={refreshState}
                  onGoToVault={() => handleSelectNavigation('vault', 'converter')}
                />
              )}

              {activeModule === 'analytics' && (
                <AnalyticsView
                  subModule={currentSub.id}
                  onChangeSubModule={setActiveSubModule}
                  accounts={state.accounts}
                  leads={state.leads}
                  threads={state.threads}
                  tasks={state.tasks}
                  dailyStats={state.dailyStats}
                />
              )}

              {activeModule === 'infrastructure' && (
                <InfrastructureView
                  subModule={currentSub.id}
                  onChangeSubModule={setActiveSubModule}
                  proxies={state.proxies}
                  blacklist={state.blacklist}
                  schedule={state.schedule}
                  onRefreshState={refreshState}
                />
              )}
            </>
          )}
        </main>
      </div>

      <MobileBottomNav
        activeModule={activeModule}
        onSelectModule={handleSelectNavigation}
        onOpenMore={() => setMobileDrawerOpen(true)}
      />
    </div>
  );
}
