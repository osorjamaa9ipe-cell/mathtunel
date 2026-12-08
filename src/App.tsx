import {useCallback, useEffect, useState} from 'react';
import {onAuthStateChanged} from 'firebase/auth';
import type {User} from 'firebase/auth';
import {AlertCircle} from 'lucide-react';
import {LoginView} from './components/LoginView';
import {StudentPortal} from './components/StudentPortal';
import {TeacherPortal} from './components/TeacherPortal';
import {auth} from './lib/firebase';
import {resolveFirebaseSession, signOutFirebase} from './lib/firebaseBackend';
import type {AuthUser} from './types';

export default function App() {
  const [initializing, setInitializing] = useState(true);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [previewSession, setPreviewSession] = useState<{
    token: string;
    user: AuthUser;
  } | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  const syncUserSession = useCallback(async (fbUser: User | null) => {
    setFirebaseUser(fbUser);
    setPreviewSession(null);

    if (!fbUser) {
      setAuthUser(null);
      setAuthError(null);
      setInitializing(false);
      return;
    }

    try {
      const resolved = await resolveFirebaseSession(fbUser);
      setAuthUser(resolved);
      setAuthError(null);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Firebase эрх шалгахад алдаа гарлаа.';
      setAuthError(msg);
      setAuthUser(null);
    } finally {
      setInitializing(false);
    }
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (fbUser) => {
      void syncUserSession(fbUser);
    });
    return () => unsubscribe();
  }, [syncUserSession]);

  function handleLogout() {
    setPreviewSession(null);
    setAuthUser(null);
    void signOutFirebase();
  }

  function handleRetry() {
    setInitializing(true);
    setAuthError(null);
    void syncUserSession(auth.currentUser);
  }

  if (authError) {
    return (
      <div className="min-h-screen bg-[#F7F8FA] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-xl p-6 text-center">
          <AlertCircle className="w-8 h-8 text-rose-600 mx-auto mb-3" />
          <p className="text-sm text-slate-700">{authError}</p>
          <div className="mt-4 flex items-center justify-center gap-2">
            <button
              type="button"
              onClick={handleRetry}
              className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg cursor-pointer"
            >
              Дахин оролдох
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
            >
              Гарах
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (initializing) {
    return (
      <div className="min-h-screen bg-[#F7F8FA] flex items-center justify-center p-6">
        <div className="text-sm text-slate-500">Систем ачаалж байна...</div>
      </div>
    );
  }

  if (!authUser) {
    return (
      <LoginView
        firebaseUser={firebaseUser}
        onAuthenticated={(nextUser) => setAuthUser(nextUser)}
      />
    );
  }

  if (previewSession) {
    return (
      <StudentPortal
        token={previewSession.token}
        isPreview
        onLogout={() => setPreviewSession(null)}
      />
    );
  }

  if (authUser.role === 'teacher') {
    return (
      <TeacherPortal
        token="firebase"
        onLogout={handleLogout}
        onSwitchAccount={(nextToken, nextUser) =>
          setPreviewSession({token: nextToken, user: nextUser})
        }
      />
    );
  }

  return <StudentPortal token="firebase" onLogout={handleLogout} />;
}
