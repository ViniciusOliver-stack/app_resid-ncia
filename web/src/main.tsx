import { StrictMode, useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { api, sessionEvents, type Me } from './api.ts';
import { ErrorBoundary } from './ErrorBoundary.tsx';
import './index.css';
import { FirstAccess, Login } from './screens/Auth.tsx';
import { Shell } from './screens/Shell.tsx';

function App() {
  // undefined = ainda conferindo a sessão; null = sem sessão
  const [user, setUser] = useState<Me | null>();

  const refresh = useCallback(() => {
    api.me().then((r) => setUser(r.user)).catch(() => setUser(null));
  }, []);

  useEffect(() => {
    refresh();
    const signedOut = () => setUser(null);
    sessionEvents.addEventListener('unauthenticated', signedOut);
    sessionEvents.addEventListener('password_change_required', refresh);
    return () => {
      sessionEvents.removeEventListener('unauthenticated', signedOut);
      sessionEvents.removeEventListener('password_change_required', refresh);
    };
  }, [refresh]);

  const signOut = () => void api.logout().catch(() => undefined).finally(() => setUser(null));

  if (user === undefined) return null;
  if (user === null) return <Login onSignedIn={setUser} />;
  if (user.mustChangePassword) return <FirstAccess user={user} onChanged={setUser} onSignOut={signOut} />;
  return <Shell user={user} onUserChange={setUser} onSignOut={signOut} />;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
