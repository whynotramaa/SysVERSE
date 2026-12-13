'use client';
import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { emptyDesign, type Design, type Writeup } from '@syssim/schema';
import { Button, MenuItem, TextInput, Alert, CommentsPanel, Modal, ModalContent, ModalHeader, ModalTitle, ModalBody, Select, Field, useConfirm, toast } from '@kitionstage/tessera/ui';
import { SendIcon, GitBranchIcon, Share2Icon, ClockIcon, FlagIcon, CodeIcon, TrashIcon } from '@kitionstage/tessera/icons/react';
import { diffDesigns, applyWriteup } from '@syssim/ydoc';
import { Editor, type EditorCtx } from '@/components/editor/Editor';
import { DesignMenu } from '@/components/DesignActions';
import { edit } from '@/lib/client/doc';
import type { ClientProblem } from '@/lib/types';

type Role = 'owner' | 'editor' | 'commenter' | 'viewer';

interface Props {
  id: string;
  title: string;
  role: Role;
  live: boolean;
  problem: ClientProblem | null;
  level: number;
  visibility: 'private' | 'unlisted' | 'public';
  linkRole: 'viewer' | 'commenter' | 'editor' | null;
  staticDesign: Design | null;
  staticWriteup: Writeup | null;
  me: { id: string; name: string } | null;
}

const api = async (url: string, init?: RequestInit & { json?: unknown }) => {
  const r = await fetch(url, { ...init, headers: { 'content-type': 'application/json' }, body: init?.json !== undefined ? JSON.stringify(init.json) : init?.body });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error ?? `Request failed (${r.status})`);
  return j;
};

export function DesignClient(p: Props) {
  const router = useRouter();
  const [title, setTitle] = useState(p.title);
  const [share, setShare] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const canEdit = p.role === 'owner' || p.role === 'editor';

  const mode = p.live ? ({ kind: 'live', designId: p.id } as const) : ({ kind: 'static', design: p.staticDesign ?? emptyDesign(), writeup: p.staticWriteup } as const);

  const submit = async (ctx: EditorCtx) => {
    if (!p.problem) return;
    setBusy('submit');
    setErr(null);
    try {
      const j = await api('/api/submissions', { method: 'POST', json: { problemSlug: p.problem.slug, level: p.level, design: ctx.design, writeup: ctx.writeup, designId: p.id } });
      router.push(`/submissions/${j.id}`);
    } catch (e) {
      setErr((e as Error).message);
      setBusy(null);
    }
  };

  const fork = async () => {
    setBusy('fork');
    try {
      const j = await api(`/api/designs/${p.id}/fork`, { method: 'POST' });
      router.push(`/d/${j.id}`);
    } catch (e) {
      setErr((e as Error).message);
      setBusy(null);
    }
  };

  return (
    <>
      <Editor
        mode={mode}
        problem={p.problem}
        level={p.level}
        readOnly={!canEdit}
        title={
          canEdit ? (
            <TextInput
              size="sm"
              aria-label="Design title"
              value={title}
              onCommit={(v: string) => {
                const t = v.trim().slice(0, 120) || 'Untitled design';
                setTitle(t);
                void api(`/api/designs/${p.id}`, { method: 'PATCH', json: { title: t } }).catch((e) => setErr(e.message));
              }}
              style={{ width: 280 }}
            />
          ) : (
            <span>{title}</span>
          )
        }
        tabs={[
          ...(p.live ? [{ key: 'comments', label: 'Comments', render: (ctx: EditorCtx) => <Comments designId={p.id} me={p.me} canComment={p.role !== 'viewer'} canModerate={p.role === 'owner'} ctx={ctx} /> }] : []),
          ...(p.live ? [{ key: 'versions', label: 'Versions', render: (ctx: EditorCtx) => <Versions designId={p.id} canEdit={canEdit} ctx={ctx} /> }] : []),
        ]}
        headerActions={(ctx) => (
          <>
            {err && <span className="ss-small ss-bad" role="alert">{err}</span>}
            <DesignMenu
              doc={ctx.doc}
              design={ctx.design}
              writeup={ctx.writeup}
              readOnly={ctx.readOnly}
              name={title}
              extra={
                <>
                  {p.me && <MenuItem icon={GitBranchIcon} label="Fork a copy" onSelect={fork} />}
                  <MenuItem icon={CodeIcon} label="Copy embed code" onSelect={() =>
                      navigator.clipboard
                        .writeText(`<iframe src="${location.origin}/embed/${p.id}" width="100%" height="560" style="border:0" loading="lazy"></iframe>`)
                        .then(() => toast.success('Embed code copied'), () => toast.error('Could not reach the clipboard'))
                    }
                  />
                  {p.me && p.role !== 'owner' && (
                    <MenuItem
                      icon={FlagIcon}
                      label="Report this design"
                      onSelect={async () => {
                        const reason = prompt('What is wrong with this design?');
                        if (!reason) return;
                        await api(`/api/designs/${p.id}/report`, { method: 'POST', json: { reason } }).then(
                          () => toast.success('Reported. An admin will look at it.'),
                          (e: Error) => toast.error(e.message),
                        );
                      }}
                    />
                  )}
                </>
              }
            />
            {p.role === 'owner' && (
              <Button size="sm" variant="secondary" onClick={() => setShare(true)} data-testid="share-button">
                <Share2Icon size={14} /> Share
              </Button>
            )}
            {!canEdit && p.me && (
              <Button size="sm" variant="secondary" onClick={fork} loading={busy === 'fork'}>
                <GitBranchIcon size={14} /> Fork
              </Button>
            )}
            {p.problem && canEdit && (
              <Button size="sm" variant="primary" onClick={() => submit(ctx)} loading={busy === 'submit'} disabled={!ctx.design.nodes.length} data-testid="submit">
                <SendIcon size={14} /> Submit
              </Button>
            )}
          </>
        )}
      />
      {p.role === 'owner' && <ShareDialog open={share} onOpenChange={setShare} designId={p.id} visibility={p.visibility} linkRole={p.linkRole} />}
    </>
  );
}

/* ------------------------------------------------------------------ */

interface CommentRow {
  id: string;
  anchorKind: string;
  anchorId: string | null;
  threadId: string | null;
  body: string;
  resolved: boolean;
  createdAt: string;
  authorId: string;
  author: string;
}

function Comments({ designId, me, canComment, canModerate, ctx }: { designId: string; me: { id: string; name: string } | null; canComment: boolean; canModerate: boolean; ctx: EditorCtx }) {
  const [rows, setRows] = useState<CommentRow[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [draft, setDraft] = useState<{ ids: string[]; label: string } | null>(null);
  const load = useCallback(() => api(`/api/designs/${designId}/comments`).then(setRows).catch(() => {}), [designId]);
  useEffect(() => {
    void load();
    const t = setInterval(load, 15_000);
    return () => clearInterval(t);
  }, [load]);

  const label = (kind: string, id: string | null) => (kind === 'node' ? (ctx.design.nodes.find((n) => n.id === id)?.label ?? 'deleted node') : kind === 'edge' ? 'connection' : 'Design');
  const threads = rows
    .filter((r) => !r.threadId)
    .map((root) => ({
      id: root.id,
      resolved: root.resolved,
      anchor: { ids: root.anchorId ? [root.anchorId] : [], label: label(root.anchorKind, root.anchorId) },
      comments: [root, ...rows.filter((r) => r.threadId === root.id)].map((c) => ({ id: c.id, author: c.authorId, name: c.author, body: c.body, created: c.createdAt })),
    }));
  const post = async (json: unknown) => {
    await api(`/api/designs/${designId}/comments`, { method: 'POST', json });
    await load();
  };
  const patch = async (json: unknown) => {
    await api(`/api/designs/${designId}/comments`, { method: 'PATCH', json });
    await load();
  };
  return (
    <div className="ss-comments" data-testid="comments">
      <CommentsPanel
        threads={threads}
        me={me?.id ?? null}
        canComment={canComment}
        selected={selected}
        onSelect={(id: string) => {
          setSelected(id);
          const t = threads.find((x) => x.id === id);
          if (t?.anchor.ids?.[0]) ctx.focusNode(t.anchor.ids[0]);
        }}
        onNew={() => {
          const node = ctx.design.nodes.find((n) => n.id === ctx.selection.nodes[0]);
          setDraft(node ? { ids: [node.id], label: node.label } : { ids: [], label: 'Design' });
        }}
        newThread={draft ? { ids: draft.ids, label: draft.label } : null}
        onCancelNew={() => setDraft(null)}
        onAdd={async (anchor: { ids?: readonly string[] }, body: string) => {
          const id = anchor.ids?.[0];
          await post({ body, anchorKind: id ? 'node' : 'design', anchorId: id ?? null });
          setDraft(null);
        }}
        onReply={(thread: string, body: string) => post({ body, threadId: thread })}
        onResolve={(thread: string, resolved: boolean) => patch({ commentId: thread, resolved })}
        onDelete={(_t: string, comment: string) => patch({ commentId: comment, delete: true })}
        canDelete={(c: { author: string }) => c.author === me?.id || canModerate}
        canEdit={() => false}
        isOrphaned={(t: { anchor: { ids?: readonly string[] } }) => !!t.anchor.ids?.[0] && !ctx.design.nodes.some((n) => n.id === t.anchor.ids![0])}
      />
    </div>
  );
}

/* ------------------------------------------------------------------ */

interface SnapRow {
  id: string;
  label: string | null;
  createdAt: string;
  author: string | null;
  nodes: number;
  edges: number;
}

function Versions({ designId, canEdit, ctx }: { designId: string; canEdit: boolean; ctx: EditorCtx }) {
  const [rows, setRows] = useState<SnapRow[] | null>(null);
  const [label, setLabel] = useState('');
  const [diff, setDiff] = useState<{ id: string; text: string } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const confirm = useConfirm();
  const load = useCallback(() => api(`/api/designs/${designId}/snapshots`).then(setRows).catch((e) => setErr(e.message)), [designId]);
  useEffect(() => void load(), [load]);

  const fetchSnap = (id: string) => api(`/api/designs/${designId}/snapshots/${id}`) as Promise<{ design: Design; writeup: Writeup | null }>;

  return (
    <div className="ss-inspector" data-testid="versions">
      {canEdit && (
        <form
          className="ss-row"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!label.trim()) return;
            await api(`/api/designs/${designId}/snapshots`, { method: 'POST', json: { label: label.trim(), design: ctx.design, writeup: ctx.writeup } }).catch((er) => setErr(er.message));
            setLabel('');
            void load();
          }}
        >
          <TextInput size="sm" aria-label="Checkpoint name" placeholder="Name a checkpoint" value={label} onChange={(e) => setLabel(e.target.value)} style={{ flex: 1 }} />
          <Button size="sm" type="submit" disabled={!label.trim()}>
            Save
          </Button>
        </form>
      )}
      <p className="ss-small ss-muted">Automatic versions are kept every 10 minutes while people edit, and at every submission.</p>
      {err && <Alert tone="danger" title={err} />}
      {rows?.length === 0 && <p className="ss-small ss-muted">No versions yet.</p>}
      <ul className="ss-versions">
        {rows?.map((s) => (
          <li key={s.id}>
            <div className="ss-row" style={{ justifyContent: 'space-between' }}>
              <div>
                <div style={{ fontWeight: 500 }}>
                  <ClockIcon size={12} /> {s.label ?? 'Auto-saved'}
                </div>
                <div className="ss-small ss-muted ss-num">
                  {new Date(s.createdAt).toLocaleString()} · {s.nodes} nodes · {s.author ?? 'system'}
                </div>
              </div>
              <div className="ss-row" style={{ ['--gap' as string]: '2px' }}>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={async () => {
                    const snap = await fetchSnap(s.id);
                    const d = diffDesigns(snap.design, ctx.design);
                    const parts = [d.added.length && `${d.added.length} nodes added`, d.removed.length && `${d.removed.length} removed`, d.changed.length && `${d.changed.length} changed`, d.edgesAdded + d.edgesRemoved && `${d.edgesAdded} connections added, ${d.edgesRemoved} removed`].filter(Boolean);
                    setDiff({ id: s.id, text: parts.length ? `Since this version: ${parts.join(', ')}.` : 'Same canvas as now.' });
                  }}
                >
                  Compare
                </Button>
                {canEdit && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={async () => {
                      if (!(await confirm({ title: 'Restore this version?', message: 'Everyone in the design sees the change. Undo brings back the current canvas.', confirmLabel: 'Restore' }))) return;
                      const snap = await fetchSnap(s.id);
                      edit.replace(ctx.doc, snap.design);
                      if (snap.writeup) applyWriteup(ctx.doc, snap.writeup, 'local-edit');
                      toast.success('Version restored', { description: 'Undo brings back what was there.' });
                    }}
                  >
                    Restore
                  </Button>
                )}
              </div>
            </div>
            {diff?.id === s.id && <p className="ss-small">{diff.text}</p>}
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ------------------------------------------------------------------ */

function ShareDialog({ open, onOpenChange, designId, visibility: v0, linkRole: l0 }: { open: boolean; onOpenChange: (o: boolean) => void; designId: string; visibility: Props['visibility']; linkRole: Props['linkRole'] }) {
  const [visibility, setVisibility] = useState(v0);
  const [linkRole, setLinkRole] = useState<string>(l0 ?? 'none');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('editor');
  const [members, setMembers] = useState<{ userId: string; name: string; handle: string; role: string }[]>([]);
  const [msg, setMsg] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const load = useCallback(() => api(`/api/designs/${designId}/members`).then((j) => setMembers(j.members)).catch(() => {}), [designId]);
  useEffect(() => {
    if (open) void load();
  }, [open, load]);
  const save = (json: unknown) => api(`/api/designs/${designId}`, { method: 'PATCH', json }).catch((e) => setMsg({ tone: 'danger', text: e.message }));
  return (
    <Modal open={open} onOpenChange={onOpenChange}>
      <ModalContent size="md">
        <ModalHeader>
          <ModalTitle>Share</ModalTitle>
        </ModalHeader>
        <ModalBody>
          <div className="ss-stack">
            <form
              className="ss-row"
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  await api(`/api/designs/${designId}/members`, { method: 'POST', json: { email, role } });
                  setMsg({ tone: 'success', text: `Invited ${email}.` });
                  setEmail('');
                  void load();
                } catch (er) {
                  setMsg({ tone: 'danger', text: (er as Error).message });
                }
              }}
            >
              <TextInput type="email" required placeholder="name@example.com" aria-label="Email to invite" value={email} onChange={(e) => setEmail(e.target.value)} style={{ flex: 1 }} data-testid="invite-email" />
              <Select aria-label="Role" value={role} onChange={(e) => setRole(e.target.value)}>
                <option value="editor">Can edit</option>
                <option value="commenter">Can comment</option>
                <option value="viewer">Can view</option>
              </Select>
              <Button type="submit" variant="primary" data-testid="invite-go">
                Invite
              </Button>
            </form>
            {msg && <Alert tone={msg.tone} title={msg.text} />}
            {members.length > 0 && (
              <ul className="ss-versions">
                {members.map((m) => (
                  <li key={m.userId} className="ss-row" style={{ justifyContent: 'space-between' }}>
                    <span>
                      {m.name} <span className="ss-muted ss-small">@{m.handle}</span>
                    </span>
                    <span className="ss-row" style={{ ['--gap' as string]: '4px' }}>
                      <Select size="sm" aria-label={`Role for ${m.name}`} value={m.role} onChange={(e) => api(`/api/designs/${designId}/members`, { method: 'PATCH', json: { userId: m.userId, role: e.target.value } }).then(load)}>
                        <option value="editor">Can edit</option>
                        <option value="commenter">Can comment</option>
                        <option value="viewer">Can view</option>
                      </Select>
                      <Button size="sm" variant="ghost" iconOnly aria-label={`Remove ${m.name}`} onClick={() => api(`/api/designs/${designId}/members`, { method: 'PATCH', json: { userId: m.userId } }).then(load)}>
                        <TrashIcon size={14} />
                      </Button>
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <Field label="Anyone with the link">
              {({ id }: { id: string }) => (
                <Select
                  id={id}
                  value={linkRole}
                  onChange={(e) => {
                    setLinkRole(e.target.value);
                    void save({ linkRole: e.target.value === 'none' ? null : e.target.value });
                  }}
                >
                  <option value="none">Has no access</option>
                  <option value="viewer">Can view</option>
                  <option value="commenter">Can comment</option>
                  <option value="editor">Can edit</option>
                </Select>
              )}
            </Field>
            <Field label="Visibility" hint="Public designs appear on your profile and can be embedded.">
              {({ id }: { id: string }) => (
                <Select
                  id={id}
                  value={visibility}
                  onChange={(e) => {
                    const v = e.target.value as Props['visibility'];
                    setVisibility(v);
                    void save({ visibility: v });
                  }}
                  data-testid="visibility"
                >
                  <option value="private">Private</option>
                  <option value="unlisted">Unlisted (link only, read only)</option>
                  <option value="public">Public</option>
                </Select>
              )}
            </Field>
            <div className="ss-row">
              <TextInput readOnly value={typeof location !== 'undefined' ? `${location.origin}/d/${designId}` : ''} aria-label="Link" style={{ flex: 1 }} />
              <Button onClick={() => navigator.clipboard.writeText(`${location.origin}/d/${designId}`)}>Copy link</Button>
            </div>
            <Link href={`/embed/${designId}`} className="ss-small" target="_blank">
              Preview the embed
            </Link>
          </div>
        </ModalBody>
      </ModalContent>
    </Modal>
  );
}
