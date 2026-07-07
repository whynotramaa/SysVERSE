import React, { useState } from 'react';
import { Trash } from 'phosphor-react';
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
  const [activeTab, setActiveTab] = useState<'components' | 'saved' | 'sre'>('components');

  const onDragStart = (event: React.DragEvent, nodeType: NodeType) => {
    event.dataTransfer.setData('application/reactflow', nodeType);
    event.dataTransfer.effectAllowed = 'move';
  };

  // Group node definitions by category
  const categories = {
    Frontend: NODE_TYPES_LIST.filter((n) => n.category === 'Frontend'),
    Network: NODE_TYPES_LIST.filter((n) => n.category === 'Network'),
    Compute: NODE_TYPES_LIST.filter((n) => n.category === 'Compute'),
    Storage: NODE_TYPES_LIST.filter((n) => n.category === 'Storage'),
    Async: NODE_TYPES_LIST.filter((n) => n.category === 'Async'),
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

  const renderTabButton = (tab: typeof activeTab, label: string) =>
    React.createElement(
      'button',
      {
        onClick: () => setActiveTab(tab),
        className: `flex-1 text-[10px] font-semibold tracking-wider uppercase transition-colors font-sans px-1 ${
          activeTab === tab
            ? 'text-[#6366f1] border-b border-[#6366f1] bg-[#161616]/30'
            : 'text-[#666666] hover:text-[#e5e5e5]'
        }`
      },
      label
    );

  return React.createElement(
    'aside',
    { className: 'w-[220px] bg-[#111111] border-r border-[#1f1f1f] flex flex-col h-full font-sans select-none shrink-0' },
    
    // Tab Headers (3 tabs)
    React.createElement(
      'div',
      { className: 'flex border-b border-[#1f1f1f] h-10 shrink-0' },
      renderTabButton('components', 'Nodes'),
      renderTabButton('saved', `Saved`),
      renderTabButton('sre', 'SRE')
    ),

    // Scrollable Sidebar Content
    React.createElement(
      'div',
      { className: 'flex-1 overflow-y-auto p-4 custom-scrollbar' },
      activeTab === 'components'
        ? // --- Tab 1: Components List ---
          React.createElement(
            'div',
            { className: 'space-y-6' },
            Object.entries(categories).map(([categoryName, items]) => {
              if (items.length === 0) return null;
              return React.createElement(
                'div',
                { key: categoryName, className: 'space-y-2' },
                React.createElement(
                  'h3',
                  { className: 'text-[10px] font-bold text-[#666666] uppercase tracking-wider font-mono' },
                  categoryName
                ),
                React.createElement(
                  'div',
                  { className: 'space-y-1.5' },
                  items.map((item) => {
                    const Icon = item.icon;
                    return React.createElement(
                      'div',
                      {
                        key: item.type,
                        draggable: true,
                        onDragStart: (e: React.DragEvent<HTMLDivElement>) => onDragStart(e, item.type),
                        className: 'flex items-center gap-3 bg-[#161616] border border-[#2a2a2a] hover:border-[#3a3a3a] rounded px-3 py-2 text-xs text-[#e5e5e5] cursor-grab active:cursor-grabbing transition-all font-sans'
                      },
                      React.createElement(Icon, { size: 16, className: 'text-[#6366f1] shrink-0' }),
                      React.createElement('span', { className: 'truncate font-medium' }, item.label)
                    );
                  })
                )
              );
            })
          )
        : activeTab === 'saved'
        ? // --- Tab 2: Saved Architectures List ---
          React.createElement(
            'div',
            { className: 'space-y-2' },
            savedArchitectures.length === 0
              ? React.createElement(
                  'div',
                  { className: 'text-xs text-[#333333] font-mono text-center py-8' },
                  'No saved designs yet.'
                )
              : savedArchitectures.map((arch) => {
                  const isActive = currentId === arch._id;
                  const dateStr = new Date(arch.updatedAt || arch.createdAt).toLocaleDateString(undefined, {
                    month: 'short',
                    day: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  });

                  return React.createElement(
                    'div',
                    {
                      key: arch._id,
                      className: `group/item flex items-center justify-between border rounded p-2.5 transition-all text-left ${
                        isActive
                          ? 'bg-[#161616] border-[#6366f1]'
                          : 'bg-[#161616]/40 border-[#1f1f1f] hover:border-[#2a2a2a]'
                      }`
                    },
                    React.createElement(
                      'button',
                      {
                        onClick: () => handleLoadClick(arch._id, arch.title),
                        className: 'flex-1 min-w-0 pr-2 text-left font-sans'
                      },
                      React.createElement(
                        'div',
                        { className: `text-xs font-semibold truncate ${isActive ? 'text-[#6366f1]' : 'text-[#e5e5e5]'}` },
                        arch.title
                      ),
                      React.createElement(
                        'div',
                        { className: 'text-[9px] text-[#666666] font-mono mt-0.5' },
                        dateStr
                      )
                    ),
                    React.createElement(
                      'button',
                      {
                        onClick: () => {
                          if (window.confirm(`Are you sure you want to delete "${arch.title}"?`)) {
                            onDeleteArchitecture(arch._id);
                          }
                        },
                        className: 'text-[#666666] hover:text-[#ef4444] p-1 rounded hover:bg-[#111111] opacity-0 group-hover/item:opacity-100 transition-all duration-150'
                      },
                      React.createElement(Trash, { size: 14 })
                    )
                  );
                })
          )
        : // --- Tab 3: SRE & Costs ---
          React.createElement(CostSreSidebar, {
            costReport: costReport,
            dau: dau,
            requestsPerUser: requestsPerUser,
            payloadSizeKB: payloadSizeKB,
            onDauChange: onDauChange,
            onRequestsPerUserChange: onRequestsPerUserChange,
            onPayloadSizeKBChange: onPayloadSizeKBChange,
          })
    )
  );
};

export default Sidebar;
