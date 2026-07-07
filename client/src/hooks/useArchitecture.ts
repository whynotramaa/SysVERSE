import { useState, useEffect, useCallback } from 'react';
import { apiRequest } from '../lib/api';
import { SystemNode, SystemEdge, ArchitectureSummary, Architecture } from '../types';

export function useArchitecture() {
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [title, setTitle] = useState<string>('Untitled');
  const [nodes, setNodes] = useState<SystemNode[]>([]);
  const [edges, setEdges] = useState<SystemEdge[]>([]);
  
  const [savedArchitectures, setSavedArchitectures] = useState<ArchitectureSummary[]>([]);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState<boolean>(false);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);

  // Load the list of saved architectures
  const loadSavedList = useCallback(async () => {
    try {
      const data = await apiRequest<ArchitectureSummary[]>('/api/architectures');
      setSavedArchitectures(data);
    } catch (err) {
      console.error('Error loading architecture list:', err);
    }
  }, []);

  // Fetch the list on mount or if user changes
  useEffect(() => {
    loadSavedList();
  }, [loadSavedList]);

  // Handle title changes
  const updateTitle = (newTitle: string) => {
    setTitle(newTitle);
    setHasUnsavedChanges(true);
  };

  // Handle canvas modifications (nodes & edges)
  const updateNodesAndEdges = (newNodes: SystemNode[], newEdges: SystemEdge[]) => {
    setNodes(newNodes);
    setEdges(newEdges);
    setHasUnsavedChanges(true);
  };

  // Reset to clean canvas
  const createNew = () => {
    setCurrentId(null);
    setTitle('Untitled');
    setNodes([]);
    setEdges([]);
    setHasUnsavedChanges(false);
  };

  // Save the current canvas (POST if new, PUT if updating)
  const saveCurrent = async (currentTitle = title, currentNodes = nodes, currentEdges = edges) => {
    setIsSaving(true);
    setSaveMessage(null);
    try {
      let data: Architecture;
      if (currentId) {
        // Update existing
        data = await apiRequest<Architecture>(`/api/architectures/${currentId}`, {
          method: 'PUT',
          body: {
            title: currentTitle,
            nodes: currentNodes,
            edges: currentEdges,
          },
        });
      } else {
        // Create new
        data = await apiRequest<Architecture>('/api/architectures', {
          method: 'POST',
          body: {
            title: currentTitle,
            nodes: currentNodes,
            edges: currentEdges,
          },
        });
        setCurrentId(data._id);
      }
      setHasUnsavedChanges(false);
      
      // Show fade-in saved indicator
      setSaveMessage('Saved');
      setTimeout(() => {
        setSaveMessage(null);
      }, 3000);

      // Refresh list
      await loadSavedList();
      return data;
    } catch (err: any) {
      console.error('Error saving architecture:', err);
      alert(err.message || 'Error occurred while saving.');
    } finally {
      setIsSaving(false);
    }
  };

  // Load a single architecture
  const loadArchitecture = async (id: string) => {
    try {
      const data = await apiRequest<Architecture>(`/api/architectures/${id}`);
      setCurrentId(data._id);
      setTitle(data.title);
      setNodes(data.nodes || []);
      // Re-derive ReactFlow's top-level animated flag from persisted edge data
      setEdges((data.edges || []).map((e) => ({ ...e, animated: !!e.data?.animated })));
      setHasUnsavedChanges(false);
    } catch (err: any) {
      console.error('Error loading architecture:', err);
      alert(err.message || 'Error occurred while loading.');
    }
  };

  // Delete a saved architecture
  const deleteArchitecture = async (id: string) => {
    try {
      await apiRequest(`/api/architectures/${id}`, { method: 'DELETE' });
      await loadSavedList();
      if (currentId === id) {
        createNew();
      }
    } catch (err: any) {
      console.error('Error deleting architecture:', err);
      alert(err.message || 'Error occurred while deleting.');
    }
  };

  return {
    currentId,
    title,
    nodes,
    edges,
    savedArchitectures,
    hasUnsavedChanges,
    isSaving,
    saveMessage,
    updateTitle,
    updateNodesAndEdges,
    createNew,
    saveCurrent,
    loadArchitecture,
    deleteArchitecture,
    loadSavedList,
    setNodes,
    setEdges,
    setHasUnsavedChanges,
  };
}
