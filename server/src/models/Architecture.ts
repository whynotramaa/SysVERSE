import { Schema, model, Document } from 'mongoose';

export interface IArchitecture extends Document {
  userId: Schema.Types.ObjectId;
  title: string;
  nodes: Array<{
    id: string;
    type: string;
    position: { x: number; y: number };
    data: {
      nodeType: string;
      label: string;
      config: any;
    };
  }>;
  edges: Array<{
    id: string;
    source: string;
    target: string;
    sourceHandle: string | null;
    targetHandle: string | null;
    animated?: boolean;
    data?: {
      protocol: any;
      pattern: any;
      animated: boolean;
    };
  }>;
  createdAt: Date;
  updatedAt: Date;
}

const nodeSchema = new Schema({
  id: { type: String, required: true },
  type: { type: String, required: true, default: 'systemNode' },
  position: {
    x: { type: Number, required: true },
    y: { type: Number, required: true }
  },
  data: {
    nodeType: { type: String, required: true },
    label: { type: String, required: true },
    config: { type: Schema.Types.Mixed, required: true }
  }
}, { _id: false });

const edgeSchema = new Schema({
  id: { type: String, required: true },
  source: { type: String, required: true },
  target: { type: String, required: true },
  sourceHandle: { type: String, default: null },
  targetHandle: { type: String, default: null },
  animated: { type: Boolean, default: false },
  data: {
    protocol: { type: Schema.Types.Mixed, default: null },
    pattern: { type: Schema.Types.Mixed, default: null },
    animated: { type: Boolean, default: false }
  }
}, { _id: false });

const architectureSchema = new Schema<IArchitecture>({
  userId: {
    type: Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true,
  },
  title: {
    type: String,
    required: true,
    default: 'Untitled',
  },
  nodes: {
    type: [nodeSchema],
    default: [],
  },
  edges: {
    type: [edgeSchema],
    default: [],
  }
}, {
  timestamps: true,
});

export const Architecture = model<IArchitecture>('Architecture', architectureSchema);
