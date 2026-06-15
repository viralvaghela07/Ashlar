import {
  Bell,
  CalendarBlank,
  CalendarCheck,
  ClipboardText,
  FirstAidKit,
  Folder,
  IdentificationCard,
  List,
  ListChecks,
  MagnifyingGlass,
  ScrollIcon,
  HourglassMedium,
  UserCircle,
  UsersThree,
  WifiSlash,
  type Icon,
} from '@phosphor-icons/react';
import { useIsFetching, useIsMutating, useQuery } from '@tanstack/react-query';
import { useCallback, useState } from 'react';
import { Link, NavLink, Outlet, ScrollRestoration, useLocation, useNavigate } from 'react-router';
import { api } from '../lib/api.ts';
import { homeFor, useAuthActions, useMe, useOnline, useSessionExpiry, useSlow } from '../lib/session.tsx';
import type { Notification, Role, User } from '../lib/types.ts';
import { Dialog } from '../ui/Dialog.tsx';
import { Brand } from '../ui/Brand.tsx';
import { Button, ButtonLink } from '../ui/Button.tsx';
import { Popover } from '../ui/Popover.tsx';

type Item = { to: string; label: string; Icon: Icon; end?: boolean };
const INBOX: Item = { to: '/inbox', label: 'Inbox', Icon: Bell };
const NAV: Record<Role, Item[]> = {
  patient: [
    { to: '/doctors', label: 'Find a doctor', Icon: MagnifyingGlass },
    { to: '/visits', label: 'Visits', Icon: CalendarCheck },
    { to: '/records', label: 'Records', Icon: Folder },
    INBOX,
  ],
  doctor: [
    { to: '/practice', label: 'Today', Icon: ListChecks, end: true },
    { to: '/practice/schedule', label: 'Schedule', Icon: CalendarBlank },
    { to: '/practice/patients', label: 'Patients', Icon: UsersThree },
    INBOX,
  ],
  admin: [
    { to: '/admin', label: 'To do', Icon: ListChecks, end: true },
    { to: '/admin/people', label: 'People', Icon: UsersThree },
    { to: '/admin/visits', label: 'Visits', Icon: CalendarCheck },
    { to: '/admin/log', label: 'Access log', Icon: ScrollIcon },
  ],
};

export const useNotifications = (user: User | null | undefined) =>
  useQuery({
    queryKey: ['notifications', user?.userId],
    queryFn: () => api.get<Notification[]>(`/notifications/user/${user!.userId}`, { background: true }),
    enabled: Boolean(user),
    refetchInterval: 60_000,
  });

function NavItems({ items, unread }: { items: Item[]; unread: number }) {
  return items.map(({ to, label, Icon, end }) => (
    <NavLink key={to} to={to} end={end ?? false} className="nav-item">
      {({ isActive }) => (
        <>
          <span className="nav-icon">
            <Icon size={24} weight={isActive ? 'fill' : 'regular'} aria-hidden="true" />
            {to === '/inbox' && unread > 0 && (
              <span key={unread} className="count">
                {unread > 9 ? '9+' : unread}
              </span>
            )}
          </span>
          {label}
          {to === '/inbox' && unread > 0 && <span className="sr-only">, {unread} unread</span>}
        </>
      )}
    </NavLink>
  ));
}

function Menu({ user }: { user: User | null | undefined }) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const { leave } = useAuthActions();
  const navigate = useNavigate();
  const items: Item[] = user
    ? [
        ...(user.role === 'patient' ? [{ to: '/urgent', label: 'Ask for an urgent visit', Icon: FirstAidKit }] : []),
        ...(user.role === 'doctor'
          ? [{ to: '/practice/profile', label: 'Profile and credentials', Icon: IdentificationCard }]
          : []),
        { to: '/account', label: 'Account and security', Icon: UserCircle },
        { to: '/help', label: 'Help', Icon: ClipboardText },
      ]
    : [
        { to: '/login', label: 'Sign in', Icon: UserCircle },
        { to: '/join', label: 'Create an account', Icon: ClipboardText },
        { to: '/join/doctor', label: 'Join as a doctor', Icon: IdentificationCard },
        { to: '/help', label: 'Help', Icon: FirstAidKit },
      ];
  return (
    <div className="menu">
      <button type="button" className="menu-btn" aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen(!open)}>
        <List size={18} weight="bold" aria-hidden="true" />
        <span className="menu-name">{user ? user.firstName : 'Menu'}</span>
        <span className="sr-only">: account menu</span>
      </button>
      {open && (
        <Popover onClose={close} label="Account menu">
          <nav aria-label="Account">
            {items.map(({ to, label, Icon }) => (
              <Link key={to} to={to} onClick={close}>
                <Icon size={20} aria-hidden="true" /> {label}
              </Link>
            ))}
            {user && (
              <button type="button" onClick={() => void leave().then(() => navigate('/'))}>
                Sign out
              </button>
            )}
          </nav>
        </Popover>
      )}
    </div>
  );
}

/** Everything that must be there on every screen, whatever its layout. */
export function Frame() {
  const online = useOnline();
  const waking = useSlow(useIsFetching() + useIsMutating() > 0, 5000);
  const location = useLocation();
  const navigate = useNavigate();
  const { expired, dismiss } = useSessionExpiry();
  return (
    <>
      <a className="skip" href="#main">
        Skip to content
      </a>
      {!online && (
        <p className="banner banner-dark" role="status">
          <WifiSlash size={18} aria-hidden="true" /> You are offline. What you see may be out of date, and nothing can be sent
          until you reconnect.
        </p>
      )}
      {online && waking && (
        <p className="banner banner-dark" role="status">
          <HourglassMedium size={18} aria-hidden="true" /> Still connecting. After a quiet time the server needs up to a minute to
          start. Nothing is lost, and you do not have to press again.
        </p>
      )}
      <Outlet />
      {expired && (
        <Dialog title="You have been signed out" onClose={dismiss}>
          <p>For your privacy, Ashlar signs you out after a while without activity. Sign in again to continue where you were.</p>
          <Button
            look="primary"
            wide
            onClick={() => {
              dismiss();
              void navigate(`/login?next=${encodeURIComponent(location.pathname + location.search)}`);
            }}
          >
            Sign in
          </Button>
        </Dialog>
      )}
      <ScrollRestoration />
    </>
  );
}

export function Shell() {
  const { data: user, isPending } = useMe();
  const { data: notifications } = useNotifications(user);
  const location = useLocation();
  const items = user ? NAV[user.role] : [];
  const unread = notifications?.filter((n) => !n.isRead).length ?? 0;
  return (
    <div className={`shell${user ? ' shell-in' : ''}`}>
      <header className="top">
        <Brand to={user ? homeFor(user) : '/'} />
        <nav className="top-nav" aria-label="Main">
          {user ? (
            <NavItems items={items} unread={unread} />
          ) : (
            <>
              <NavLink to="/doctors" className="nav-item">
                Find a doctor
              </NavLink>
              <Link to="/#how" className="nav-item">
                How it works
              </Link>
              <NavLink to="/join/doctor" className="nav-item">
                For doctors
              </NavLink>
            </>
          )}
        </nav>
        <div className="top-end">
          {!user && !isPending && (
            <div className="top-auth">
              <Link to="/login" className="top-link">
                Sign in
              </Link>
              <ButtonLink to="/join" look="dark">
                Create account
              </ButtonLink>
            </div>
          )}
          <Menu user={user} />
        </div>
      </header>
      <main id="main" key={location.pathname}>
        <Outlet />
      </main>
      <footer className="foot dark">
        <div className="foot-in">
          <Brand />
          <nav aria-label="Footer">
            <Link to="/doctors">Find a doctor</Link>
            <Link to="/join/doctor">For doctors</Link>
            <Link to="/help">Help</Link>
            <Link to="/privacy">Privacy</Link>
          </nav>
          <p>
            In a life-threatening emergency call <a href="tel:112">112</a>. Ashlar is not an emergency service.
          </p>
        </div>
      </footer>
      {items.length > 0 && (
        <nav className="tabs" aria-label="Main, bottom">
          <NavItems items={items} unread={unread} />
        </nav>
      )}
    </div>
  );
}
