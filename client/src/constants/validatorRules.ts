import { SystemNode, SystemEdge } from '../types';

export interface ValidationError {
  id: string;
  type: 'error' | 'warning' | 'info';
  message: string;
  affectedNodeIds: string[];
}

export function validateArchitecture(
  nodes: SystemNode[],
  edges: SystemEdge[],
  globalRps: number
): ValidationError[] {
  const errors: ValidationError[] = [];

  const nodeMap = new Map<string, SystemNode>();
  nodes.forEach((n) => nodeMap.set(n.id, n));

  const incomingEdges = new Map<string, SystemEdge[]>();
  const outgoingEdges = new Map<string, SystemEdge[]>();

  nodes.forEach((node) => {
    incomingEdges.set(node.id, []);
    outgoingEdges.set(node.id, []);
  });

  edges.forEach((edge) => {
    if (incomingEdges.has(edge.target)) {
      incomingEdges.get(edge.target)!.push(edge);
    }
    if (outgoingEdges.has(edge.source)) {
      outgoingEdges.get(edge.source)!.push(edge);
    }
  });

  nodes.forEach((node) => {
    const config = node.data.config as any;
    if (!config) return;

    if (node.data.nodeType === 'service') {
      if (!config.autoscaling && (config.instanceCount || 1) === 1) {
        errors.push({
          id: `spof-service-${node.id}`,
          type: 'warning',
          message: `Single instance risk: "${node.data.label}" has no replica redundancy. Set instance count >= 2 or enable autoscaling.`,
          affectedNodeIds: [node.id],
        });
      }
    }

    if (node.data.nodeType === 'database') {
      if ((config.replicas || 0) === 0) {
        errors.push({
          id: `spof-db-${node.id}`,
          type: 'warning',
          message: `Database risk: "${node.data.label}" has 0 replicas. Server failure will cause downtime or data loss.`,
          affectedNodeIds: [node.id],
        });
      }
    }
  });

  edges.forEach((edge) => {
    const sourceNode = nodeMap.get(edge.source);
    const targetNode = nodeMap.get(edge.target);
    if (!sourceNode || !targetNode) return;

    const sourceIsClient = sourceNode.data.nodeType === 'client' || sourceNode.data.nodeType === 'cdn';
    const targetIsStorage =
      targetNode.data.nodeType === 'database' ||
      targetNode.data.nodeType === 'cache' ||
      targetNode.data.nodeType === 'object-storage';

    if (sourceIsClient && targetIsStorage) {
      errors.push({
        id: `direct-db-access-${edge.id}`,
        type: 'error',
        message: `Security flaw: Client/CDN is connecting directly to storage node "${targetNode.data.label}". Access must pass through a secure Service layer.`,
        affectedNodeIds: [sourceNode.id, targetNode.id],
      });
    }
  });

  const servicesDirectlyConnectedToClients: string[] = [];
  nodes.forEach((node) => {
    if (node.data.nodeType !== 'service') return;

    const inputs = incomingEdges.get(node.id) || [];
    const directClientConnection = inputs.some((edge) => {
      const srcNode = nodeMap.get(edge.source);
      return srcNode?.data.nodeType === 'client';
    });

    if (directClientConnection && globalRps > 100) {
      servicesDirectlyConnectedToClients.push(node.id);
    }
  });

  if (servicesDirectlyConnectedToClients.length > 0) {
    errors.push({
      id: 'missing-lb',
      type: 'warning',
      message: `Scalability Warning: High request volume (${globalRps} RPS) is routing from client directly to compute services. Consider adding a Load Balancer or API Gateway.`,
      affectedNodeIds: servicesDirectlyConnectedToClients,
    });
  }

  const databasesConnectedToBusyServices: string[] = [];
  nodes.forEach((node) => {
    if (node.data.nodeType !== 'database') return;

    const inputs = incomingEdges.get(node.id) || [];
    const hasServiceInput = inputs.some((edge) => {
      const srcNode = nodeMap.get(edge.source);
      return srcNode?.data.nodeType === 'service';
    });

    if (hasServiceInput && globalRps > 200) {
      let hasCache = false;

      inputs.forEach((edge) => {
        const serviceNode = nodeMap.get(edge.source);
        if (!serviceNode || serviceNode.data.nodeType !== 'service') return;

        const serviceOutputs = outgoingEdges.get(serviceNode.id) || [];
        const connectsToCache = serviceOutputs.some((e) => {
          const destNode = nodeMap.get(e.target);
          return destNode?.data.nodeType === 'cache';
        });

        if (connectsToCache) hasCache = true;
      });

      if (!hasCache) {
        databasesConnectedToBusyServices.push(node.id);
      }
    }
  });

  if (databasesConnectedToBusyServices.length > 0) {
    errors.push({
      id: 'missing-cache',
      type: 'info',
      message: `Performance tip: Highly requested databases are serving direct reads without caching. Consider putting a Cache node in front of them.`,
      affectedNodeIds: databasesConnectedToBusyServices,
    });
  }

  nodes.forEach((node) => {
    if (node.data.nodeType !== 'service') return;
    const config = node.data.config as any;
    if (!config?.autoscaling) return;

    const inputs = incomingEdges.get(node.id) || [];
    const hasLbInput = inputs.some((edge) => {
      const srcNode = nodeMap.get(edge.source);
      return srcNode?.data.nodeType === 'load-balancer';
    });

    if (!hasLbInput) {
      errors.push({
        id: `autoscaling-no-lb-${node.id}`,
        type: 'warning',
        message: `Autoscaling configuration: "${node.data.label}" is set to autoscale, but has no Load Balancer routing to it to spread traffic to new instances.`,
        affectedNodeIds: [node.id],
      });
    }
  });

  return errors;
}
