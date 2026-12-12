'use client';
import { SKINS } from '@kitionstage/tessera/tokens';

export type Theme = 'light' | 'dark';
export function currentTheme(): Theme {
  return document.documentElement.dataset.colorScheme === 'dark' ? 'dark' : 'light';
}
export function applyTheme(t: Theme) {
  const skin = t === 'dark' ? SKINS.graphite : SKINS.paper;
  const root = document.documentElement;
  for (const [k, v] of Object.entries(skin.tokens)) if (!/^--kit-(font|primary)|^--kui-chart-1$/.test(k)) root.style.setProperty(k, v as string);
  root.dataset.colorScheme = skin.colorScheme;
  localStorage.setItem('syssim-theme', t);
}
