'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from '@kitionstage/tessera/ui';

export type ActionState = 'idle' | 'busy' | 'success' | 'error';

/**
 * Drives a button through idle, busy, success and error. The state is meant for
 * the button's `data-state` and `loading`, and the outcome is also announced as a toast.
 */
export function useAction(resetMs = 1600) {
  const [state, setState] = useState<ActionState>('idle');
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const run = useCallback(
    async <T,>(fn: () => Promise<T>, msg?: { success?: string; error?: string }): Promise<T | undefined> => {
      clearTimeout(timer.current);
      setState('busy');
      try {
        const out = await fn();
        setState('success');
        if (msg?.success) toast.success(msg.success);
        return out;
      } catch (e) {
        setState('error');
        toast.error(msg?.error ?? (e as Error).message);
        return undefined;
      } finally {
        timer.current = setTimeout(() => setState('idle'), resetMs);
      }
    },
    [resetMs],
  );

  return { state, busy: state === 'busy', run, props: { loading: state === 'busy', 'data-state': state === 'success' || state === 'error' ? state : undefined } as const };
}
