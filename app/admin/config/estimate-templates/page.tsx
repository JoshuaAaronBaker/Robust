import { auth } from '@/lib/auth';
import { db } from '@/lib/db';
import { estimateTemplates, productionTypes, projectTypes } from '@/lib/db/schema';
import { asc, eq } from 'drizzle-orm';
import { redirect } from 'next/navigation';
import { createEstimateTemplate } from '@/lib/actions/estimate-templates';

export default async function EstimateTemplatesPage() {
  const session = await auth();
  if (!session?.user || session.user.role !== 'admin') redirect('/');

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
      <a href="/admin/config" className="text-sm text-gray-500 hover:underline">
        ← Configuration
      </a>
      <h1 className="mb-1 mt-2 text-2xl font-bold">Estimate Templates</h1>
      <p className="mb-6 text-sm text-gray-600">
        Reusable starter line sets, each tied to a Project and/or Production Type, used to
        seed a new Estimate. Click one to manage its lines.
      </p>

      {templates.length === 0 ? (
        <p className="rounded border border-dashed p-6 text-center text-sm text-gray-500">
          No templates yet.
        </p>
      ) : (
        <ul className="divide-y rounded border">
          {templates.map((t) => (
            <li key={t.id}>
              <a href={`/admin/config/estimate-templates/${t.id}`} className="flex items-center justify-between p-3 hover:bg-blue-50">
                <span className="font-medium text-blue-700">{t.name}</span>
                <span className="text-sm text-gray-500">
                  {[t.projectType?.name, t.productionType?.name].filter(Boolean).join(' · ') || 'Any type'}
                  {' · '}
                  {t.lines.length} {t.lines.length === 1 ? 'line' : 'lines'}
                </span>
              </a>
            </li>
          ))}
        </ul>
      )}

      <h2 className="mb-4 mt-10 text-xl font-semibold">New template</h2>
      <form action={createEstimateTemplate} className="grid max-w-xl gap-3">
        <input name="name" required placeholder="Template name" className="rounded border px-3 py-2 text-sm" />
        <label className="grid gap-1 text-sm">
          Project Type
          <select name="projectTypeId" className="rounded border px-3 py-2" defaultValue="">
            <option value="">— Any —</option>
            {projTypes.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-sm">
          Production Type
          <select name="productionTypeId" className="rounded border px-3 py-2" defaultValue="">
            <option value="">— Any —</option>
            {prodTypes.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </label>
        <div>
          <button type="submit" className="rounded bg-blue-600 px-4 py-2 text-sm text-white hover:bg-blue-700">
            Create &amp; add lines
          </button>
        </div>
      </form>
    </main>
  );
}
