'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { IconButton, MenuButton, MenuItem, MenuSeparator, Avatar, Button } from '@kitionstage/tessera/ui';
import { MoonIcon, SunIcon, NetworkIcon, LogOutIcon, SettingsIcon, CircleUserRoundIcon, ShieldCheckIcon, FolderIcon, ClipboardCheckIcon } from '@kitionstage/tessera/icons/react';
import { applyTheme, currentTheme, type Theme } from './theme';

export interface TopBarUser {
  name: string;
  handle: string;
  avatarUrl: string | null;
  isAdmin: boolean;
  planId: string;
}

const NAV = [
  { href: '/problems', label: 'Problems' },
  { href: '/learn', label: 'Learn' },
  { href: '/sandbox', label: 'Sandbox' },
  { href: '/rooms', label: 'Rooms' },
];

export function TopBar({ user }: { user: TopBarUser | null }) {
  const path = usePathname();
  const [theme, setTheme] = useState<Theme>('light');
  useEffect(() => setTheme(currentTheme()), []);
  if (path.startsWith('/embed')) return null;
  return (
    <header className="ss-topbar">
      <Link href="/" className="ss-brand" aria-label="SysSim home">
        <span className="ss-brand-mark" aria-hidden>
          <NetworkIcon size={14} />
        </span>
        SysSim
      </Link>
      <nav className="ss-nav ss-row" style={{ gap: 2 }} aria-label="Main">
        {NAV.map((n) => (
          <Link key={n.href} href={n.href} aria-current={path.startsWith(n.href) ? 'page' : undefined}>
            {n.label}
          </Link>
        ))}
      </nav>
      <div className="ss-spacer" />
      <IconButton
        icon={theme === 'dark' ? SunIcon : MoonIcon}
        label={theme === 'dark' ? 'Light theme' : 'Dark theme'}
        onClick={() => {
          const t = theme === 'dark' ? 'light' : 'dark';
          applyTheme(t);
          setTheme(t);
        }}
      />
      {user ? (
        <MenuButton
          label="Account"
          align="end"
          trigger={({ toggle, open }) => (
            <button onClick={toggle} aria-expanded={open} aria-label="Account menu" style={{ background: 'none', border: 0, padding: 2, cursor: 'pointer', borderRadius: 999 }}>
              <Avatar name={user.name} src={user.avatarUrl ?? undefined} size={28} />
            </button>
          )}
        >
          <MenuItem icon={FolderIcon} label="Your designs" onSelect={() => (location.href = '/designs')} />
          <MenuItem icon={ClipboardCheckIcon} label="Submissions" onSelect={() => (location.href = '/submissions')} />
          <MenuItem icon={CircleUserRoundIcon} label="Profile" onSelect={() => (location.href = `/u/${user.handle}`)} />
          <MenuItem icon={SettingsIcon} label="Settings and plan" onSelect={() => (location.href = '/settings')} />
          {user.isAdmin && <MenuItem icon={ShieldCheckIcon} label="Admin" onSelect={() => (location.href = '/admin')} />}
          <MenuSeparator />
          <MenuItem
            icon={LogOutIcon}
            label="Sign out"
            onSelect={async () => {
              await fetch('/api/auth/logout', { method: 'POST' });
              location.href = '/';
            }}
          />
        </MenuButton>
      ) : (
        <Link href={`/login?next=${encodeURIComponent(path)}`}>
          <Button variant="primary" size="sm">
            Sign in
          </Button>
        </Link>
      )}
    </header>
  );
}
