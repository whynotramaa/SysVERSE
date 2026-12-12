'use client';
import { TooltipProvider, ConfirmProvider } from '@kitionstage/tessera/ui';

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <TooltipProvider delayDuration={300}>
      <ConfirmProvider>{children}</ConfirmProvider>
    </TooltipProvider>
  );
}
