'use server';

import { hash } from 'bcryptjs';
import { db } from '@/lib/db';
import { users } from '@/lib/db/schema';
import { eq } from 'drizzle-orm';
import { auth } from '@/lib/auth';
import { revalidatePath } from 'next/cache';

async function requireAdmin() {
  const session = await auth();
  if (!session?.user?.isActive || session.user.role !== 'admin') {
    throw new Error('Forbidden');
  }
}

export async function createUser(formData: FormData) {
  await requireAdmin();
  if (process.env.AUTH_MODE === 'cognito') throw new Error('Ask IT to invite this staff member through the AWS pilot invitation tool.');

  const email = formData.get('email') as string;
  const name = formData.get('name') as string;
  const password = formData.get('password') as string;
  const role = formData.get('role') as 'admin' | 'general_manager' | 'project_manager' | 'employee';
  const isApprover = formData.get('isApprover') === 'on';
  const isFinance = formData.get('isFinance') === 'on';

  const passwordHash = await hash(password, 12);

  await db.insert(users).values({
    email,
    name,
    passwordHash,
    role,
    isApprover,
    isFinance,
  });

  revalidatePath('/admin/users');
}

export async function updateUser(id: string, formData: FormData) {
  await requireAdmin();

  const name = formData.get('name') as string;
  const role = formData.get('role') as 'admin' | 'general_manager' | 'project_manager' | 'employee';
  const isApprover = formData.get('isApprover') === 'on';
  const isFinance = formData.get('isFinance') === 'on';

  await db.update(users).set({ name, role, isApprover, isFinance }).where(eq(users.id, id));

  revalidatePath('/admin/users');
}

export async function deactivateUser(id: string) {
  await requireAdmin();
  await db.update(users).set({ isActive: false }).where(eq(users.id, id));
  revalidatePath('/admin/users');
}

export async function reactivateUser(id: string) {
  await requireAdmin();
  await db.update(users).set({ isActive: true }).where(eq(users.id, id));
  revalidatePath('/admin/users');
}
