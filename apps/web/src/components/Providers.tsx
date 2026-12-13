'use client';
import { TooltipProvider, ConfirmProvider, Toaster } from '@kitionstage/tessera/ui';

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <TooltipProvider delayDuration={300}>
      <ConfirmProvider>{children}</ConfirmProvider>
      <Toaster />
    </TooltipProvider>
  );
}
