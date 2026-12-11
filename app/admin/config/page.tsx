
import Link from 'next/link';
import { auth } from '@/lib/auth';
import { redirect } from 'next/navigation';

const SECTIONS = [
  { href: '/admin/config/approvals', title: 'Approval chain', blurb: 'Link Oscar, Ricardo, Tim, and Ganim to their reviewer accounts, in that fixed order.' },
  {
    href: '/admin/config/client-categories',
    title: 'Client Categories',
    blurb: 'Organize clients and set defaults for new billable or non-billable work.',
  },
  {
    href: '/admin/config/project-types',
    title: 'Project Categories',
    blurb: 'Group work by service, such as MATV, conference rooms, or digital signage.',
  },
  {
    href: '/admin/config/production-types',
    title: 'Production Types',
    blurb: 'Optional event categories, such as live streaming or chapel services.',
  },
  {
    href: '/admin/config/stage-options',
    title: 'Stage Options',
    blurb: 'Choices available when recording workflow milestones.',
  },
  {
    href: '/admin/config/vendors',
    title: 'Vendors',
    blurb: 'Suppliers materials are bought from. Named on Catalog items and Estimate lines.',
  },
  {
    href: '/admin/config/catalog',
    title: 'Catalog',
    blurb: 'Materials Robust installs — description, model #, default cost and Vendor.',
  },
  {
    href: '/admin/config/estimate-templates',
    title: 'Estimate Templates',
    blurb: 'Saved equipment lists to help start a worksheet.',
  },
];

export default async function ConfigPage() {
  const session = await auth();
  if (!session?.user?.isActive || session.user.role !== 'admin') redirect('/');

  return (
    <main className="mx-auto max-w-4xl p-4 sm:p-8">
      <h1 className="mb-6 text-2xl font-bold">Settings</h1>
      <div className="grid gap-4 sm:grid-cols-2">
        {SECTIONS.map((s) => (
          <Link
            key={s.href}
            href={s.href}
            className="workspace-card p-5 transition-colors hover:border-primary hover:bg-accent/30"
          >
            <div className="font-semibold">{s.title}</div>
            <p className="mt-1 text-sm text-muted-foreground">{s.blurb}</p>
          </Link>
        ))}
      </div>
    </main>
  );
}
