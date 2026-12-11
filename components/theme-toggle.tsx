'use client';

import { useSyncExternalStore } from 'react';
import { Button } from '@/components/ui/button';

/**
 * Light/dark theme toggle (issue #25, ADR 0015). Persists the choice to
 * localStorage and toggles the `dark` class on <html>. Default is light — we
 * don't follow the OS preference; the pre-paint script in the root layout
 * applies a saved 'dark' choice before paint to avoid a flash.
 */
export function ThemeToggle() {
  const dark = useSyncExternalStore(subscribe, () => document.documentElement.classList.contains('dark'), () => false);

  function toggle() {
    const next = !dark;
    document.documentElement.classList.toggle('dark', next);
    window.dispatchEvent(new Event('theme-change'));
    try {
      localStorage.setItem('theme', next ? 'dark' : 'light');
    } catch {
      /* ignore storage errors */
    }
  }

  return (
    <Button variant="ghost" size="icon" onClick={toggle} aria-label="Toggle dark mode" title="Toggle dark mode">
      {dark ? <SunIcon /> : <MoonIcon />}
    </Button>
  );
}

function MoonIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
    </svg>
  );
}

function SunIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
    </svg>
  );
}

function subscribe(onChange: () => void) {
  window.addEventListener('theme-change', onChange);
  return () => window.removeEventListener('theme-change', onChange);
}
