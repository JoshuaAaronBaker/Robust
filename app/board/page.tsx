import { redirect } from 'next/navigation';

/**
 * The standalone Kanban board was folded into the Dashboard (issue #22, the
 * "one Dashboard" decision) — the phase board now lives on the landing page.
 * This route redirects there so old links keep working.
 */
export default function BoardRedirect() {
  redirect('/');
}
