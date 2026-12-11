import { ChoiceField } from '@/components/choice-field';

import Link from 'next/link';
import { auth } from '@/lib/auth';
import { db } from '@/lib/db';
import { estimateTemplates, productionTypes, projectTypes } from '@/lib/db/schema';
import { asc, eq } from 'drizzle-orm';
import { redirect } from 'next/navigation';
import { createEstimateTemplate } from '@/lib/actions/estimate-templates';

export default async function EstimateTemplatesPage() {
  const session = await auth();
  if (!session?.user?.isActive || session.user.role !== 'admin') redirect('/');

  const [templates, projTypes, prodTypes] = await Promise.all([
    db.query.estimateTemplates.findMany({
      with: { projectType: true, productionType: true, lines: { columns: { id: true } } },
      orderBy: [asc(estimateTemplates.name)],
    }),
    db.select().from(projectTypes).where(eq(projectTypes.isActive, true)).orderBy(asc(projectTypes.name)),
    db.select().from(productionTypes).where(eq(productionTypes.isActive, true)).orderBy(asc(productionTypes.name)),
  ]);

  return (
    <main className="mx-auto max-w-3xl p-8">
      <h1 className="mb-1 mt-2 text-2xl font-bold">Estimate Templates</h1>
      <p className="mb-6 text-sm text-muted-foreground">
        Reusable starter line sets, each tied to a Project and/or Production Type, used to
        seed a new Estimate. Click one to manage its lines.
      </p>

      {templates.length === 0 ? (
        <p className="rounded border border-dashed p-6 text-center text-sm text-muted-foreground">
          No templates yet.
        </p>
      ) : (
        <ul className="divide-y rounded border">
          {templates.map((t) => (
            <li key={t.id}>
              <Link href={`/admin/config/estimate-templates/${t.id}`} className="flex items-center justify-between p-3 hover:bg-blue-50">
                <span className="font-medium text-blue-700">{t.name}</span>
                <span className="text-sm text-muted-foreground">
                  {[t.projectType?.name, t.productionType?.name].filter(Boolean).join(' · ') || 'Any type'}
                  {' · '}
                  {t.lines.length} {t.lines.length === 1 ? 'line' : 'lines'}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}

      <h2 className="mb-4 mt-10 text-xl font-semibold">New template</h2>
      <form action={createEstimateTemplate} className="grid max-w-xl gap-3">
        <input name="name" required placeholder="Template name" className="rounded border px-3 py-2 text-sm" />
        <div className="grid gap-1 text-sm">
          Project Category
          <ChoiceField label="Project Category" name="projectTypeId" className="rounded border px-3 py-2" defaultValue="">
            <option value="">— Any —</option>
            {projTypes.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </ChoiceField>
        </div>
        <div className="grid gap-1 text-sm">
          Production Type
          <ChoiceField label="Production Type" name="productionTypeId" className="rounded border px-3 py-2" defaultValue="">
            <option value="">— Any —</option>
            {prodTypes.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </ChoiceField>
        </div>
        <div>
          <button type="submit" className="rounded bg-primary px-4 py-2 text-sm text-white hover:bg-primary/90">
            Create &amp; add lines
          </button>
        </div>
      </form>
    </main>
  );
}
