import { useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { Navigate, useLocation } from 'react-router-dom';
import { api, ApiError, auth, type Me } from './ticketing/client';
import { EmailSignIn } from './ticketing/EmailSignIn';
import { AdminPages } from './ticketing/AdminPages';
import { PanelShell } from './ticketing/PanelShell';

export default function App() {
  const { pathname } = useLocation();
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [profile, setProfile] = useState<{ userId: string; me: Me } | null>(null);
  const [error, setError] = useState('');
  const [signOutError, setSignOutError] = useState('');
  useEffect(() => {
    const listener = auth?.auth.onAuthStateChange((_event, next) => setSession(next));
    return () => listener?.data.subscription.unsubscribe();
  }, []);
  const token = session?.access_token;
  const userId = session?.user.id;
  useEffect(() => {
    let active = true;
    setError('');
    if (token) setSignOutError('');
    setProfile((previous) => (previous?.userId === userId ? previous : null));
    if (token && userId)
      api<Me>('/me')
        .then((me) => {
          if (active) setProfile({ userId, me });
        })
        .catch((e) => {
          if (!active) return;
          if (e instanceof ApiError && (e.status === 401 || e.status === 403)) setProfile(null);
          setError(e.message);
        });
    return () => {
      active = false;
    };
  }, [token, userId]);
  const me = profile && profile.userId === userId ? profile.me : null;
  async function signOut() {
    const result = await auth!.auth.signOut({ scope: 'local' });
    setSignOutError(result.error?.message || '');
  }
  let content;
  if (!auth) content = <p>Staff sign-in is unavailable.</p>;
  else if (session === undefined) content = <p>Loading sign-in…</p>;
  else if (!session)
    content = (
      <>
        <h1>Staff sign-in</h1>
        <EmailSignIn client={auth} />
      </>
    );
  else if (!me) content = error ? null : <p>Loading permissions…</p>;
  else if (!me.staffRole)
    content = <p role="alert">You do not have permission to access administration.</p>;
  else if (pathname === '/')
    content = <Navigate replace to={me.staffRole === 'checkin' ? '/check-in' : '/registrations'} />;
  else if (
    /^\/(registrations|crew|discounts)(\/[^/]+)?\/?$|^\/(ticket-types|sponsors|check-in)\/?$/.test(
      pathname,
    )
  )
    content = <AdminPages role={me.staffRole} />;
  else content = <p>Page not found.</p>;
  return (
    <PanelShell
      me={me?.staffRole ? me : null}
      email={session?.user.email}
      signOut={() => void signOut()}
    >
      <div className="ticket-panel">
        {content}
        {signOutError && (
          <p role="alert" className="ticket-error">
            {session === null && 'Signed out on this device. '}
            {signOutError}
          </p>
        )}
        {error && (
          <p role="alert" className="ticket-error">
            {error}
          </p>
        )}
      </div>
    </PanelShell>
  );
}
