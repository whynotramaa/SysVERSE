import React, { useState, useCallback, useMemo } from 'react';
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
import EdgeInspector from './components/EdgeInspector';
import ValidationPanel from './components/ValidationPanel';
import { validateArchitecture } from './constants/validatorRules';
import { calculateArchitectureCost, computeEdgeMetrics } from './constants/pricing';
import { SystemNode, SystemEdge, EdgeProtocol, EdgePattern } from './types';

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
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);

  const [dau, setDau] = useState(10000);
  const [requestsPerUser, setRequestsPerUser] = useState(50);
  const [payloadSizeKB, setPayloadSizeKB] = useState(2);

  const [isSimulating, setIsSimulating] = useState(false);

  const selectedNode = nodes.find((n) => n.id === selectedNodeId) || null;
  const selectedEdge = edges.find((e) => e.id === selectedEdgeId) || null;

  const globalRps = useMemo(() => {
    return Math.round((dau * requestsPerUser) / 86400);
  }, [dau, requestsPerUser]);

  const costReport = useMemo(() => calculateArchitectureCost(nodes, edges), [nodes, edges]);

  const edgeMetricsMap = useMemo(() => computeEdgeMetrics(nodes, edges), [nodes, edges]);

  const monthlyCostEstimate = nodes.length > 0 ? costReport.grandTotal : null;

  const validationErrors = useMemo(() => {
    return validateArchitecture(nodes, edges, globalRps);
  }, [nodes, edges, globalRps]);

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

  const handleUpdateEdge = useCallback(
    (id: string, updates: { protocol?: EdgeProtocol | null; pattern?: EdgePattern | null; animated?: boolean }) => {
      setEdges((eds) =>
        eds.map((edge) => {
          if (edge.id === id) {
            const nextEdge = { ...edge, data: { ...edge.data! } };
            if (updates.protocol !== undefined) nextEdge.data!.protocol = updates.protocol;
            if (updates.pattern !== undefined) nextEdge.data!.pattern = updates.pattern;
            if (updates.animated !== undefined) {
              nextEdge.data!.animated = updates.animated;
              nextEdge.animated = updates.animated;
            }
            return nextEdge;
          }
          return edge;
        })
      );
      setHasUnsavedChanges(true);
    },
    [setEdges, setHasUnsavedChanges]
  );

  const handleSimulate = useCallback(() => {
    if (isSimulating || nodes.length === 0 || edges.length === 0) return;
    setIsSimulating(true);

    const clientNodeIds = nodes
      .filter((n) => n.data.nodeType === 'client')
      .map((n) => n.id);

    if (clientNodeIds.length === 0) {
      alert('Add a "Client" node as the entry point to simulate request flow.');
      setIsSimulating(false);
      return;
    }

    const edgesBySource = new Map<string, SystemEdge[]>();
    edges.forEach((edge) => {
      if (!edgesBySource.has(edge.source)) edgesBySource.set(edge.source, []);
      edgesBySource.get(edge.source)!.push(edge);
    });

    const orderedEdgeIds: string[] = [];
    const visited = new Set<string>();
    const queue = [...clientNodeIds];

    while (queue.length > 0) {
      const current = queue.shift()!;
      if (visited.has(current)) continue;
      visited.add(current);

      const outEdges = edgesBySource.get(current) || [];
      for (const edge of outEdges) {
        orderedEdgeIds.push(edge.id);
        if (!visited.has(edge.target)) {
          queue.push(edge.target);
        }
      }
    }

    if (orderedEdgeIds.length === 0) {
      alert('No connections found from Client nodes. Connect nodes to simulate flow.');
      setIsSimulating(false);
      return;
    }

    const originalAnimated = new Map<string, boolean>();
    const originalStyle = new Map<string, React.CSSProperties | undefined>();
    edges.forEach((e) => {
      originalAnimated.set(e.id, !!e.data?.animated);
      originalStyle.set(e.id, e.style);
    });

    setEdges((eds) =>
      eds.map((e) => ({ ...e, animated: false, data: { ...e.data!, animated: false } }))
    );

    let hopIndex = 0;
    const hopDelay = 800;

    const animateNextHop = () => {
      if (hopIndex >= orderedEdgeIds.length) {
        setTimeout(() => {
          setEdges((eds) =>
            eds.map((e) => {
              const wasAnimated = originalAnimated.get(e.id) || false;
              return { ...e, animated: wasAnimated, style: originalStyle.get(e.id), data: { ...e.data!, animated: wasAnimated } };
            })
          );
          setIsSimulating(false);
        }, 600);
        return;
      }

      const edgeId = orderedEdgeIds[hopIndex];
      setEdges((eds) =>
        eds.map((e) =>
          e.id === edgeId
            ? { ...e, animated: true, data: { ...e.data!, animated: true }, style: { stroke: '#22c55e', strokeWidth: 2.5 } }
            : e
        )
      );

      hopIndex++;
      setTimeout(animateNextHop, hopDelay);
    };

    setTimeout(animateNextHop, 300);
  }, [isSimulating, nodes, edges, setEdges]);

  const handleHighlightNodes = useCallback(
    (nodeIds: string[]) => {
      setNodes((nds) =>
        nds.map((n) => ({
          ...n,
          selected: nodeIds.includes(n.id),
        }))
      );
    },
    [setNodes]
  );

  const handleClearHighlight = useCallback(() => {
    setNodes((nds) =>
      nds.map((n) => ({
        ...n,
        selected: n.id === selectedNodeId,
      }))
    );
  }, [setNodes, selectedNodeId]);

  const handleNew = () => {
    if (hasUnsavedChanges) {
      const confirm = window.confirm(
        'You have unsaved changes. Are you sure you want to discard them and start a new canvas?'
      );
      if (!confirm) return;
    }
    setSelectedNodeId(null);
    setSelectedEdgeId(null);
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

  const rightPanel = selectedNode
    ? React.createElement(ConfigInspector, {
        selectedNode: selectedNode,
        onUpdateNode: handleUpdateNode,
        onClose: () => setSelectedNodeId(null)
      })
    : selectedEdge
    ? React.createElement(EdgeInspector, {
        selectedEdge: selectedEdge,
        metrics: edgeMetricsMap.get(selectedEdge.id) || null,
        onUpdateEdge: handleUpdateEdge,
        onClose: () => setSelectedEdgeId(null)
      })
    : null;

  return React.createElement(
    'div',
    { className: 'flex flex-col h-screen overflow-hidden bg-[#0a0a0a] text-[#e5e5e5]' },
    React.createElement(Toolbar, {
      title: title,
      onTitleChange: updateTitle,
      onSave: () => saveCurrent(title, nodes, edges),
      onNew: handleNew,
      onExport: handleExport,
      onSimulate: handleSimulate,
      isSaving: isSaving,
      isSimulating: isSimulating,
      saveMessage: saveMessage,
      hasUnsavedChanges: hasUnsavedChanges,
      monthlyCostEstimate: monthlyCostEstimate,
    }),
    React.createElement(
      'div',
      { className: 'flex flex-1 overflow-hidden min-h-0 relative' },
      React.createElement(Sidebar, {
        savedArchitectures: savedArchitectures,
        currentId: currentId,
        hasUnsavedChanges: hasUnsavedChanges,
        onLoadArchitecture: (id: string) => {
          setSelectedNodeId(null);
          setSelectedEdgeId(null);
          loadArchitecture(id);
        },
        onDeleteArchitecture: deleteArchitecture,
        costReport: costReport,
        dau: dau,
        requestsPerUser: requestsPerUser,
        payloadSizeKB: payloadSizeKB,
        onDauChange: setDau,
        onRequestsPerUserChange: setRequestsPerUser,
        onPayloadSizeKBChange: setPayloadSizeKB,
      }),
      React.createElement(
        'div',
        { className: 'flex-1 h-full min-w-0 relative' },
        React.createElement(Canvas, {
          nodes: nodes,
          edges: edges,
          onNodesChange: onNodesChange,
          onEdgesChange: onEdgesChange,
          setNodes: setNodes,
          setEdges: setEdges,
          setHasUnsavedChanges: setHasUnsavedChanges,
          selectedNodeId: selectedNodeId,
          onSelectNode: (node: SystemNode | null) => {
            setSelectedNodeId(node ? node.id : null);
            if (node) setSelectedEdgeId(null);
          },
          onSelectEdge: (edgeId: string | null) => {
            setSelectedEdgeId(edgeId);
            if (edgeId) setSelectedNodeId(null);
          }
        }),
        React.createElement(ValidationPanel, {
          errors: validationErrors,
          onHighlightNodes: handleHighlightNodes,
          onClearHighlight: handleClearHighlight,
        })
      ),
      rightPanel
    )
  );
};

export default App;
