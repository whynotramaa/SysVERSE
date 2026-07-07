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
import { NODE_TYPES_MAP } from '../constants/nodeTypes';
import { SystemNode as ISystemNode, SystemEdge, NodeType } from '../types';

// Register the custom system node type
const nodeTypes = {
  systemNode: SystemNode,
};

// Edge configuration matching the design specs
const defaultEdgeOptions = {
  style: { stroke: '#2a2a2a', strokeWidth: 1.5 },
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

  const handleDragOver = useCallback((event: React.DragEvent) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
  }, []);

  const handleDrop = useCallback(
    (event: React.DragEvent) => {
      event.preventDefault();

      const type = event.dataTransfer.getData('application/reactflow') as NodeType;

      // check if the dropped element is valid
      if (!type || !NODE_TYPES_MAP[type]) {
        return;
      }

      // Get drop position relative to canvas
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
      // Select the newly dropped node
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

  // Handle deletions via Delete/Backspace
  const handleNodesChange = useCallback(
    (changes: NodeChange[]) => {
      onNodesChange(changes);
      
      // If the currently selected node is deleted, deselect it
      const deletedChange = changes.find(
        (c) => c.type === 'remove' && c.id === selectedNodeId
      );
      if (deletedChange) {
        onSelectNode(null);
      }
      
      // Check if changes contain structural edits (remove or add) to mark as unsaved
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
      // Create new edge with default shape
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

  return React.createElement(
    'div',
    {
      ref: reactFlowWrapper,
      className: 'w-full h-full relative bg-[#0a0a0a]',
      onDragOver: handleDragOver,
      onDrop: handleDrop,
    },
    React.createElement(
      ReactFlow,
      {
        nodes: nodes,
        edges: edges,
        onNodesChange: handleNodesChange,
        onEdgesChange: handleEdgesChange,
        onConnect: handleConnect,
        onNodeClick: handleNodeClick,
        onEdgeClick: handleEdgeClick,
        onPaneClick: handlePaneClick,
        nodeTypes: nodeTypes,
        defaultEdgeOptions: defaultEdgeOptions,
        deleteKeyCode: ['Backspace', 'Delete'],
        multiSelectionKeyCode: 'Shift',
        selectionOnDrag: true,
        fitView: true,
        className: 'font-sans',
      },
      React.createElement(Background, {
        variant: BackgroundVariant.Dots,
        color: '#161616',
        gap: 24,
        size: 1.5,
      }),
      React.createElement(Controls, {
        showInteractive: false,
        className: '!bg-[#111111] !border-[#1f1f1f] !fill-[#666666] [&_button]:!border-b [&_button]:!border-[#1f1f1f] hover:[&_button]:!bg-[#161616] [&_svg]:!fill-[#e5e5e5]'
      })
    ),
    
    // Ghost overlay for empty canvas
    nodes.length === 0 && React.createElement(
      'div',
      { className: 'absolute inset-0 flex items-center justify-center pointer-events-none select-none z-10' },
      React.createElement(
        'span',
        { className: 'text-sm font-mono text-[#333333] tracking-wide' },
        'Drag a component to start'
      )
    )
  );
};

interface CanvasProps extends Omit<CanvasInnerProps, 'onSelectNode' | 'onSelectEdge' | 'selectedNodeId'> {
  onSelectNode: (node: ISystemNode | null) => void;
  onSelectEdge: (edgeId: string | null) => void;
  selectedNodeId: string | null;
}

export const Canvas: React.FC<CanvasProps> = (props) => {
  return React.createElement(
    ReactFlowProvider,
    null,
    React.createElement(CanvasInner, props)
  );
};

export default Canvas;
