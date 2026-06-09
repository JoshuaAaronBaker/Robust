import type { DefaultSession } from 'next-auth';

type Role = 'admin' | 'general_manager' | 'project_manager' | 'employee';

declare module 'next-auth' {
  interface Session {
    user: DefaultSession['user'] & {
      id: string;
      role: Role;
      isApprover: boolean;
      isFinance: boolean;
      isActive: boolean;
    };
  }
}
