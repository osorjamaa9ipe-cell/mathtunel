import {useCallback, useEffect, useState} from 'react';
import {AlertCircle} from 'lucide-react';
import {LoginView} from './components/LoginView';
import {StudentPortal} from './components/StudentPortal';
import {TeacherPortal} from './components/TeacherPortal';
import {apiFetch} from './lib/api';
import type {AuthStatusResponse, AuthUser} from './types';

export default function App() {
  const [authStatus, setAuthStatus] = useState<AuthStatusResponse | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);

  const loadAuthStatus = useCallback(async () => {
    try {
      const status = await apiFetch<AuthStatusResponse>('/api/auth/status');
      setAuthStatus(status);
      setStatusError(null);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Сервертэй холбогдож чадсангүй.';
      if (msg.includes('(404)')) {
        setStatusError(
          'Backend API сервер (server.ts) энэ орчинд ажиллахгүй байна (404). Full-stack горимоор буюу Node.js сервер дээр ажиллуулна уу.',
        );
      } else {
        setStatusError(msg);
      }
    }
  }, []);

  useEffect(() => {
    loadAuthStatus();
  }, [loadAuthStatus]);

  function handleAuthenticated(nextToken: string, nextUser: AuthUser) {
    setToken(nextToken);
    setUser(nextUser);
  }

  function handleLogout() {
    setToken(null);
    setUser(null);
    loadAuthStatus();
  }

  if (statusError) {
    return (
      <div className="min-h-screen bg-[#F7F8FA] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-xl p-6 text-center">
          <AlertCircle className="w-8 h-8 text-rose-600 mx-auto mb-3" />
          <p className="text-sm text-slate-700">{statusError}</p>
          <button
            type="button"
            onClick={loadAuthStatus}
            className="mt-4 px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg cursor-pointer"
          >
            Дахин оролдох
          </button>
        </div>
      </div>
    );
  }

  if (!authStatus) {
    return (
      <div className="min-h-screen bg-[#F7F8FA] flex items-center justify-center p-6">
        <div className="text-sm text-slate-500">Систем ачаалж байна...</div>
      </div>
    );
  }

  if (!token || !user) {
    return (
      <LoginView
        authStatus={authStatus}
        onAuthenticated={handleAuthenticated}
        onSetupCompleted={loadAuthStatus}
      />
    );
  }

  if (user.role === 'teacher') {
    return (
      <TeacherPortal
        token={token}
        onLogout={handleLogout}
        onSwitchAccount={handleAuthenticated}
      />
    );
  }

  return <StudentPortal token={token} onLogout={handleLogout} />;
}
