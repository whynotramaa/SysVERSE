import React, { useRef, useCallback } from 'react';
import ReactFlow, {
  Background,
  BackgroundVariant,
  Controls,
  ReactFlowProvider,
  useReactFlow,
  Connection,
  addEdge,
  NodeChange,
  EdgeChange,
} from 'reactflow';
import 'reactflow/dist/style.css';
import { nanoid } from 'nanoid';

import SystemNode from './nodes/SystemNode';
import { EmptySketch } from './brand/Illustrations';
import { NODE_TYPES_MAP } from '../constants/nodeTypes';
import { SystemNode as ISystemNode, SystemEdge, NodeType } from '../types';
import { useTheme } from '../hooks/useTheme';

// Register the custom system node type
const nodeTypes = {
  systemNode: SystemNode,
};

// Ink wires on paper (theme-aware)
const defaultEdgeOptions = {
  style: { stroke: 'rgb(var(--c-faint))', strokeWidth: 1.75 },
  type: 'smoothstep',
};

interface CanvasInnerProps {
  nodes: ISystemNode[];
  edges: SystemEdge[];
  onNodesChange: (changes: NodeChange[]) => void;
  onEdgesChange: (changes: EdgeChange[]) => void;
  setNodes: React.Dispatch<React.SetStateAction<ISystemNode[]>>;
  setEdges: React.Dispatch<React.SetStateAction<SystemEdge[]>>;
  setHasUnsavedChanges: (val: boolean) => void;
  onSelectNode: (node: ISystemNode | null) => void;
  onSelectEdge: (edgeId: string | null) => void;
  selectedNodeId: string | null;
}

const CanvasInner: React.FC<CanvasInnerProps> = ({
  nodes,
  edges,
  onNodesChange,
  onEdgesChange,
  setNodes,
  setEdges,
  setHasUnsavedChanges,
  onSelectNode,
  onSelectEdge,
  selectedNodeId,
}) => {
  const reactFlowWrapper = useRef<HTMLDivElement>(null);
  const { screenToFlowPosition } = useReactFlow();
  const { theme } = useTheme();
  const dotColor = theme === 'dark' ? '#2A332D' : '#CFC9B8';

  const handleDragOver = useCallback((event: React.DragEvent) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
  }, []);

  const handleDrop = useCallback(
    (event: React.DragEvent) => {
      event.preventDefault();

      const type = event.dataTransfer.getData('application/reactflow') as NodeType;

      if (!type || !NODE_TYPES_MAP[type]) {
        return;
      }

      const position = screenToFlowPosition({
        x: event.clientX,
        y: event.clientY,
      });

      const definition = NODE_TYPES_MAP[type];
      const shortId = nanoid(6);
      const nodeId = `${type}-${shortId}`;

      const newNode: ISystemNode = {
        id: nodeId,
        type: 'systemNode',
        position,
        data: {
          nodeType: type,
          label: `${definition.label} ${shortId}`,
          config: JSON.parse(JSON.stringify(definition.defaultConfig)),
        },
      };

      setNodes((nds) => nds.concat(newNode));
      setHasUnsavedChanges(true);
      onSelectNode(newNode);
      onSelectEdge(null);
    },
    [screenToFlowPosition, setNodes, setHasUnsavedChanges, onSelectNode, onSelectEdge]
  );

  const handleNodeClick = useCallback(
    (_event: React.MouseEvent, node: any) => {
      onSelectNode(node as ISystemNode);
      onSelectEdge(null);
    },
    [onSelectNode, onSelectEdge]
  );

  const handleEdgeClick = useCallback(
    (_event: React.MouseEvent, edge: any) => {
      onSelectEdge(edge.id);
      onSelectNode(null);
    },
    [onSelectEdge, onSelectNode]
  );

  const handlePaneClick = useCallback(() => {
    onSelectNode(null);
    onSelectEdge(null);
  }, [onSelectNode, onSelectEdge]);

  const handleNodesChange = useCallback(
    (changes: NodeChange[]) => {
      onNodesChange(changes);

      const deletedChange = changes.find(
        (c) => c.type === 'remove' && c.id === selectedNodeId
      );
      if (deletedChange) {
        onSelectNode(null);
      }

      const hasStructuralChanges = changes.some(
        (c) => c.type === 'remove' || c.type === 'add' || c.type === 'position'
      );
      if (hasStructuralChanges) {
        setHasUnsavedChanges(true);
      }
    },
    [onNodesChange, selectedNodeId, onSelectNode, setHasUnsavedChanges]
  );

  const handleEdgesChange = useCallback(
    (changes: EdgeChange[]) => {
      onEdgesChange(changes);
      if (changes.some((c) => c.type === 'remove' || c.type === 'add')) {
        setHasUnsavedChanges(true);
      }
    },
    [onEdgesChange, setHasUnsavedChanges]
  );

  const handleConnect = useCallback(
    (params: Connection) => {
      const newEdge: SystemEdge = {
        ...params,
        id: `edge-${nanoid(8)}`,
        data: {
          protocol: null,
          pattern: null,
          animated: false,
        },
      } as SystemEdge;

      setEdges((eds) => addEdge(newEdge, eds) as SystemEdge[]);
      setHasUnsavedChanges(true);
    },
    [setEdges, setHasUnsavedChanges]
  );

  return (
    <div
      ref={reactFlowWrapper}
      className="w-full h-full relative bg-paper"
      onDragOver={handleDragOver}
      onDrop={handleDrop}
    >
      <ReactFlow
        nodes={nodes}
        edges={edges}
        onNodesChange={handleNodesChange}
        onEdgesChange={handleEdgesChange}
        onConnect={handleConnect}
        onNodeClick={handleNodeClick}
        onEdgeClick={handleEdgeClick}
        onPaneClick={handlePaneClick}
        nodeTypes={nodeTypes}
        defaultEdgeOptions={defaultEdgeOptions}
        deleteKeyCode={['Backspace', 'Delete']}
        multiSelectionKeyCode="Shift"
        selectionOnDrag
        fitView
        className="font-sans"
      >
        <Background variant={BackgroundVariant.Dots} color={dotColor} gap={26} size={1.5} />
        <Controls showInteractive={false} />
      </ReactFlow>

      {/* Empty drafting-table state */}
      {nodes.length === 0 && (
        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none select-none z-10 text-ink">
          <EmptySketch className="w-64 h-auto opacity-80" />
          <p className="font-display text-2xl text-ink-soft mt-2">The board is blank.</p>
          <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-muted mt-3">
            Drag a component from the palette
          </p>
        </div>
      )}
    </div>
  );
};

interface CanvasProps extends Omit<CanvasInnerProps, 'onSelectNode' | 'onSelectEdge' | 'selectedNodeId'> {
  onSelectNode: (node: ISystemNode | null) => void;
  onSelectEdge: (edgeId: string | null) => void;
  selectedNodeId: string | null;
}

export const Canvas: React.FC<CanvasProps> = (props) => (
  <ReactFlowProvider>
    <CanvasInner {...props} />
  </ReactFlowProvider>
);

export default Canvas;
