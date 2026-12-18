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
import { OperatorAuthModal } from './components/modules/OperatorAuthModal';
import { OutreachInboxView } from './components/modules/OutreachInboxView';
import { PlatformView } from './components/modules/PlatformView';
import { WarmerAndScraperView } from './components/modules/WarmerAndScraperView';
import { MODULES, resolveModuleSelection } from './data/navigation';
import {
  apiFetch,
  getActiveWorkspaceId,
  installApiFetchInterceptor,
  setActiveWorkspaceId,
  setOnAuthRequiredListener,
} from './lib/apiClient';
import type {
  AccountFolder,
  AccountPool,
  AccountProfileTemplate,
  AccountSavedView,
  AccountSecurityAlert,
  AccountsModuleSettings,
  AkModuleId,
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
  OperatorContextSummary,
  ProxyNode,
  RealTelemetry,
  RoleEligibilityMatrix,
  ScheduledPostEntry,
  SystemEventLog,
  TelegramAccount,
  WarmingPlanProgress,
  WorkSchedule,
  WorkspaceSummary,
} from './types/omni';

installApiFetchInterceptor();

interface ServerAppState {
  currentWorkspaceId?: string;
  workspaces?: WorkspaceSummary[];
  operatorContext?: OperatorContextSummary;
  executionMode: ExecutionMode;
  killSwitchTriggered: boolean;
  schedule: WorkSchedule;
  followUpRule: FollowUpRule;
  autoResponderRule: AutoResponderRule;
  autoWarmerConfig: AutoWarmerConfig;
  accounts: TelegramAccount[];
  accountFolders?: AccountFolder[];
  accountPools?: AccountPool[];
  accountRoleMatrix?: RoleEligibilityMatrix;
  accountSavedViews?: AccountSavedView[];
  accountSecurityAlerts?: AccountSecurityAlert[];
  accountProfileTemplates?: AccountProfileTemplate[];
  accountsModuleSettings?: AccountsModuleSettings;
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
  const [activeModule, setActiveModule] = useState<AkModuleId>('campaign_orchestrator');
  const [activeSubModule, setActiveSubModule] = useState<string>('overview');
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [telemetry, setTelemetry] = useState<RealTelemetry | null>(null);
  const [stagedLeadIds, setStagedLeadIds] = useState<string[] | null>(null);

  const [state, setState] = useState<ServerAppState>({
    currentWorkspaceId: getActiveWorkspaceId(),
    workspaces: [],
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
    const res = await apiFetch('/api/state');
    if (res.status === 401) {
      const meRes = await apiFetch('/api/platform/auth/me');
      if (meRes.ok) {
        const meData = await meRes.json();
        setState((prev) => ({
          ...prev,
          workspaces: meData.workspaces ?? prev.workspaces,
          operatorContext: meData.operatorContext ?? prev.operatorContext,
        }));
      }
      setAuthModalOpen(true);
      return;
    }
    if (!res.ok) throw new Error('تعذر تحميل البيانات من الخادم.');
    const data = (await res.json()) as ServerAppState;
    if (data.currentWorkspaceId) {
      setActiveWorkspaceId(data.currentWorkspaceId);
    }
    setLoadError('');
    setState(data);
  }, []);

  const refreshTelemetry = useCallback(async () => {
    try {
      const res = await apiFetch('/api/telemetry');
      if (res.ok) {
        const data = (await res.json()) as RealTelemetry;
        setTelemetry(data);
      }
    } catch {
      // ignore transient network glitches during polling
    }
  }, []);

  useEffect(() => {
    setOnAuthRequiredListener(() => setAuthModalOpen(true));
    return () => setOnAuthRequiredListener(null);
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
    const resolved = resolveModuleSelection(modId, subId);
    setActiveModule(resolved.moduleId);
    setActiveSubModule(resolved.subModuleId);
  };

  const handleSubModuleChangeWithinView = (legacyOrigin: ModuleId, nextSubId: string) => {
    if (activeModule === 'creation_tools' && (nextSubId === 'group-cloner' || nextSubId === 'converter')) {
      setActiveSubModule(nextSubId);
      return;
    }
    if (activeModule === 'adder' && (nextSubId === 'campaign-builder' || nextSubId === 'rotation' || nextSubId === 'group-cloner' || nextSubId === 'auto-join-leave')) {
      setActiveSubModule(nextSubId);
      return;
    }
    handleSelectNavigation(legacyOrigin, nextSubId);
  };

  const handleSwitchWorkspace = async (workspaceId: string) => {
    setActiveWorkspaceId(workspaceId);
    await refreshState();
  };

  const handleChangeMode = async (mode: ExecutionMode) => {
    const res = await apiFetch('/api/settings/mode', {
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
    const res = await apiFetch('/api/tasks/kill-switch', { method: 'POST' });
    if (res.ok) {
      const data = await res.json();
      if (data.state) setState(data.state);
    }
  };

  const handleResumeAll = async () => {
    const res = await apiFetch('/api/tasks/resume', { method: 'POST' });
    if (res.ok) {
      const data = await res.json();
      if (data.state) setState(data.state);
    }
  };

  const handleToggleTask = async (taskId: string) => {
    const res = await apiFetch(`/api/tasks/${taskId}/toggle`, { method: 'POST' });
    if (res.ok) {
      const data = await res.json();
      if (data.state) setState(data.state);
    }
  };

  const handleDeleteTask = async (taskId: string) => {
    const res = await apiFetch(`/api/tasks/${taskId}`, { method: 'DELETE' });
    if (res.ok) {
      const data = await res.json();
      if (data.state) setState(data.state);
    }
  };

  const handleClearLogs = async () => {
    const res = await apiFetch('/api/logs', { method: 'DELETE' });
    if (res.ok) {
      const data = await res.json();
      if (data.state) setState(data.state);
    }
  };

  const handleReleaseQuarantine = async (accountId: string) => {
    const res = await apiFetch(`/api/accounts/${accountId}/release-quarantine`, { method: 'POST' });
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
    const res = await apiFetch('/api/api-keys', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apiId, apiHash, appTitle, boundProxyId }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'تعذر حفظ مفتاح API.');
    if (data.state) setState(data.state);
  };

  const handleDeleteApiKey = async (id: string) => {
    const res = await apiFetch(`/api/api-keys/${id}`, { method: 'DELETE' });
    if (res.ok) {
      const data = await res.json();
      if (data.state) setState(data.state);
    }
  };

  const handleAddBotToken = async (token: string) => {
    const res = await apiFetch('/api/bots', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'فشل التحقق من توكن البوت.');
    if (data.state) setState(data.state);
  };

  const handleDeleteBotToken = async (id: string) => {
    const res = await apiFetch(`/api/bots/${id}`, { method: 'DELETE' });
    if (res.ok) {
      const data = await res.json();
      if (data.state) setState(data.state);
    }
  };

  const handleDeleteAccount = async (id: string) => {
    const res = await apiFetch(`/api/accounts/${id}`, { method: 'DELETE' });
    if (res.ok) {
      const data = await res.json();
      if (data.state) setState(data.state);
    }
  };

  const handleCheckSpamBot = async (accountId: string) => {
    const res = await apiFetch(`/api/accounts/${accountId}/spambot`, { method: 'POST' });
    const data = await res.json();
    if (data.state) setState(data.state);
    if (!res.ok) throw new Error(data.error || 'تعذر فحص @SpamBot.');
  };

  const renderCommandCenter = (subId: string) => (
    <CommandCenterView
      subModule={subId}
      onChangeSubModule={(sub) => handleSubModuleChangeWithinView('command', sub)}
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
      onGoToVault={() => handleSelectNavigation('accounts_hub', 'sessions')}
    />
  );

  const renderAccountVault = (subId: string) => (
    <AccountVaultView
      subModule={subId}
      onChangeSubModule={(sub) => handleSubModuleChangeWithinView('accounts_hub', sub)}
      accounts={state.accounts}
      accountFolders={state.accountFolders ?? []}
      accountPools={state.accountPools ?? []}
      accountRoleMatrix={state.accountRoleMatrix}
      accountSavedViews={state.accountSavedViews ?? []}
      accountSecurityAlerts={state.accountSecurityAlerts ?? []}
      accountProfileTemplates={state.accountProfileTemplates ?? []}
      accountsModuleSettings={state.accountsModuleSettings}
      warmingPlans={state.warmingPlans ?? []}
      logs={state.logs}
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
  );

  const renderInfrastructure = (subId: string) => (
    <InfrastructureView
      subModule={subId}
      onChangeSubModule={(sub) => handleSubModuleChangeWithinView('infrastructure', sub)}
      proxies={state.proxies}
      blacklist={state.blacklist}
      schedule={state.schedule}
      onRefreshState={refreshState}
    />
  );

  const renderAdderEngine = (subId: string) => (
    <AdderEngineView
      subModule={subId}
      onChangeSubModule={(sub) => handleSubModuleChangeWithinView('adder', sub)}
      accounts={state.accounts}
      botTokens={state.botTokens}
      leads={state.leads}
      tasks={state.tasks}
      stagedLeadIds={stagedLeadIds}
      onClearStagedLeads={() => setStagedLeadIds(null)}
      onToggleTask={handleToggleTask}
      onDeleteTask={handleDeleteTask}
      onRefreshState={refreshState}
      onGoToVault={() => handleSelectNavigation('accounts_hub', 'sessions')}
    />
  );

  const renderOutreach = (subId: string) => (
    <OutreachInboxView
      subModule={subId}
      onChangeSubModule={(sub) => handleSubModuleChangeWithinView('outreach', sub)}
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
  );

  const renderGrowth = (subId: string) => (
    <GrowthBoostView
      subModule={subId}
      onChangeSubModule={(sub) => handleSubModuleChangeWithinView('growth', sub)}
      accounts={state.accounts}
      botTokens={state.botTokens}
      tasks={state.tasks}
      scheduledPosts={state.scheduledPosts}
      onRefreshState={refreshState}
      onGoToVault={() => handleSelectNavigation('accounts_hub', 'converter')}
    />
  );

  const isAuthLocked = Boolean(state.operatorContext?.authRequired && !state.operatorContext?.authenticated);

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
          workspaces={state.workspaces ?? []}
          currentWorkspaceId={state.currentWorkspaceId || getActiveWorkspaceId()}
          onSwitchWorkspace={handleSwitchWorkspace}
          operatorContext={state.operatorContext}
          onOpenAuthModal={() => setAuthModalOpen(true)}
        />

        <main className="flex-1 p-4 sm:p-6 lg:p-8 pb-20 lg:pb-10 max-w-7xl w-full mx-auto">
          {loading ? (
            <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-600">
              جاري تحميل قاعدة البيانات...
            </div>
          ) : isAuthLocked ? (
            <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-3">
              <p className="text-sm font-semibold text-slate-900">بوابة الدخول الإلزامية مفعّلة على هذه المنصة</p>
              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                className="min-h-[44px] px-4 rounded-lg bg-slate-900 text-white text-sm font-semibold"
              >
                فتح نافذة تسجيل الدخول
              </button>
            </div>
          ) : loadError ? (
            <div className="bg-rose-50 border border-rose-200 rounded-xl p-6 text-sm text-rose-800">{loadError}</div>
          ) : (
            <>
              {activeModule === 'accounts_hub' && renderAccountVault(currentSub.id)}

              {activeModule === 'proxies_hub' && renderInfrastructure('proxies')}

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
                  onGoToVault={() => handleSelectNavigation('accounts_hub', 'sessions')}
                />
              )}

              {activeModule === 'health_protection' &&
                (currentSub.id === 'spambot'
                  ? renderAccountVault('spambot')
                  : currentSub.id === 'blacklist'
                  ? renderInfrastructure('blacklist')
                  : renderCommandCenter('health-map'))}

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
                      handleSelectNavigation('messaging', 'dm-campaigns');
                    } else {
                      handleSelectNavigation('adder', 'campaign-builder');
                    }
                  }}
                />
              )}

              {activeModule === 'adder' &&
                (currentSub.id === 'auto-join-leave'
                  ? renderGrowth('auto-join-leave')
                  : renderAdderEngine(currentSub.id))}

              {activeModule === 'messaging' && renderOutreach(currentSub.id)}

              {activeModule === 'publishing' &&
                (currentSub.id === 'scheduler'
                  ? renderInfrastructure('scheduler')
                  : renderGrowth('views-reactions'))}

              {activeModule === 'engagement' && renderGrowth('poll-voter')}

              {activeModule === 'creation_tools' &&
                (currentSub.id === 'converter'
                  ? renderAccountVault('converter')
                  : renderAdderEngine('group-cloner'))}

              {activeModule === 'campaign_orchestrator' && renderCommandCenter(currentSub.id)}

              {activeModule === 'inbox' && renderOutreach('unified-inbox')}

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

              {activeModule === 'platform' &&
                (currentSub.id === 'backup' || currentSub.id === 'system-settings' ? (
                  renderInfrastructure(currentSub.id)
                ) : (
                  <PlatformView
                    subModule={currentSub.id}
                    onChangeSubModule={setActiveSubModule}
                    currentWorkspaceId={state.currentWorkspaceId || getActiveWorkspaceId()}
                    onSwitchWorkspace={handleSwitchWorkspace}
                    operatorContext={state.operatorContext}
                    accounts={state.accounts}
                    accountFolders={state.accountFolders ?? []}
                    onRefreshState={refreshState}
                  />
                ))}
            </>
          )}
        </main>
      </div>

      <MobileBottomNav
        activeModule={activeModule}
        onSelectModule={handleSelectNavigation}
        onOpenMore={() => setMobileDrawerOpen(true)}
      />

      <OperatorAuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        operatorContext={state.operatorContext}
        onAuthChanged={refreshState}
      />
    </div>
  );
}
