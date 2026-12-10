import { createFileRoute, redirect } from '@tanstack/react-router';
import { LoginForm, sanitizeRedirectPath } from '@/features/auth';
import { initTheme } from '@/lib/appTheme';
import { getAccessToken } from '@/lib/authSession';

export const Route = createFileRoute('/login')({
  validateSearch: (search: Record<string, unknown>): { redirect?: string } => ({
    redirect: sanitizeRedirectPath(search.redirect),
  }),
  beforeLoad: ({ search }) => {
    initTheme();
    const redirectTo = sanitizeRedirectPath(search.redirect);
    if (getAccessToken()) {
      throw redirect({ to: '/' });
    }
    return { redirectTo };
  },
  component: LoginRouteComponent,
});

function LoginRouteComponent() {
  const { redirect: redirectTo } = Route.useSearch();
  return <LoginForm redirectTo={redirectTo} />;
}
