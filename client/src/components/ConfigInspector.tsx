import React from 'react';
import { X } from 'phosphor-react';
import { SystemNode } from '../types';

interface ConfigInspectorProps {
  selectedNode: SystemNode | null;
  onUpdateNode: (id: string, updates: { label?: string; config?: any }) => void;
  onClose: () => void;
}

export const ConfigInspector: React.FC<ConfigInspectorProps> = ({
  selectedNode,
  onUpdateNode,
  onClose
}) => {
  if (!selectedNode) return null;

  const { id, data } = selectedNode;
  const { nodeType, label, config } = data;
  const cfg = config as any;

  const handleLabelChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    onUpdateNode(id, { label: e.target.value });
  };

  const handleConfigChange = (key: string, value: any) => {
    const updatedConfig = {
      ...cfg,
      [key]: value
    };
    onUpdateNode(id, { config: updatedConfig });
  };

  // Helper for text/number/boolean fields
  const renderField = (
    key: string,
    labelName: string,
    type: 'text' | 'number' | 'checkbox' | 'select',
    options?: { label: string; value: any }[]
  ) => {
    const val = cfg[key];

    return React.createElement(
      'div',
      { key: key, className: 'space-y-1.5' },
      React.createElement(
        'label',
        { className: 'block text-[10px] font-mono uppercase tracking-wider text-[#666666]' },
        labelName
      ),
      type === 'checkbox'
        ? React.createElement(
            'div',
            { className: 'flex items-center gap-2 mt-1' },
            React.createElement('input', {
              type: 'checkbox',
              checked: !!val,
              onChange: (e: React.ChangeEvent<HTMLInputElement>) => handleConfigChange(key, e.target.checked),
              className: 'w-4 h-4 bg-[#161616] border border-[#2a2a2a] rounded text-[#6366f1] focus:ring-0 focus:ring-offset-0 focus:outline-none'
            }),
            React.createElement('span', { className: 'text-xs text-[#e5e5e5] font-sans' }, 'Enabled')
          )
        : type === 'select' && options
        ? React.createElement(
            'select',
            {
              value: val || '',
              onChange: (e: React.ChangeEvent<HTMLSelectElement>) => handleConfigChange(key, e.target.value),
              className: 'w-full bg-[#161616] border border-[#2a2a2a] rounded px-2.5 py-1.5 text-xs text-[#e5e5e5] focus:outline-none focus:border-[#6366f1] font-sans'
            },
            options.map((opt) =>
              React.createElement('option', { key: opt.value, value: opt.value }, opt.label)
            )
          )
        : React.createElement('input', {
            type: type,
            value: val !== undefined ? val : '',
            onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
              handleConfigChange(key, type === 'number' ? parseFloat(e.target.value) || 0 : e.target.value),
            className: 'w-full bg-[#161616] border border-[#2a2a2a] rounded px-2.5 py-1.5 text-xs text-[#e5e5e5] focus:outline-none focus:border-[#6366f1] font-mono'
          })
    );
  };

  const renderConfigForm = () => {
    switch (nodeType) {
      case 'client':
        return [
          renderField('count', 'Concurrent Users', 'number'),
          renderField('protocol', 'Connection Protocol', 'select', [
            { label: 'HTTP (REST)', value: 'http' },
            { label: 'HTTPS (Secure)', value: 'https' },
            { label: 'WebSocket (ws)', value: 'ws' },
          ]),
        ];

      case 'cdn':
        return [
          renderField('provider', 'CDN Provider', 'select', [
            { label: 'Cloudflare', value: 'cloudflare' },
            { label: 'AWS CloudFront', value: 'cloudfront' },
            { label: 'Fastly', value: 'fastly' },
            { label: 'Custom', value: 'custom' },
          ]),
          renderField('cachePolicy', 'Cache Policy', 'select', [
            { label: 'Aggressive', value: 'aggressive' },
            { label: 'Moderate', value: 'moderate' },
            { label: 'None', value: 'none' },
          ]),
          // Multi-region input (represented as text separated by commas)
          React.createElement(
            'div',
            { key: 'regions', className: 'space-y-1.5' },
            React.createElement(
              'label',
              { className: 'block text-[10px] font-mono uppercase tracking-wider text-[#666666]' },
              'Regions (comma-separated)'
            ),
            React.createElement('input', {
              type: 'text',
              value: (cfg.regions || []).join(', '),
              onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
                handleConfigChange(
                  'regions',
                  e.target.value
                    .split(',')
                    .map((r: string) => r.trim())
                    .filter((r: string) => r !== '')
                ),
              placeholder: 'us-east, eu-west',
              className: 'w-full bg-[#161616] border border-[#2a2a2a] rounded px-2.5 py-1.5 text-xs text-[#e5e5e5] focus:outline-none focus:border-[#6366f1] font-sans'
            })
          ),
        ];

      case 'load-balancer':
        return [
          renderField('algorithm', 'Routing Algorithm', 'select', [
            { label: 'Round Robin', value: 'round-robin' },
            { label: 'Least Connections', value: 'least-conn' },
            { label: 'IP Hash', value: 'ip-hash' },
          ]),
          renderField('layer', 'Network Layer', 'select', [
            { label: 'Layer 4 (TCP)', value: 'L4' },
            { label: 'Layer 7 (HTTP)', value: 'L7' },
          ]),
          renderField('instanceCount', 'Nodes Behind LB', 'number'),
        ];

      case 'api-gateway':
        return [
          renderField('auth', 'Auth Mechanism', 'select', [
            { label: 'JWT Tokens', value: 'jwt' },
            { label: 'API Keys', value: 'api-key' },
            { label: 'OAuth 2.0', value: 'oauth' },
            { label: 'None (Public)', value: 'none' },
          ]),
          renderField('rateLimit', 'Rate Limit (req/sec)', 'number'),
          renderField('protocol', 'Downstream Protocol', 'select', [
            { label: 'HTTP / JSON', value: 'http' },
            { label: 'gRPC / Protobuf', value: 'grpc' },
            { label: 'GraphQL', value: 'graphql' },
          ]),
        ];

      case 'service':
        return [
          renderField('name', 'Service Endpoint', 'text'),
          renderField('language', 'Runtime Language', 'select', [
            { label: 'NodeJS (JS/TS)', value: 'node' },
            { label: 'Python', value: 'python' },
            { label: 'Go (Golang)', value: 'go' },
            { label: 'Java', value: 'java' },
            { label: 'Custom Binary', value: 'custom' },
          ]),
          renderField('instanceCount', 'Instance Count', 'number'),
          renderField('autoscaling', 'Autoscaling', 'checkbox'),
        ];

      case 'cache':
        return [
          renderField('engine', 'Cache Engine', 'select', [
            { label: 'Redis', value: 'redis' },
            { label: 'Memcached', value: 'memcached' },
            { label: 'Custom', value: 'custom' },
          ]),
          renderField('strategy', 'Caching Strategy', 'select', [
            { label: 'Cache Aside', value: 'cache-aside' },
            { label: 'Write Through', value: 'write-through' },
            { label: 'Write Back', value: 'write-back' },
          ]),
          renderField('ttl', 'Default TTL (seconds)', 'number'),
          renderField('sizeMb', 'Memory Allocation (MB)', 'number'),
        ];

      case 'database':
        return [
          renderField('engine', 'DB Engine', 'select', [
            { label: 'PostgreSQL', value: 'postgres' },
            { label: 'MySQL', value: 'mysql' },
            { label: 'MongoDB', value: 'mongo' },
            { label: 'Cassandra', value: 'cassandra' },
            { label: 'DynamoDB', value: 'dynamodb' },
          ]),
          renderField('type', 'Data Model Type', 'select', [
            { label: 'Relational (SQL)', value: 'relational' },
            { label: 'Document (NoSQL)', value: 'document' },
            { label: 'Wide-Column', value: 'wide-column' },
            { label: 'Key-Value', value: 'kv' },
          ]),
          renderField('shards', 'Database Shards', 'number'),
          renderField('replicas', 'Replica Count', 'number'),
          renderField('replicationMode', 'Replication Mode', 'select', [
            { label: 'Asynchronous', value: 'async' },
            { label: 'Synchronous', value: 'sync' },
          ]),
        ];

      case 'object-storage':
        return [
          renderField('provider', 'Cloud Provider', 'select', [
            { label: 'AWS S3', value: 's3' },
            { label: 'Google Cloud Storage', value: 'gcs' },
            { label: 'Cloudflare R2', value: 'r2' },
            { label: 'Custom / MinIO', value: 'custom' },
          ]),
          renderField('accessPattern', 'Access Pattern', 'select', [
            { label: 'Private (Internal)', value: 'private' },
            { label: 'Public Read', value: 'public' },
            { label: 'Signed URLs', value: 'signed-url' },
          ]),
          renderField('versioning', 'Enable Versioning', 'checkbox'),
        ];

      case 'queue':
        return [
          renderField('engine', 'Queue Engine', 'select', [
            { label: 'RabbitMQ', value: 'rabbitmq' },
            { label: 'Apache Kafka', value: 'kafka' },
            { label: 'AWS SQS', value: 'sqs' },
            { label: 'Custom Broker', value: 'custom' },
          ]),
          renderField('pattern', 'Messaging Pattern', 'select', [
            { label: 'Publish / Subscribe', value: 'pub-sub' },
            { label: 'Point-to-Point (Queue)', value: 'point-to-point' },
          ]),
          renderField('partitions', 'Partitions / Queues', 'number'),
          renderField('retentionHours', 'Retention (Hours)', 'number'),
        ];

      case 'worker':
        return [
          renderField('triggerType', 'Trigger / Event Type', 'select', [
            { label: 'Message Queue', value: 'queue' },
            { label: 'Cron Job', value: 'cron' },
            { label: 'Event Bridge', value: 'event' },
          ]),
          renderField('concurrency', 'Max Concurrency', 'number'),
          renderField('language', 'Worker Runtime', 'select', [
            { label: 'NodeJS', value: 'node' },
            { label: 'Python', value: 'python' },
            { label: 'Go (Golang)', value: 'go' },
            { label: 'Custom Binary', value: 'custom' },
          ]),
        ];

      default:
        return null;
    }
  };

  return React.createElement(
    'div',
    { className: 'w-[260px] bg-[#111111] border-l border-[#1f1f1f] flex flex-col h-full font-sans shrink-0 overflow-y-auto' },
    
    // Header
    React.createElement(
      'div',
      { className: 'flex items-center justify-between px-4 py-3 border-b border-[#1f1f1f]' },
      React.createElement(
        'div',
        null,
        React.createElement('h2', { className: 'text-xs font-semibold text-[#e5e5e5]' }, 'Configuration'),
        React.createElement('span', { className: 'text-[9px] font-mono text-[#666666]' }, id)
      ),
      React.createElement(
        'button',
        { onClick: onClose, className: 'text-[#666666] hover:text-[#e5e5e5] p-1 rounded hover:bg-[#161616] transition-colors' },
        React.createElement(X, { size: 14 })
      )
    ),

    // Form
    React.createElement(
      'div',
      { className: 'p-4 space-y-5' },
      
      // Node Label (Editable in inspector too)
      React.createElement(
        'div',
        { className: 'space-y-1.5' },
        React.createElement(
          'label',
          { className: 'block text-[10px] font-mono uppercase tracking-wider text-[#666666]' },
          'Display Name'
        ),
        React.createElement('input', {
          type: 'text',
          value: label,
          onChange: handleLabelChange,
          className: 'w-full bg-[#161616] border border-[#2a2a2a] rounded px-2.5 py-1.5 text-xs text-[#e5e5e5] focus:outline-none focus:border-[#6366f1] font-sans font-medium'
        })
      ),

      // Divider
      React.createElement('div', { className: 'w-full h-px bg-[#1f1f1f]' }),

      // Specific Node Config Form
      React.createElement('div', { className: 'space-y-4' }, renderConfigForm())
    )
  );
};

export default ConfigInspector;
