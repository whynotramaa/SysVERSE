'use client';
import { useRef, useState } from 'react';
import type * as Y from 'yjs';
import type { Design, Writeup } from '@syssim/schema';
import { MenuButton, MenuItem, MenuSeparator, Button, Modal, ModalContent, ModalHeader, ModalTitle, ModalBody, ModalFooter, Alert } from '@kitionstage/tessera/ui';
import { DownloadIcon, UploadIcon, FileTextIcon, EllipsisIcon } from '@kitionstage/tessera/icons/react';
import { download, exportJson, parseImport, toMermaid } from '@/lib/client/io';
import { edit } from '@/lib/client/doc';
import { applyWriteup } from '@syssim/ydoc';

/** Import, export and the overflow menu, shared by the sandbox and live designs. */
export function DesignMenu({ doc, design, writeup, readOnly, name, extra }: { doc: Y.Doc; design: Design; writeup: Writeup; readOnly: boolean; name: string; extra?: React.ReactNode }) {
  const [importing, setImporting] = useState(false);
  const [text, setText] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [warn, setWarn] = useState<string[]>([]);
  const file = useRef<HTMLInputElement>(null);
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'design';

  const doImport = () => {
    try {
      const r = parseImport(text);
      edit.replace(doc, r.design);
      if (r.writeup) applyWriteup(doc, r.writeup, 'local-edit');
      setWarn(r.warnings);
      if (!r.warnings.length) setImporting(false);
      setErr(null);
    } catch (e) {
      setErr((e as Error).message);
    }
  };

  return (
    <>
      <MenuButton
        label="More"
        align="end"
        trigger={({ toggle, open }) => (
          <Button size="sm" variant="ghost" iconOnly onClick={toggle} aria-expanded={open} aria-label="More actions" data-testid="design-menu">
            <EllipsisIcon size={16} />
          </Button>
        )}
      >
        <MenuItem icon={DownloadIcon} label="Export JSON" onSelect={() => download(`${slug}.syssim.json`, exportJson(design, writeup))} />
        <MenuItem icon={FileTextIcon} label="Export Mermaid" onSelect={() => download(`${slug}.mmd`, toMermaid(design), 'text/plain')} />
        {!readOnly && (
          <>
            <MenuSeparator />
            <MenuItem icon={UploadIcon} label="Import JSON or Mermaid…" onSelect={() => setImporting(true)} />
          </>
        )}
        {extra}
      </MenuButton>
      <Modal open={importing} onOpenChange={setImporting}>
        <ModalContent size="lg">
        <ModalHeader>
          <ModalTitle>Import a design</ModalTitle>
        </ModalHeader>
        <ModalBody>
          <div className="ss-stack">
            <p className="ss-small ss-muted">
              Paste a SysSim JSON export or a Mermaid flowchart (<code>Client --&gt; LB --&gt; API --&gt; DB[(Postgres)]</code>). Kinds are guessed from labels; check them in the inspector. This replaces the canvas, and Undo brings it back.
            </p>
            <textarea className="ss-textarea" rows={10} value={text} onChange={(e) => setText(e.target.value)} placeholder="flowchart LR" data-testid="import-text" />
            <input
              ref={file}
              type="file"
              accept=".json,.mmd,.txt,application/json,text/plain"
              hidden
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (f) setText(await f.text());
              }}
            />
            {err && <Alert tone="danger" title={err} />}
            {warn.length > 0 && <Alert tone="warning" title="Imported with warnings" description={warn.slice(0, 5).join(' · ')} />}
          </div>
        </ModalBody>
        <ModalFooter>
          <Button variant="ghost" onClick={() => file.current?.click()}>
            Choose file
          </Button>
          <Button variant="primary" onClick={doImport} disabled={!text.trim()} data-testid="import-go">
            Replace canvas
          </Button>
        </ModalFooter>
        </ModalContent>
      </Modal>
    </>
  );
}
