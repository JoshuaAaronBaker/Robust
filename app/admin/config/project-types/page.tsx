import { auth } from '@/lib/auth';
import { db } from '@/lib/db';
import { projectTypes } from '@/lib/db/schema';
import { redirect } from 'next/navigation';
import { NON_BILLABLE_SERVICE_CATEGORIES, nonBillableServices } from '@/lib/jobs/non-billable';
import {
  createProjectType,
  updateProjectType,
  setProjectTypeActive,
} from '@/lib/actions/config';

export default async function ProjectTypesPage() {
  const session = await auth();
  if (!session?.user?.isActive || session.user.role !== 'admin') redirect('/');

  const types = await db.select().from(projectTypes).orderBy(projectTypes.name);

  return (
    <main className="mx-auto max-w-3xl p-8">
      <h1 className="mb-1 mt-2 text-2xl font-bold">Project Categories</h1>
      <p className="mb-6 text-sm text-muted-foreground">
        The technical axis — e.g. MATV, PA, Conference Room, Digital Signage.
      </p>

      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="border-b text-left">
            <th className="py-2 pr-4">Name</th>
            <th className="py-2 pr-4">Status</th>
            <th className="py-2">Actions</th>
          </tr>
        </thead>
        <tbody>
          {types.map((t) => (
            <tr key={t.id} className="border-b align-middle">
              <td className="py-2 pr-4">
                <form action={updateProjectType.bind(null, t.id)} className="flex items-center gap-3">
                  <input name="name" defaultValue={t.name} required className="rounded border px-2 py-1" />
                  <button type="submit" className="text-brand hover:underline">
                    Save
                  </button>
                </form>
                <p className="mt-2 text-xs text-muted-foreground">All non-billable service categories below are available, including User error.</p>
              </td>
              <td className="py-2 pr-4">
                <span className={t.isActive ? 'text-green-600' : 'text-muted-foreground'}>
                  {t.isActive ? 'Active' : 'Inactive'}
                </span>
              </td>
              <td className="py-2">
                <form action={setProjectTypeActive.bind(null, t.id, !t.isActive)}>
                  <button type="submit" className="text-muted-foreground hover:underline">
                    {t.isActive ? 'Deactivate' : 'Reactivate'}
                  </button>
                </form>
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <h2 className="mb-4 mt-10 text-xl font-semibold">Add project category</h2>
      <form action={createProjectType} className="flex max-w-md items-center gap-3">
        <input
          name="name"
          required
          placeholder="e.g. Conference Room"
          className="flex-1 rounded border px-3 py-2 text-sm"
        />
        <button type="submit" className="rounded bg-primary px-4 py-2 text-sm text-white hover:bg-primary/90">
          Add
        </button>
      </form>
      <section className="mt-10">
        <h2 className="mb-2 text-xl font-semibold">Non-billable service categories</h2>
        <p className="mb-4 text-sm text-muted-foreground">Used when creating a non-billable ticket. These describe the service, independently of the technical Project Category. Customer support, User error, and Incidents not RAVE related are available in every group.</p>
        <div className="grid gap-4 sm:grid-cols-3">
          {NON_BILLABLE_SERVICE_CATEGORIES.map(category => <section key={category.value} className="rounded-lg border p-4">
            <h3 className="mb-3 font-semibold">{category.label}</h3>
            <ul className="list-disc space-y-2 pl-4 text-sm text-muted-foreground">{nonBillableServices(category.value).map(service => <li key={service.value}>{service.label}</li>)}</ul>
          </section>)}
        </div>
      </section>
    </main>
  );
}
