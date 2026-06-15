import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { lazy, Suspense, useEffect, type ReactNode } from 'react';
import {
  createBrowserRouter,
  isRouteErrorResponse,
  Navigate,
  Outlet,
  RouterProvider,
  useLocation,
  useRouteError,
} from 'react-router';
import { Page } from './layout/Page.tsx';
import { Frame, Shell } from './layout/Shell.tsx';
import { ApiError } from './lib/api.ts';
import { fetchPart, part, PartUnavailable, serverAnswers } from './lib/part.tsx';
import { homeFor, useMe, useSlow } from './lib/session.tsx';
import type { Role } from './lib/types.ts';
import { Landing } from './pages/public/Landing.tsx';
import { NotFound } from './pages/public/NotFound.tsx';
import { Problem, Skeleton } from './ui/Async.tsx';
import { ToastProvider } from './ui/Toast.tsx';

const client = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 15_000,
      networkMode: 'always', // offline is shown as a state with a retry button, not as an endless spinner
      retry: (count, error) =>
        count < 2 && !(error instanceof ApiError && error.status >= 400 && error.status < 500) && navigator.onLine,
    },
    mutations: { networkMode: 'always' },
  },
});

const auth = () => import('./pages/public/Auth.tsx');
const help = () => import('./pages/public/Help.tsx');
const doctorPage = () => import('./pages/public/DoctorPage.tsx');
const account = () => import('./pages/Account.tsx');
const patients = () => import('./pages/doctor/Patients.tsx');
const admin = () => import('./pages/admin/Admin.tsx');

function Require({ roles }: { roles?: Role[] }) {
  const me = useMe();
  const { pathname, search } = useLocation();
  if (me.isError)
    return (
      <div className="page">
        <Problem error={me.error} retry={() => void me.refetch()} />
      </div>
    );
  if (me.isPending)
    return (
      <div className="page">
        <Skeleton rows={3} />
      </div>
    );
  const user = me.data;
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(pathname + search)}`} replace />;
  if (roles && !roles.includes(user.role)) return <Navigate to={homeFor(user)} replace />;
  if (user.mustSetupTwoFactor) return <MustProtect />;
  return <Outlet />;
}
const Setup = lazy(async () => ({ default: (await fetchPart(account)).TwoFactorSetup }));
const MustProtect = () => (
  <Page title="Protect this account first" narrow>
    <div className="stack">
      <p>Administrators decide who is trusted here. A password alone is not enough for that, so a second step is required.</p>
      <Suspense fallback={<Skeleton rows={1} />}>
        <Setup onDone={() => {}} />
      </Suspense>
    </div>
  </Page>
);

/** A visitor gets the landing page. Whoever is signed in goes to their work. */
function Home() {
  const me = useMe();
  const waited = useSlow(me.isPending, 1200);
  // A server that is just starting must not mean a blank page: visitors can read this one without it.
  if (me.isPending && !waited) return <div className="page" />;
  return me.data ? <Navigate to={homeFor(me.data)} replace /> : <Landing />;
}

function Crash() {
  const error = useRouteError();
  const unavailable = error instanceof PartUnavailable;
  const serverAway = unavailable && error.serverAway;
  useEffect(() => {
    if (!unavailable) return;
    // Come back by itself once a server that was away answers again.
    let wasAway = serverAway;
    const timer = setInterval(() => {
      void serverAnswers().then((here) => {
        if (here && wasAway) window.location.reload();
        wasAway ||= !here;
      });
    }, 2500);
    return () => clearInterval(timer);
  }, [unavailable, serverAway]);
  if (isRouteErrorResponse(error) && error.status === 404) return <NotFound />;
  return (
    <div>
      <Page title={unavailable ? 'This page could not be loaded' : 'This screen stopped working'} narrow>
        <div className="stack">
          <p>
            {unavailable
              ? 'Ashlar did not answer. Either the connection is interrupted, or the server is restarting. This page continues by itself as soon as it can. Nothing you saved is lost.'
              : 'That is our mistake, not yours. Nothing you saved is lost. Loading the page again usually helps.'}
          </p>
          <div className="row">
            <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>
              Try again
            </button>
            <a className="btn" href="/">
              Go to the start
            </a>
          </div>
          {import.meta.env.DEV && error instanceof Error && <pre className="message">{error.stack}</pre>}
        </div>
      </Page>
    </div>
  );
}

const guarded = (roles: Role[] | undefined, children: { path: string; element: ReactNode }[]) => ({
  element: <Require roles={roles} />,
  children,
});
const router = createBrowserRouter([
  {
    element: <Frame />,
    errorElement: <Crash />,
    children: [
      // Focused screens without navigation: one job at a time
      {
        errorElement: <Crash />,
        children: [
          { path: '/login', element: part(auth, 'Login') },
          { path: '/join', element: part(auth, 'Join') },
          { path: '/forgot-password', element: part(auth, 'ForgotPassword') },
          { path: '/reset-password', element: part(auth, 'ResetPassword') },
          { path: '/join/doctor', element: part(() => import('./pages/public/JoinDoctor.tsx'), 'JoinDoctor') },
          { path: '/book/:id', element: part(() => import('./pages/public/Book.tsx'), 'Book') },
        ],
      },
      {
        element: <Shell />,
        children: [
          {
            errorElement: <Crash />,
            children: [
              { path: '/', element: <Home /> },
              { path: '/doctors', element: part(() => import('./pages/public/Search.tsx'), 'Search') },
              { path: '/doctors/:id', element: part(doctorPage, 'DoctorPage') },
              { path: '/help', element: part(help, 'Help') },
              { path: '/privacy', element: part(help, 'Privacy') },
              guarded(undefined, [
                { path: '/inbox', element: part(() => import('./pages/Inbox.tsx'), 'Inbox') },
                { path: '/account', element: part(account, 'Account') },
              ]),
              guarded(
                ['patient'],
                [
                  { path: '/visits', element: part(() => import('./pages/patient/Visits.tsx'), 'Visits') },
                  { path: '/visits/:key', element: part(() => import('./pages/patient/VisitPage.tsx'), 'VisitPage') },
                  { path: '/urgent', element: part(() => import('./pages/patient/Urgent.tsx'), 'Urgent') },
                  { path: '/records/:tab?', element: part(() => import('./pages/patient/RecordsPage.tsx'), 'RecordsPage') },
                ],
              ),
              guarded(
                ['doctor'],
                [
                  { path: '/practice', element: part(() => import('./pages/doctor/Today.tsx'), 'Today') },
                  { path: '/practice/schedule', element: part(() => import('./pages/doctor/Schedule.tsx'), 'Schedule') },
                  { path: '/practice/patients', element: part(patients, 'Patients') },
                  { path: '/practice/patients/:id', element: part(patients, 'PatientPage') },
                  { path: '/practice/profile', element: part(() => import('./pages/doctor/Profile.tsx'), 'DoctorProfile') },
                ],
              ),
              guarded(
                ['admin'],
                [
                  { path: '/admin', element: part(admin, 'AdminQueue') },
                  { path: '/admin/people', element: part(admin, 'AdminPeople') },
                  { path: '/admin/visits', element: part(admin, 'AdminVisits') },
                  { path: '/admin/log', element: part(admin, 'AdminLog') },
                ],
              ),
              { path: '*', element: <NotFound /> },
            ],
          },
        ],
      },
    ],
  },
]);

export const App = () => (
  <QueryClientProvider client={client}>
    <ToastProvider>
      <RouterProvider router={router} />
    </ToastProvider>
  </QueryClientProvider>
);
