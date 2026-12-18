import React from 'react';
import { Menu, OctagonAlert, Play, ShieldAlert, Zap } from 'lucide-react';
import type { ExecutionMode } from '../types/omni';

interface TopCommandBarProps {
  moduleTitle: string;
  subModuleTitle: string;
  activeWorkers: number;
  maxWorkers: number;
  memoryMb: number | null;
  pingMs: number | null;
  executionMode: ExecutionMode;
  onChangeMode: (mode: ExecutionMode) => void;
  hasRunningTasks: boolean;
  killSwitchTriggered: boolean;
  onTriggerKillSwitch: () => void;
  onResumeAll: () => void;
  onOpenMobileMenu: () => void;
}

export const TopCommandBar: React.FC<TopCommandBarProps> = ({
  moduleTitle,
  subModuleTitle,
  activeWorkers,
  maxWorkers,
  memoryMb,
  pingMs,
  executionMode,
  onChangeMode,
  hasRunningTasks,
  killSwitchTriggered,
  onTriggerKillSwitch,
  onResumeAll,
  onOpenMobileMenu,
}) => {
  const pingLabel = pingMs !== null ? `${pingMs}ms` : '—';
  const memLabel = memoryMb !== null ? `${memoryMb}MB` : '—';

  return (
    <header className="sticky top-0 z-30 h-14 lg:h-16 bg-white/95 backdrop-blur-md border-b border-slate-200 px-3 sm:px-5 flex items-center justify-between gap-3">
      {/* Zone 1: Mobile Menu Trigger + Dynamic Breadcrumb */}
      <div className="flex items-center gap-2.5 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="فتح قائمة الوحدات"
          className="lg:hidden min-h-[44px] min-w-[44px] -mr-1.5 flex items-center justify-center rounded-lg text-slate-700 hover:bg-slate-100 transition-colors shrink-0"
        >
          <Menu className="w-5 h-5" />
        </button>

        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-900 truncate">
            <span className="truncate">{moduleTitle}</span>
            <span className="text-slate-400 font-normal hidden sm:inline">/</span>
            <span className="text-slate-600 font-medium truncate hidden sm:inline">{subModuleTitle}</span>
          </div>
          <div className="text-[11px] text-slate-500 flex items-center gap-2 truncate">
            <span>{hasRunningTasks ? 'المهام قيد التشغيل' : killSwitchTriggered ? 'وضع الإيقاف الطارئ' : 'وضع الاستعداد'}</span>
            <span aria-hidden="true" className="hidden md:inline">·</span>
            <span className="font-mono-tabular hidden md:inline">DC1-DC5: {pingLabel}</span>
          </div>
        </div>
      </div>

      {/* Zone 2: Telemetry Summary & Execution Mode Switch (Desktop & Tablet) */}
      <div className="hidden md:flex items-center gap-4 shrink-0">
        <div className="hidden xl:flex items-center gap-3 text-xs text-slate-600 border-e border-slate-200 pe-4">
          <span className="font-mono-tabular">Ping {pingLabel}</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono-tabular">
            الخيوط {activeWorkers}/{maxWorkers}
          </span>
          <span aria-hidden="true">·</span>
          <span className="font-mono-tabular">الذاكرة {memLabel}</span>
        </div>

        <div
          role="group"
          aria-label="وضع سرعة التشغيل"
          className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg"
        >
          {(
            [
              { id: 'conservative', label: 'آمن' },
              { id: 'balanced', label: 'متوازن' },
              { id: 'aggressive', label: 'سريع' },
            ] as const
          ).map((item) => {
            const active = executionMode === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onChangeMode(item.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Zone 3: Global Kill-Switch */}
      <div className="flex items-center gap-2 shrink-0">
        {killSwitchTriggered ? (
          <button
            type="button"
            onClick={onResumeAll}
            className="min-h-[40px] px-3.5 py-2 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
          >
            <Play className="w-3.5 h-3.5" />
            <span>استئناف العمليات</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={onTriggerKillSwitch}
            disabled={!hasRunningTasks}
            aria-label="زر الإيقاف الطارئ العام"
            className={`min-h-[40px] px-3.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
              hasRunningTasks
                ? 'bg-red-600 hover:bg-red-700 text-white shadow-sm'
                : 'bg-slate-100 text-slate-400 cursor-not-allowed'
            }`}
          >
            {hasRunningTasks ? <OctagonAlert className="w-4 h-4" /> : <ShieldAlert className="w-4 h-4" />}
            <span className="hidden sm:inline">إيقاف طارئ شامل</span>
            <span className="sm:hidden">إيقاف</span>
          </button>
        )}
      </div>
    </header>
  );
};
