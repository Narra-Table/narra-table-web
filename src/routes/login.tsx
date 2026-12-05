import { createFileRoute, redirect } from '@tanstack/react-router';
import { LoginForm } from '@/features/auth';
import { getAccessToken } from '@/lib/authSession';

export const Route = createFileRoute('/login')({
  validateSearch: (search: Record<string, unknown>): { redirect?: string } => ({
    redirect: typeof search.redirect === 'string' ? search.redirect : undefined,
  }),
  beforeLoad: ({ search }) => {
    if (getAccessToken()) {
      throw redirect({ to: '/' });
    }
    return { redirectTo: search.redirect };
  },
  component: LoginRouteComponent,
});

function LoginRouteComponent() {
  const { redirect: redirectTo } = Route.useSearch();
  return <LoginForm redirectTo={redirectTo} />;
}
