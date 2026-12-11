import { ChoiceField } from '@/components/choice-field';

import Link from 'next/link';
import { auth } from '@/lib/auth';
import { db } from '@/lib/db';
import {
  catalogItems,
  estimateTemplates,
  productionTypes,
  projectTypes,
  vendors,
} from '@/lib/db/schema';
import { asc, eq } from 'drizzle-orm';
import { notFound, redirect } from 'next/navigation';
import {
  addTemplateLine,
  deleteEstimateTemplate,
  deleteTemplateLine,
  updateEstimateTemplate,
  updateTemplateLine,
} from '@/lib/actions/estimate-templates';

export default async function EstimateTemplateDetailPage({
  params: paramsPromise,
}: {
  params: Promise<{ id: string }>;
}) {
  const params = await paramsPromise;
  const session = await auth();
  if (!session?.user?.isActive || session.user.role !== 'admin') redirect('/');

  const template = await db.query.estimateTemplates.findFirst({
    where: eq(estimateTemplates.id, params.id),
    with: { lines: true },
  });
  if (!template) notFound();

  const [projTypes, prodTypes, vendorList, catalog] = await Promise.all([
    db.select().from(projectTypes).where(eq(projectTypes.isActive, true)).orderBy(asc(projectTypes.name)),
    db.select().from(productionTypes).where(eq(productionTypes.isActive, true)).orderBy(asc(productionTypes.name)),
    db.select().from(vendors).orderBy(asc(vendors.name)),
    db.select().from(catalogItems).where(eq(catalogItems.isActive, true)).orderBy(asc(catalogItems.description)),
  ]);

  const vendorOptions = (
    <>
      <option value="">— No vendor —</option>
      {vendorList.map((v) => (
        <option key={v.id} value={v.id}>
          {v.name}
        </option>
      ))}
    </>
  );

  return (
    <main className="mx-auto max-w-4xl p-8">
      <Link href="/admin/config/estimate-templates" className="text-sm text-muted-foreground hover:underline">
        ← Estimate Templates
      </Link>
      <h1 className="mb-6 mt-2 text-2xl font-bold">{template.name}</h1>

      {/* Template meta */}
      <form action={updateEstimateTemplate.bind(null, template.id)} className="grid max-w-xl gap-3">
        <input name="name" defaultValue={template.name} required className="rounded border px-3 py-2 text-sm" />
        <div className="grid grid-cols-2 gap-3">
          <div className="grid gap-1 text-sm">
            Project Category
            <ChoiceField label="Project Category" name="projectTypeId" className="rounded border px-3 py-2" defaultValue={template.projectTypeId ?? ''}>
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
            <ChoiceField label="Production Type" name="productionTypeId" className="rounded border px-3 py-2" defaultValue={template.productionTypeId ?? ''}>
              <option value="">— Any —</option>
              {prodTypes.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </ChoiceField>
          </div>
        </div>
        <div>
          <button type="submit" className="rounded bg-primary px-4 py-2 text-sm text-white hover:bg-primary/90">
            Save
          </button>
        </div>
      </form>

      {/* Lines */}
      <h2 className="mb-3 mt-10 text-xl font-semibold">Lines</h2>
      {template.lines.length === 0 ? (
        <p className="rounded border border-dashed p-6 text-center text-sm text-muted-foreground">
          No lines yet — add some below.
        </p>
      ) : (
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="border-b text-left">
              <th className="py-2 pr-2">Description</th>
              <th className="py-2 pr-2">Model #</th>
              <th className="py-2 pr-2">Vendor</th>
              <th className="py-2 pr-2 text-right">Qty</th>
              <th className="py-2 pr-2 text-right">Unit cost</th>
              <th className="py-2"></th>
            </tr>
          </thead>
          <tbody>
            {template.lines.map((line) => (
              <tr key={line.id} className="border-b align-middle">
                <td colSpan={6} className="py-2">
                  <div className="flex items-center gap-2">
                    <form
                      action={updateTemplateLine.bind(null, line.id, template.id)}
                      className="grid flex-1 grid-cols-[2fr_1fr_1.2fr_0.6fr_0.8fr_auto] items-center gap-2"
                    >
                      <input name="description" defaultValue={line.description} required className="rounded border px-2 py-1" />
                      <input name="modelNumber" defaultValue={line.modelNumber ?? ''} placeholder="Model #" className="rounded border px-2 py-1" />
                      <ChoiceField name="vendorId" className="rounded border px-2 py-1" defaultValue={line.vendorId ?? ''}>
                        {vendorOptions}
                      </ChoiceField>
                      <input name="quantity" type="number" step="0.01" min="0" defaultValue={line.quantity} className="rounded border px-2 py-1 text-right" />
                      <input name="wholesaleUnitCost" type="number" step="0.01" min="0" defaultValue={line.wholesaleUnitCost ?? ''} placeholder="0.00" className="rounded border px-2 py-1 text-right" />
                      <button type="submit" className="text-brand hover:underline">
                        Save
                      </button>
                    </form>
                    <form action={deleteTemplateLine.bind(null, line.id, template.id)}>
                      <button type="submit" className="text-destructive hover:underline">
                        Delete
                      </button>
                    </form>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {/* Add from catalog */}
      <h3 className="mb-2 mt-8 font-semibold">Add line from Catalog</h3>
      <form action={addTemplateLine.bind(null, template.id)} className="flex max-w-2xl items-center gap-2">
        <ChoiceField name="catalogItemId" required className="flex-1 rounded border px-3 py-2 text-sm" defaultValue="">
          <option value="" disabled>
            Pick a catalog item…
          </option>
          {catalog.map((c) => (
            <option key={c.id} value={c.id}>
              {c.description}
              {c.modelNumber ? ` (${c.modelNumber})` : ''}
            </option>
          ))}
        </ChoiceField>
        <input name="quantity" type="number" step="0.01" min="0" defaultValue="1" className="w-20 rounded border px-2 py-2 text-right text-sm" />
        <button type="submit" className="rounded bg-primary px-4 py-2 text-sm text-white hover:bg-primary/90">
          Add
        </button>
      </form>

      {/* Add inline */}
      <h3 className="mb-2 mt-6 font-semibold">Add line manually</h3>
      <form action={addTemplateLine.bind(null, template.id)} className="grid max-w-3xl grid-cols-[2fr_1fr_1.2fr_0.6fr_0.8fr_auto] items-center gap-2">
        <input name="description" required placeholder="Description" className="rounded border px-3 py-2 text-sm" />
        <input name="modelNumber" placeholder="Model #" className="rounded border px-3 py-2 text-sm" />
        <ChoiceField name="vendorId" className="rounded border px-3 py-2 text-sm" defaultValue="">
          {vendorOptions}
        </ChoiceField>
        <input name="quantity" type="number" step="0.01" min="0" defaultValue="1" className="rounded border px-2 py-2 text-right text-sm" />
        <input name="wholesaleUnitCost" type="number" step="0.01" min="0" placeholder="0.00" className="rounded border px-2 py-2 text-right text-sm" />
        <button type="submit" className="rounded bg-primary px-4 py-2 text-sm text-white hover:bg-primary/90">
          Add
        </button>
      </form>

      {/* Danger zone */}
      <form action={deleteEstimateTemplate.bind(null, template.id)} className="mt-12 border-t pt-6">
        <button type="submit" className="text-sm text-destructive hover:underline">
          Delete this template
        </button>
      </form>
    </main>
  );
}
