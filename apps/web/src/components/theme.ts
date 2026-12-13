'use client';
import { SKINS } from '@kitionstage/tessera/tokens';

export type Theme = 'light' | 'dark';
export function currentTheme(): Theme {
  return document.documentElement.dataset.colorScheme === 'dark' ? 'dark' : 'light';
}
/** Notifies when the colour scheme attribute changes, for useSyncExternalStore. */
export function subscribeTheme(cb: () => void) {
  const mo = new MutationObserver(cb);
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-color-scheme'] });
  return () => mo.disconnect();
}
export function applyTheme(t: Theme) {
  const skin = t === 'dark' ? SKINS.graphite : SKINS.paper;
  const root = document.documentElement;
  for (const [k, v] of Object.entries(skin.tokens)) if (!/^--kit-(font|primary)|^--kui-chart-1$/.test(k)) root.style.setProperty(k, v as string);
  root.dataset.colorScheme = skin.colorScheme;
  localStorage.setItem('syssim-theme', t);
}
