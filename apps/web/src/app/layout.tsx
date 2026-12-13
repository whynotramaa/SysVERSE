import type { Metadata, Viewport } from 'next';
import { SKINS } from '@kitionstage/tessera/tokens';
import './globals.css';
import { TopBar } from '@/components/TopBar';
import { Providers } from '@/components/Providers';
import { getUser } from '@/lib/server/auth';

export const metadata: Metadata = {
  title: { default: 'SysSim', template: '%s · SysSim' },
  description: 'Practice system design against a simulator: build an architecture, run real traffic and failures through it, and get graded on what actually happens.',
};
export const viewport: Viewport = { width: 'device-width', initialScale: 1 };

// Applies the saved skin before first paint so dark mode doesn't flash.
const themeScript = `try{var t=localStorage.getItem('syssim-theme');if(t==='dark'||(!t&&matchMedia('(prefers-color-scheme: dark)').matches)){var s=document.documentElement;s.dataset.colorScheme='dark';var v=${JSON.stringify(Object.fromEntries(Object.entries(SKINS.graphite.tokens).filter(([k]) => !/^--kit-(font|primary)|^--kui-chart-1$/.test(k))))};for(var k in v)s.style.setProperty(k,v[k])}}catch(e){}`;

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const user = await getUser().catch(() => null);
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>
        <Providers>
          <TopBar user={user ? { id: user.id, name: user.name, handle: user.handle, avatarUrl: user.avatarUrl, isAdmin: user.isAdmin, planId: user.planId } : null} />
          {children}
        </Providers>
      </body>
    </html>
  );
}
