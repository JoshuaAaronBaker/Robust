import Login from '@/components/login';
export const dynamic = 'force-dynamic';
export default function LoginPage() {
  return <Login microsoft={process.env.AUTH_MODE === 'entra' || process.env.DEPLOYMENT_ENV === 'pilot'} />;
}
