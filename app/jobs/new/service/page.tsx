
import Link from 'next/link';
import { auth } from '@/lib/auth';
import { redirect } from 'next/navigation';
import { createServiceTicket } from '@/lib/actions/services';
import { ServiceIntakeForm } from '@/components/service-intake-form';
import { serviceFormOptions } from '@/lib/services/queries';

export default async function NewServicePage() {
  const user = (await auth())?.user;
  if (!user?.isActive) redirect('/login');
  const options = await serviceFormOptions(user);
  return <main className="mx-auto max-w-3xl p-4 sm:p-8">
    <Link href="/jobs" className="text-sm underline">← Jobs</Link>
    <h1 className="mt-4 text-2xl font-bold">New non-billable service ticket</h1>
    <p className="mb-6 mt-2 text-muted-foreground">Maintenance, warranty repairs, and work covered by an existing agreement.</p>
    <ServiceIntakeForm {...options} action={createServiceTicket} />
  </main>;
}
