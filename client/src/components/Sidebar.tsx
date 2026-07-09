import React, { useState } from 'react';
import { Trash, DotsSixVertical } from 'phosphor-react';
import { NODE_TYPES_LIST } from '../constants/nodeTypes';
import { ArchitectureSummary, NodeType } from '../types';
import { ArchitectureCostReport } from '../constants/pricing';
import CostSreSidebar from './CostSreSidebar';

interface SidebarProps {
  savedArchitectures: ArchitectureSummary[];
  currentId: string | null;
  hasUnsavedChanges: boolean;
  onLoadArchitecture: (id: string) => void;
  onDeleteArchitecture: (id: string) => void;
  costReport: ArchitectureCostReport;
  dau: number;
  requestsPerUser: number;
  payloadSizeKB: number;
  onDauChange: (val: number) => void;
  onRequestsPerUserChange: (val: number) => void;
  onPayloadSizeKBChange: (val: number) => void;
}

const TABS = [
  { id: 'components', label: 'Palette' },
  { id: 'saved', label: 'Drafts' },
  { id: 'sre', label: 'SRE' },
] as const;

type TabId = (typeof TABS)[number]['id'];

const CATEGORY_ORDER = ['Frontend', 'Network', 'Compute', 'Storage', 'Async'] as const;

export const Sidebar: React.FC<SidebarProps> = ({
  savedArchitectures,
  currentId,
  hasUnsavedChanges,
  onLoadArchitecture,
  onDeleteArchitecture,
  costReport,
  dau,
  requestsPerUser,
  payloadSizeKB,
  onDauChange,
  onRequestsPerUserChange,
  onPayloadSizeKBChange,
}) => {
  const [activeTab, setActiveTab] = useState<TabId>('components');

  const onDragStart = (event: React.DragEvent, nodeType: NodeType) => {
    event.dataTransfer.setData('application/reactflow', nodeType);
    event.dataTransfer.effectAllowed = 'move';
  };

  const handleLoadClick = (id: string, title: string) => {
    if (hasUnsavedChanges) {
      const confirm = window.confirm(
        `You have unsaved changes in your current design. Are you sure you want to load "${title}"?`
      );
      if (!confirm) return;
    }
    onLoadArchitecture(id);
  };

  const activeIndex = TABS.findIndex((t) => t.id === activeTab);

  return (
    <aside className="w-[248px] bg-panel border-r-2 border-ink/10 flex flex-col h-full select-none shrink-0">
      {/* Tabs with sliding indicator */}
      <div className="relative shrink-0 border-b-2 border-ink/10">
        <div className="flex h-11">
          {TABS.map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`flex-1 font-mono text-[10px] font-medium uppercase tracking-[0.16em] transition-colors duration-200 ${
                activeTab === tab.id ? 'text-ink' : 'text-muted hover:text-ink'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
        <span
          className="absolute bottom-[-2px] h-[2px] bg-accent transition-all duration-300 ease-out-expo"
          style={{ width: `${100 / TABS.length}%`, left: `${(activeIndex * 100) / TABS.length}%` }}
        />
      </div>

      <div className="flex-1 overflow-y-auto p-4 custom-scrollbar">
        {activeTab === 'components' ? (
          <div className="space-y-7">
            {CATEGORY_ORDER.map((categoryName, ci) => {
              const items = NODE_TYPES_LIST.filter((n) => n.category === categoryName);
              if (items.length === 0) return null;
              return (
                <div key={categoryName} className="space-y-2">
                  <h3 className="flex items-baseline gap-2 px-1">
                    <span className="font-display text-sm text-accent">
                      0{ci + 1}
                    </span>
                    <span className="font-mono text-[10px] font-medium text-muted uppercase tracking-[0.18em]">
                      {categoryName}
                    </span>
                  </h3>
                  <div className="space-y-2">
                    {items.map((item) => {
                      const Icon = item.icon;
                      return (
                        <div
                          key={item.type}
                          draggable
                          onDragStart={(e) => onDragStart(e, item.type)}
                          className="group flex items-center gap-2.5 bg-card border-2 border-ink/10 rounded-xl pl-1.5 pr-3 py-2 text-xs text-ink cursor-grab active:cursor-grabbing transition-all duration-200 ease-out-expo hover:border-ink hover:shadow-press-xs hover:-translate-y-0.5 active:translate-y-0 active:shadow-none"
                        >
                          <DotsSixVertical
                            size={13}
                            className="text-faint group-hover:text-muted transition-colors shrink-0"
                          />
                          <span className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-paper border border-line text-ink transition-colors duration-200 group-hover:bg-accent group-hover:text-paper group-hover:border-accent shrink-0">
                            <Icon size={15} />
                          </span>
                          <span className="truncate font-semibold">{item.label}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        ) : activeTab === 'saved' ? (
          <div className="space-y-2.5">
            {savedArchitectures.length === 0 ? (
              <div className="text-center py-12 px-2">
                <p className="font-display text-2xl text-faint mb-2">Nothing yet.</p>
                <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted leading-relaxed">
                  Saved drafts will
                  <br />
                  appear here
                </p>
              </div>
            ) : (
              savedArchitectures.map((arch) => {
                const isActive = currentId === arch._id;
                const dateStr = new Date(arch.updatedAt || arch.createdAt).toLocaleDateString(
                  undefined,
                  { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }
                );

                return (
                  <div
                    key={arch._id}
                    className={`group/item flex items-center justify-between border-2 rounded-xl p-3 transition-all duration-200 ease-out-expo ${
                      isActive
                        ? 'bg-card border-ink shadow-press-xs'
                        : 'bg-card/60 border-ink/10 hover:border-ink/40 hover:bg-card hover:-translate-y-0.5'
                    }`}
                  >
                    <button
                      onClick={() => handleLoadClick(arch._id, arch.title)}
                      className="flex-1 min-w-0 pr-2 text-left"
                    >
                      <div className="flex items-center gap-1.5">
                        {isActive && <span className="w-1.5 h-1.5 rounded-full bg-accent shrink-0" />}
                        <span className="text-xs font-bold truncate text-ink">{arch.title}</span>
                      </div>
                      <div className="font-mono text-[9px] text-muted mt-1 uppercase tracking-wider">
                        {dateStr}
                      </div>
                    </button>
                    <button
                      onClick={() => {
                        if (window.confirm(`Are you sure you want to delete "${arch.title}"?`)) {
                          onDeleteArchitecture(arch._id);
                        }
                      }}
                      className="text-muted hover:text-danger p-1.5 rounded-lg hover:bg-danger/10 opacity-0 group-hover/item:opacity-100 transition-all duration-150"
                      title="Delete draft"
                    >
                      <Trash size={14} />
                    </button>
                  </div>
                );
              })
            )}
          </div>
        ) : (
          <CostSreSidebar
            costReport={costReport}
            dau={dau}
            requestsPerUser={requestsPerUser}
            payloadSizeKB={payloadSizeKB}
            onDauChange={onDauChange}
            onRequestsPerUserChange={onRequestsPerUserChange}
            onPayloadSizeKBChange={onPayloadSizeKBChange}
          />
        )}
      </div>
    </aside>
  );
};

export default Sidebar;
