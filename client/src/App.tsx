import React, { useState, useCallback } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { applyNodeChanges, applyEdgeChanges, NodeChange, EdgeChange } from 'reactflow';

import { AuthProvider } from './hooks/useAuth';
import { useArchitecture } from './hooks/useArchitecture';
import { ProtectedRoute } from './components/auth/ProtectedRoute';
import LoginPage from './components/auth/LoginPage';
import RegisterPage from './components/auth/RegisterPage';
import Toolbar from './components/Toolbar';
import Sidebar from './components/Sidebar';
import Canvas from './components/Canvas';
import ConfigInspector from './components/ConfigInspector';
import { SystemNode, SystemEdge } from './types';

// App Wrapper holding routing
export const App: React.FC = () => {
  return React.createElement(
    BrowserRouter,
    null,
    React.createElement(
      AuthProvider,
      null,
      React.createElement(
        Routes,
        null,
        React.createElement(Route, { path: '/login', element: React.createElement(LoginPage, null) }),
        React.createElement(Route, { path: '/register', element: React.createElement(RegisterPage, null) }),
        React.createElement(
          Route,
          {
            path: '/canvas',
            element: React.createElement(
              ProtectedRoute,
              null,
              React.createElement(CanvasWorkspace, null)
            ),
          }
        ),
        React.createElement(Route, { path: '*', element: React.createElement(Navigate, { to: '/canvas', replace: true }) })
      )
    )
  );
};

// Main interactive design workspace component
const CanvasWorkspace: React.FC = () => {
  const {
    currentId,
    title,
    nodes,
    edges,
    savedArchitectures,
    hasUnsavedChanges,
    isSaving,
    saveMessage,
    updateTitle,
    createNew,
    saveCurrent,
    loadArchitecture,
    deleteArchitecture,
    setNodes,
    setEdges,
    setHasUnsavedChanges,
  } = useArchitecture();

  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);

  // Derive selected node state from nodes array
  const selectedNode = nodes.find((n) => n.id === selectedNodeId) || null;

  const onNodesChange = useCallback(
    (changes: NodeChange[]) => {
      setNodes((nds) => applyNodeChanges(changes, nds) as SystemNode[]);
    },
    [setNodes]
  );

  const onEdgesChange = useCallback(
    (changes: EdgeChange[]) => {
      setEdges((eds) => applyEdgeChanges(changes, eds) as SystemEdge[]);
    },
    [setEdges]
  );

  const handleUpdateNode = useCallback(
    (id: string, updates: { label?: string; config?: any }) => {
      setNodes((nds) =>
        nds.map((node) => {
          if (node.id === id) {
            const nextNode = { ...node, data: { ...node.data } };
            if (updates.label !== undefined) nextNode.data.label = updates.label;
            if (updates.config !== undefined) nextNode.data.config = updates.config;
            return nextNode;
          }
          return node;
        })
      );
      setHasUnsavedChanges(true);
    },
    [setNodes, setHasUnsavedChanges]
  );

  const handleNew = () => {
    if (hasUnsavedChanges) {
      const confirm = window.confirm(
        'You have unsaved changes. Are you sure you want to discard them and start a new canvas?'
      );
      if (!confirm) return;
    }
    setSelectedNodeId(null);
    createNew();
  };

  const handleExport = () => {
    const exportData = {
      meta: {
        title,
        exportedAt: new Date().toISOString(),
        nodeCount: nodes.length,
        edgeCount: edges.length,
      },
      nodes,
      edges,
    };

    const dataStr = 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(exportData, null, 2));
    const downloadAnchor = document.createElement('a');
    downloadAnchor.setAttribute('href', dataStr);

    const sanitizedTitle = title.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const dateStr = new Date().toISOString().split('T')[0];
    downloadAnchor.setAttribute('download', `${sanitizedTitle}-${dateStr}.json`);

    document.body.appendChild(downloadAnchor);
    downloadAnchor.click();
    downloadAnchor.remove();
  };

  return React.createElement(
    'div',
    { className: 'flex flex-col h-screen overflow-hidden bg-[#0a0a0a] text-[#e5e5e5]' },
    // Top Toolbar
    React.createElement(Toolbar, {
      title: title,
      onTitleChange: updateTitle,
      onSave: () => saveCurrent(title, nodes, edges),
      onNew: handleNew,
      onExport: handleExport,
      isSaving: isSaving,
      saveMessage: saveMessage,
      hasUnsavedChanges: hasUnsavedChanges
    }),
    
    // Workspace Area: Sidebar | Canvas | Inspector
    React.createElement(
      'div',
      { className: 'flex flex-1 overflow-hidden min-h-0' },
      React.createElement(Sidebar, {
        savedArchitectures: savedArchitectures,
        currentId: currentId,
        hasUnsavedChanges: hasUnsavedChanges,
        onLoadArchitecture: (id) => {
          setSelectedNodeId(null);
          loadArchitecture(id);
        },
        onDeleteArchitecture: deleteArchitecture
      }),
      React.createElement(
        'div',
        { className: 'flex-1 h-full min-w-0' },
        React.createElement(Canvas, {
          nodes: nodes,
          edges: edges,
          onNodesChange: onNodesChange,
          onEdgesChange: onEdgesChange,
          setNodes: setNodes,
          setEdges: setEdges,
          setHasUnsavedChanges: setHasUnsavedChanges,
          selectedNodeId: selectedNodeId,
          onSelectNode: (node) => setSelectedNodeId(node ? node.id : null)
        })
      ),
      React.createElement(ConfigInspector, {
        selectedNode: selectedNode,
        onUpdateNode: handleUpdateNode,
        onClose: () => setSelectedNodeId(null)
      })
    )
  );
};

export default App;
