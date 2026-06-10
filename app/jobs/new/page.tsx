import { auth } from '@/lib/auth';
import { db } from '@/lib/db';
import {
  clientCategories,
  clients,
  productionTypes,
  projectTypes,
  users,
} from '@/lib/db/schema';
import { asc, eq } from 'drizzle-orm';
import { redirect } from 'next/navigation';
import { createJob } from '@/lib/actions/jobs';

export default async function NewJobPage() {
  const session = await auth();
  const role = session?.user?.role;
  // Intake is Admin/PM only (workflow stage 1).
  if (!session?.user || (role !== 'admin' && role !== 'project_manager')) redirect('/jobs');

  const [clientList, categories, projTypes, prodTypes, staff] = await Promise.all([
    db.select().from(clients).orderBy(asc(clients.name)),
    db
      .select()
      .from(clientCategories)
      .where(eq(clientCategories.isActive, true))
      .orderBy(asc(clientCategories.name)),
    db
      .select()
      .from(projectTypes)
      .where(eq(projectTypes.isActive, true))
      .orderBy(asc(projectTypes.name)),
    db
      .select()
      .from(productionTypes)
      .where(eq(productionTypes.isActive, true))
      .orderBy(asc(productionTypes.name)),
    db
      .select({ id: users.id, name: users.name, email: users.email })
      .from(users)
      .where(eq(users.isActive, true))
      .orderBy(asc(users.name)),
  ]);

  const userLabel = (u: { name: string | null; email: string }) => u.name ?? u.email;

  return (
    <main className="mx-auto max-w-2xl p-8">
      <a href="/jobs" className="text-sm text-gray-500 hover:underline">
        ← Jobs
      </a>
      <h1 className="mb-1 mt-2 text-2xl font-bold">New Job</h1>
      <p className="mb-6 text-sm text-gray-600">
        Capture the incoming ticket. The Client Category sets whether this Job is billable.
      </p>

      <form action={createJob} className="grid gap-6">
        {/* Client */}
        <fieldset className="grid gap-2">
          <legend className="mb-1 text-sm font-semibold">Client</legend>
          <select name="clientId" className="rounded border px-3 py-2 text-sm" defaultValue="">
            <option value="">— New client (enter name below) —</option>
            {clientList.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <input
            name="newClientName"
            placeholder="New client name"
            className="rounded border px-3 py-2 text-sm"
          />
        </fieldset>

        {/* Contact */}
        <fieldset className="grid gap-2">
          <legend className="mb-1 text-sm font-semibold">Contact</legend>
          <div className="grid grid-cols-2 gap-2">
            <input name="contactName" placeholder="Contact name" className="rounded border px-3 py-2 text-sm" />
            <input
              name="contactDepartment"
              placeholder="Department"
              className="rounded border px-3 py-2 text-sm"
            />
            <input name="contactPhone" placeholder="Phone" className="rounded border px-3 py-2 text-sm" />
            <input
              name="contactEmail"
              type="email"
              placeholder="Email"
              className="rounded border px-3 py-2 text-sm"
            />
          </div>
          <textarea name="notes" placeholder="Notes" rows={3} className="rounded border px-3 py-2 text-sm" />
        </fieldset>

        {/* Classification */}
        <fieldset className="grid gap-3">
          <legend className="mb-1 text-sm font-semibold">Classification</legend>
          <label className="grid gap-1 text-sm">
            Client Category <span className="text-red-500">*</span>
            <select name="categoryId" required className="rounded border px-3 py-2" defaultValue="">
              <option value="" disabled>
                Select a category…
              </option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} {c.isBillable ? '(billable)' : '(non-billable)'}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-sm">
            Project Type <span className="text-red-500">*</span>
            <select name="projectTypeId" required className="rounded border px-3 py-2" defaultValue="">
              <option value="" disabled>
                Select a project type…
              </option>
              {projTypes.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-sm">
            Production Type <span className="text-gray-400">(optional)</span>
            <select name="productionTypeId" className="rounded border px-3 py-2" defaultValue="">
              <option value="">— None —</option>
              {prodTypes.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
        </fieldset>

        {/* Assignment */}
        <fieldset className="grid gap-3">
          <legend className="mb-1 text-sm font-semibold">Assignment</legend>
          <label className="grid gap-1 text-sm">
            Responsible VP
            <select name="vpId" className="rounded border px-3 py-2" defaultValue="">
              <option value="">— Unassigned —</option>
              {staff.map((u) => (
                <option key={u.id} value={u.id}>
                  {userLabel(u)}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-sm">
            Project Manager
            <select name="pmId" className="rounded border px-3 py-2" defaultValue="">
              <option value="">— Unassigned —</option>
              {staff.map((u) => (
                <option key={u.id} value={u.id}>
                  {userLabel(u)}
                </option>
              ))}
            </select>
          </label>
        </fieldset>

        <div>
          <button
            type="submit"
            className="rounded bg-blue-600 px-5 py-2 text-sm text-white hover:bg-blue-700"
          >
            Create Job
          </button>
        </div>
      </form>
    </main>
  );
}
