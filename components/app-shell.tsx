'use client';

import Link from 'next/link';

import { useState } from 'react';
import { usePathname } from 'next/navigation';
import { signOut } from 'next-auth/react';
import { ActionPanel } from '@/components/action-panel';
import { Brand } from '@/components/brand';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ThemeToggle } from '@/components/theme-toggle';
import { cn } from '@/lib/utils';

/**
 * The RAVE app shell (ADR 0015, issue #19): a persistent left sidebar with
 * role-aware destinations and a slim top bar (brand, current user, sign-out)
 * wrapping every authenticated page. Active section is highlighted.
 *
 * Responsive: at md+ the sidebar is fixed alongside the content; below md it
 * collapses behind a hamburger in the top bar and slides in as an overlay
 * drawer, and the content goes full-width. Renders children bare on
 * unauthenticated screens (login/forbidden) and when there is no user.
 */

type ShellUser = {
  name?: string | null;
  email?: string | null;
  role: 'admin' | 'general_manager' | 'project_manager' | 'employee';
};

type NavItem = { label: string; href: string };

const PRIMARY_NAV: NavItem[] = [
  { label: 'Workspace', href: '/' },
  { label: 'Jobs', href: '/jobs' },
];

const ADMIN_NAV: NavItem[] = [
  { label: 'Staff', href: '/admin/users' },
  { label: 'Settings', href: '/admin/config' },
];

/** Bare-layout routes: the shell is suppressed so they fill the screen. */
const BARE_PREFIXES = ['/login', '/forbidden'];

function isActive(pathname: string, href: string): boolean {
  if (href === '/') return pathname === '/';
  return pathname === href || pathname.startsWith(`${href}/`);
}

function NavLink({
  item,
  pathname,
  onNavigate,
}: {
  item: NavItem;
  pathname: string;
  onNavigate?: () => void;
}) {
  const active = isActive(pathname, item.href);
  return (
    <Link
      href={item.href}
      onClick={onNavigate}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'flex items-center gap-2 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors',
        active
          ? 'bg-accent text-accent-foreground'
          : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground',
      )}
    >
      <span
        className={cn('h-4 w-0.5 rounded-full', active ? 'bg-brand' : 'bg-transparent')}
        aria-hidden
      />
      {item.label}
    </Link>
  );
}

/** The brand + nav list, shared by the desktop sidebar and the mobile drawer. */
function SidebarNav({
  role,
  pathname,
  onNavigate,
}: {
  role: ShellUser['role'];
  pathname: string;
  onNavigate?: () => void;
}) {
  return (
    <>
      <div className="px-5 py-5">
        <Link href="/" aria-label="RAVE home" onClick={onNavigate}>
          <Brand size="md" />
        </Link>
      </div>
      <nav className="flex flex-1 flex-col gap-1 px-3">
        {PRIMARY_NAV.map((item) => (
          <NavLink key={item.href} item={item} pathname={pathname} onNavigate={onNavigate} />
        ))}
        {role === 'admin' && (
          <div className="mt-6">
            <p className="px-3 pb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Admin
            </p>
            {ADMIN_NAV.map((item) => (
              <NavLink key={item.href} item={item} pathname={pathname} onNavigate={onNavigate} />
            ))}
          </div>
        )}
      </nav>
      <div className="p-3"><ActionPanel title="Quick guide"><p className="text-sm text-muted-foreground">Start in Workspace for work that needs your attention. Use Jobs to search for a client or request.</p><ol className="grid gap-5 text-sm"><li><strong>1. Open the job.</strong><p className="mt-1 text-muted-foreground">The progress tracker shows where it is. “Next action” explains what happens next and who is responsible.</p></li><li><strong>2. Choose a task.</strong><p className="mt-1 text-muted-foreground">Click a labeled task button. Small choices appear as cards; use search to find clients, staff, or equipment.</p></li><li><strong>3. Save your work.</strong><p className="mt-1 text-muted-foreground">Use the save button to apply your changes. Closing a window or pressing Escape does not submit it. Guided forms keep your entries when you go Back.</p></li></ol><div className="rounded-xl bg-muted p-4 text-sm"><strong>Projects</strong><p className="mt-1">Request → Assignment → Assessment → Worksheet → Four approvals → Client approval → Purchasing and work → Billing.</p></div><div className="rounded-xl bg-muted p-4 text-sm"><strong>Service and CIP</strong><p className="mt-1">Request coverage → Approval → Record hours and materials → Complete. CIP also tracks hours remaining in the allowance.</p></div></ActionPanel></div>
    </>
  );
}

function MenuIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
      <path d="M3 6h18M3 12h18M3 18h18" />
    </svg>
  );
}

export function AppFrame({ user, children }: { user: ShellUser | null; children: React.ReactNode }) {
  const pathname = usePathname() ?? '/';
  const [drawerOpen, setDrawerOpen] = useState(false);
  // No user, or a stale session whose user no longer resolves to a role
  // (e.g. the account was deleted/deactivated mid-session) → render bare.
  const bare =
    !user?.role || BARE_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));

  if (bare) return <>{children}</>;

  const roleLabel = user!.role.replace('_', ' ');

  return (
    <div className="flex min-h-screen">
      {/* Desktop sidebar */}
      <aside className="hidden w-52 shrink-0 flex-col border-r border-border bg-card md:flex">
        <SidebarNav role={user!.role} pathname={pathname} />
      </aside>

      {/* Mobile drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-40 md:hidden">
          <div className="absolute inset-0 bg-foreground/40" onClick={() => setDrawerOpen(false)} aria-hidden />
          <aside className="absolute left-0 top-0 flex h-full w-64 flex-col border-r border-border bg-card shadow-xl">
            <SidebarNav role={user!.role} pathname={pathname} onNavigate={() => setDrawerOpen(false)} />
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center gap-3 border-b border-border bg-card px-4 sm:px-6">
          <Button
            variant="ghost"
            size="icon"
            className="md:hidden"
            aria-label="Open navigation"
            onClick={() => setDrawerOpen(true)}
          >
            <MenuIcon />
          </Button>
          {/* Brand in the top bar on mobile (sidebar is hidden) */}
          <div className="md:hidden">
            <Brand size="sm" />
          </div>

          <div className="ml-auto flex items-center gap-2 sm:gap-3">
            <span className="hidden text-sm text-muted-foreground sm:inline">
              {user!.name ?? user!.email}
            </span>
            <Badge variant="brand" className="capitalize">
              {roleLabel}
            </Badge>
            <ThemeToggle />
            <Button variant="ghost" size="sm" onClick={() => signOut({ callbackUrl: '/login' })}>
              Sign out
            </Button>
          </div>
        </header>

        <div className="flex-1">{children}</div>
      </div>
    </div>
  );
}
