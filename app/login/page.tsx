import Login from '@/components/login';
export const dynamic = 'force-dynamic';
export default function LoginPage() {
  return <Login provider={process.env.AUTH_MODE === 'cognito' ? 'cognito' : process.env.AUTH_MODE === 'entra' || process.env.DEPLOYMENT_ENV === 'pilot' ? 'microsoft-entra-id' : 'password'} />;
}
