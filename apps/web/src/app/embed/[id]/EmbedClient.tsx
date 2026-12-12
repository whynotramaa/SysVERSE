'use client';
import { emptyDesign, type Design, type Writeup } from '@syssim/schema';
import { Editor } from '@/components/editor/Editor';
import type { ClientProblem } from '@/lib/types';

interface Props {
  id: string;
  title: string;
  problem: ClientProblem | null;
  level: number;
  staticDesign: Design | null;
  staticWriteup: Writeup | null;
}

export function EmbedClient(p: Props) {
  return (
    <div style={{ height: '100vh' }}>
      <style>{'.ss-topbar{display:none}'}</style>
      <Editor
        mode={{ kind: 'static', design: p.staticDesign ?? emptyDesign(), writeup: p.staticWriteup }}
        problem={p.problem}
        level={p.level}
        readOnly
        compact
        title={<span>{p.title}</span>}
        headerActions={() => (
          <a href={`/d/${p.id}`} target="_blank" rel="noreferrer" className="ss-small">
            Open in SysSim
          </a>
        )}
      />
    </div>
  );
}
