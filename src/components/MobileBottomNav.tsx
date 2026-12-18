import React from 'react';
import { Activity, Globe2, LayoutGrid, ShieldCheck, UserPlus } from 'lucide-react';
import type { ModuleId } from '../types/omni';

interface MobileBottomNavProps {
  activeModule: ModuleId;
  onSelectModule: (moduleId: ModuleId, defaultSubId: string) => void;
  onOpenMore: () => void;
}

export const MobileBottomNav: React.FC<MobileBottomNavProps> = ({
  activeModule,
  onSelectModule,
  onOpenMore,
}) => {
  const items: Array<{
    id: ModuleId | 'more';
    subId: string;
    label: string;
    icon: React.ReactNode;
  }> = [
    { id: 'command', subId: 'overview', label: 'القيادة', icon: <Activity className="w-5 h-5" /> },
    { id: 'vault', subId: 'sessions', label: 'الحسابات', icon: <ShieldCheck className="w-5 h-5" /> },
    { id: 'scraper', subId: 'members-chat', label: 'السحب', icon: <Globe2 className="w-5 h-5" /> },
    { id: 'adder', subId: 'campaign-builder', label: 'الإضافة', icon: <UserPlus className="w-5 h-5" /> },
    { id: 'more', subId: '', label: 'الوحدات', icon: <LayoutGrid className="w-5 h-5" /> },
  ];

  return (
    <nav
      aria-label="التنقل السريع للهاتف"
      className="lg:hidden fixed bottom-0 left-0 right-0 z-30 h-14 bg-white/95 backdrop-blur-md border-t border-slate-200 grid grid-cols-5 items-center"
    >
      {items.map((item) => {
        const isActive = item.id !== 'more' && activeModule === item.id;
        return (
          <button
            key={item.label}
            type="button"
            onClick={() => {
              if (item.id === 'more') {
                onOpenMore();
              } else {
                onSelectModule(item.id, item.subId);
              }
            }}
            className={`min-h-[44px] h-full flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors ${
              isActive ? 'text-sky-700 font-semibold' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {item.icon}
            <span className="truncate max-w-full px-1">{item.label}</span>
          </button>
        );
      })}
    </nav>
  );
};
