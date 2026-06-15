import { auth } from '@/lib/auth';
import { redirect } from 'next/navigation';

const SECTIONS = [
  {
    href: '/admin/config/client-categories',
    title: 'Client Categories',
    blurb: 'Name + billable flag. Drives the deposit/invoice fork on every Job.',
  },
  {
    href: '/admin/config/project-types',
    title: 'Project Types',
    blurb: 'The technical axis — MATV, PA, Conference Room, Digital Signage.',
  },
  {
    href: '/admin/config/production-types',
    title: 'Production Types',
    blurb: 'The optional event axis — Production, Live Streaming, Chapel…',
  },
  {
    href: '/admin/config/stage-options',
    title: 'Stage Options',
    blurb: 'Dropdown option values for each workflow stage.',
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
    blurb: 'Reusable starter line sets that seed an Estimate, tied to a type.',
  },
];

export default async function ConfigPage() {
  const session = await auth();
  if (!session?.user || session.user.role !== 'admin') redirect('/');

  return (
    <main className="mx-auto max-w-4xl p-8">
      <h1 className="mb-6 text-2xl font-bold">Configuration</h1>
      <div className="grid gap-4 sm:grid-cols-2">
        {SECTIONS.map((s) => (
          <a
            key={s.href}
            href={s.href}
            className="rounded border p-4 hover:border-blue-500 hover:bg-blue-50"
          >
            <div className="font-semibold text-blue-700">{s.title}</div>
            <p className="mt-1 text-sm text-muted-foreground">{s.blurb}</p>
          </a>
        ))}
      </div>
    </main>
  );
}
