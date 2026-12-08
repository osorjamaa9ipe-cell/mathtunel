import {useState} from 'react';
import type {FormEvent} from 'react';
import type {User} from 'firebase/auth';
import {
  AlertCircle,
  BookOpenCheck,
  CalendarCheck,
  Eye,
  EyeOff,
  GraduationCap,
  KeyRound,
  LineChart,
  LogOut,
  ShieldCheck,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import {
  BOOTSTRAP_TEACHER_EMAIL,
  claimStudentCode,
  loginStudentWithPassword,
  loginTeacherWithPassword,
  resolveFirebaseSession,
  setupInitialTeacherWithPassword,
  signInWithGooglePopup,
  signOutFirebase,
} from '../lib/firebaseBackend';
import type {AuthUser} from '../types';

interface LoginViewProps {
  firebaseUser: User | null;
  onAuthenticated: (user: AuthUser) => void;
}

function formatGoogleAuthError(err: unknown): string {
  const code = (err as {code?: string})?.code ?? '';
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return 'Google нэвтрэлтийн цонх хаагдлаа. Дахин оролдоно уу.';
  }
  if (code === 'auth/popup-blocked') {
    return 'Хөтчийн pop-up цонх хориглогдсон байна. Pop-up зөвшөөрөөд дахин оролдоно уу.';
  }
  return err instanceof Error ? err.message : 'Google хаягаар нэвтрэхэд алдаа гарлаа.';
}

export function LoginView({firebaseUser, onAuthenticated}: LoginViewProps) {
  const [roleTab, setRoleTab] = useState<'student' | 'teacher'>('student');

  // Student credentials state
  const [studentCode, setStudentCode] = useState('');
  const [studentPassword, setStudentPassword] = useState('');
  const [showStudentPwd, setShowStudentPwd] = useState(false);

  // Teacher credentials state
  const [teacherMode, setTeacherMode] = useState<'login' | 'setup'>('login');
  const [teacherUsername, setTeacherUsername] = useState('');
  const [teacherPassword, setTeacherPassword] = useState('');
  const [showTeacherPwd, setShowTeacherPwd] = useState(false);
  const [setupTeacherName, setSetupTeacherName] = useState('Математикийн багш');
  const [setupClassTitle, setSetupClassTitle] = useState('Математикийн ангиуд');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [imgFailed, setImgFailed] = useState(false);

  async function handleStudentPasswordLogin(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const user = await loginStudentWithPassword(studentCode.trim(), studentPassword);
      onAuthenticated(user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Нэвтрэхэд алдаа гарлаа.');
    } finally {
      setLoading(false);
    }
  }

  async function handleTeacherPasswordLogin(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const user = await loginTeacherWithPassword(teacherUsername.trim(), teacherPassword);
      onAuthenticated(user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Нэвтрэхэд алдаа гарлаа.');
    } finally {
      setLoading(false);
    }
  }

  async function handleTeacherInitialSetup(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const user = await setupInitialTeacherWithPassword({
        teacherName: setupTeacherName.trim(),
        classTitle: setupClassTitle.trim(),
        username: teacherUsername.trim(),
        password: teacherPassword,
      });
      onAuthenticated(user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Бүртгэл үүсгэхэд алдаа гарлаа.');
    } finally {
      setLoading(false);
    }
  }

  async function handleGoogleSignIn(targetRole: 'student' | 'teacher') {
    setError(null);
    setLoading(true);
    try {
      if (firebaseUser) {
        await signOutFirebase();
      }
      const signedInUser = await signInWithGooglePopup();
      const resolved = await resolveFirebaseSession(signedInUser);
      if (targetRole === 'teacher') {
        if (resolved?.role === 'teacher') {
          onAuthenticated(resolved);
          return;
        }
        setError(
          `${signedInUser.email || 'Энэ хаяг'} нь багшийн эрхгүй байна. Багшийн бүртгэлтэй хаягаар нэвтэрнэ үү.`,
        );
        return;
      }
      if (resolved) {
        onAuthenticated(resolved);
      }
    } catch (err) {
      setError(formatGoogleAuthError(err));
    } finally {
      setLoading(false);
    }
  }

  async function handleSwitchAccount() {
    setError(null);
    setLoading(true);
    try {
      await signOutFirebase();
    } catch (err) {
      setError(formatGoogleAuthError(err));
    } finally {
      setLoading(false);
    }
  }

  async function handleClaimStudentSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const user = await claimStudentCode(studentCode.trim(), studentPassword);
      onAuthenticated(user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Нэвтрэхэд алдаа гарлаа.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen grid lg:grid-cols-12 bg-[#F7F8FA]">
      {/* Left Architectural Showcase Column */}
      <div className="lg:col-span-6 bg-slate-900 text-white flex flex-col justify-between p-8 sm:p-12 lg:p-14 relative overflow-hidden">
        <div className="relative z-10">
          <div className="flex items-center gap-3 text-blue-300 text-sm font-medium">
            <GraduationCap className="w-5 h-5" />
            <span>Математикийн ангиуд</span>
          </div>

          <h1 className="mt-6 font-display text-3xl sm:text-4xl font-bold tracking-tight text-white leading-[1.16] max-w-lg [text-wrap:balance]">
            Математикийн нэгдсэн систем
          </h1>

          <p className="mt-4 text-slate-300 text-base leading-relaxed max-w-lg">
            Багш ангийн бүх сурагчдын сэдэв бүрийн ахицыг бүрэн хянаж, сурагчид өөрийн
            нэвтрэх нэр, нууц үгээрээ нэвтрэн ажлын хуудас, гэрийн даалгавар, шалгалтын дүн
            болон өдөр өдрийн ирцээ хялбар шалгах боломжтой.
          </p>
        </div>

        {/* Center Artwork Frame */}
        <div className="relative z-10 my-8 rounded-xl overflow-hidden border border-slate-700/70 bg-slate-800/60 aspect-[4/3] max-h-[340px]">
          {!imgFailed ? (
            <img
              src="/src/assets/images/math_academy_geometry_1796390927601.jpg"
              alt="Математикийн геометрийн байгуулалт, график ба алгебрийн томьёонууд"
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center p-6 text-slate-400 bg-gradient-to-br from-slate-800 to-slate-900">
              <LineChart className="w-10 h-10 text-blue-400 mb-2" />
              <span className="text-sm font-medium">y = ax² + bx + c</span>
            </div>
          )}
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/25 to-slate-950/40"
          />

          {/* Top Formula Strip */}
          <div className="absolute top-3.5 left-4 right-4 flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-slate-100">
            <div className="px-2.5 py-1.5 rounded-lg bg-slate-950/75 border border-white/10 backdrop-blur-sm">
              a² − b² = (a − b)(a + b)
            </div>
            <div className="px-2.5 py-1.5 rounded-lg bg-slate-950/75 border border-white/10 backdrop-blur-sm text-blue-200">
              (a ± b)² = a² ± 2ab + b²
            </div>
          </div>

          {/* Bottom Algebraic Fraction + Graph Formula Overlay */}
          <div className="absolute bottom-3.5 left-4 right-4 flex items-end justify-between gap-3">
            <div className="px-3 py-2 rounded-lg bg-slate-950/80 border border-white/10 backdrop-blur-sm flex items-center gap-2.5 font-mono text-xs text-white">
              <span className="inline-flex flex-col items-center leading-tight">
                <span className="border-b border-blue-300/70 pb-0.5 px-1">x² − 9</span>
                <span className="pt-0.5 px-1">x + 3</span>
              </span>
              <span className="text-blue-300">=</span>
              <span className="font-semibold text-blue-200">x − 3</span>
            </div>

            <div className="text-right">
              <div className="font-mono text-xs text-blue-200">y = ax² + bx + c</div>
              <div className="text-[11px] text-slate-300 mt-0.5">
                Алгебр · Геометр · Ажлын хуудас
              </div>
            </div>
          </div>
        </div>

        {/* Bottom 3 Functional Highlights */}
        <div className="relative z-10 grid sm:grid-cols-3 gap-5 pt-6 border-t border-slate-800 text-sm">
          <div>
            <div className="flex items-center gap-2 font-medium text-white">
              <BookOpenCheck className="w-4 h-4 text-blue-400 shrink-0" />
              <span>Гэрийн даалгавар</span>
            </div>
            <p className="mt-1 text-xs text-slate-400 leading-relaxed">
              Сэдэв бүрийн дасгал, оноо болон багшийн тэмдэглэл
            </p>
          </div>
          <div>
            <div className="flex items-center gap-2 font-medium text-white">
              <LineChart className="w-4 h-4 text-blue-400 shrink-0" />
              <span>Шалгалтын дүн</span>
            </div>
            <p className="mt-1 text-xs text-slate-400 leading-relaxed">
              Сэдвийн сорил, улирлын шалгалтын оноо ба ангийн дундаж
            </p>
          </div>
          <div>
            <div className="flex items-center gap-2 font-medium text-white">
              <CalendarCheck className="w-4 h-4 text-blue-400 shrink-0" />
              <span>Өдрийн ирц</span>
            </div>
            <p className="mt-1 text-xs text-slate-400 leading-relaxed">
              Ирсэн, хоцорсон, тасалсан, чөлөөтэй бүртгэл
            </p>
          </div>
        </div>
      </div>

      {/* Right Authentication Panel */}
      <div className="lg:col-span-6 flex items-center justify-center p-6 sm:p-12">
        <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-7 sm:p-9">
          <div className="mb-6">
            <h2 className="font-display text-2xl font-bold text-slate-900">
              Системд нэвтрэх
            </h2>
            <p className="mt-1.5 text-sm text-slate-500">
              Сурагч эсвэл багшийн эрхээ сонгон нэвтрэх нэр, нууц үгээрээ нэвтэрнэ үү.
            </p>
          </div>

          {/* Segmented Role Switcher */}
          <div
            role="tablist"
            aria-label="Хэрэглэгчийн төрөл"
            className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg mb-6"
          >
            <button
              type="button"
              role="tab"
              aria-selected={roleTab === 'student'}
              onClick={() => {
                setRoleTab('student');
                setError(null);
              }}
              className={`flex items-center justify-center gap-2 py-2.5 px-3 text-sm font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                roleTab === 'student'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <UserCheck className="w-4 h-4" />
              <span>Сурагч</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={roleTab === 'teacher'}
              onClick={() => {
                setRoleTab('teacher');
                setError(null);
              }}
              className={`flex items-center justify-center gap-2 py-2.5 px-3 text-sm font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                roleTab === 'teacher'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <KeyRound className="w-4 h-4" />
              <span>Багш</span>
            </button>
          </div>

          {error && (
            <div
              role="alert"
              className="mb-5 flex items-start gap-2.5 p-3.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-sm"
            >
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-rose-600" />
              <span>{error}</span>
            </div>
          )}

          {roleTab === 'teacher' ? (
            <div className="space-y-4">
              {teacherMode === 'login' ? (
                <form onSubmit={handleTeacherPasswordLogin} className="space-y-4">
                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1.5">
                      Багшийн нэвтрэх нэр
                    </label>
                    <input
                      type="text"
                      required
                      value={teacherUsername}
                      onChange={(e) => setTeacherUsername(e.target.value)}
                      placeholder="Ж: bagsh эсвэл нэвтрэх нэр"
                      autoComplete="username"
                      className="w-full px-3.5 py-2.5 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1.5">
                      Нууц үг
                    </label>
                    <div className="relative">
                      <input
                        type={showTeacherPwd ? 'text' : 'password'}
                        required
                        value={teacherPassword}
                        onChange={(e) => setTeacherPassword(e.target.value)}
                        placeholder="••••••••"
                        autoComplete="current-password"
                        className="w-full px-3.5 py-2.5 pr-10 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                      />
                      <button
                        type="button"
                        onClick={() => setShowTeacherPwd((v) => !v)}
                        aria-label="Нууц үг харах"
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                      >
                        {showTeacherPwd ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-2.5 px-4 bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer"
                  >
                    {loading ? 'Шалгаж байна...' : 'Багшаар нэвтрэх'}
                  </button>

                  <div className="text-center">
                    <button
                      type="button"
                      onClick={() => {
                        setTeacherMode('setup');
                        setError(null);
                      }}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 hover:text-blue-800 cursor-pointer"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      <span>Анх удаа багшийн нэвтрэх нэр, нууц үг үүсгэх</span>
                    </button>
                  </div>
                </form>
              ) : (
                <form onSubmit={handleTeacherInitialSetup} className="space-y-3.5">
                  <div className="p-3.5 rounded-lg bg-blue-50 border border-blue-200 text-xs text-blue-900 leading-relaxed">
                    Системийг анх удаа эхлүүлэх багшийн нэвтрэх нэр, нууц үгийг үүсгэнэ үү.
                    Хэрэв өмнө нь Google хаягаар орсон бол Google-ээр нэвтрээд{' '}
                    <strong>Сурагчид ба Тохиргоо</strong> хэсгээс нэвтрэх нэр нэмнэ үү.
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Багшийн нэр
                      </label>
                      <input
                        type="text"
                        required
                        value={setupTeacherName}
                        onChange={(e) => setSetupTeacherName(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Системийн гарчиг
                      </label>
                      <input
                        type="text"
                        required
                        value={setupClassTitle}
                        onChange={(e) => setSetupClassTitle(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Багшийн нэвтрэх нэр
                    </label>
                    <input
                      type="text"
                      required
                      value={teacherUsername}
                      onChange={(e) => setTeacherUsername(e.target.value)}
                      placeholder="Ж: bagsh"
                      autoComplete="username"
                      className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Нууц үг (6+ тэмдэгт)
                    </label>
                    <div className="relative">
                      <input
                        type={showTeacherPwd ? 'text' : 'password'}
                        required
                        minLength={6}
                        value={teacherPassword}
                        onChange={(e) => setTeacherPassword(e.target.value)}
                        placeholder="Хамгийн багадаа 6 тэмдэгт"
                        autoComplete="new-password"
                        className="w-full px-3 py-2 pr-10 text-sm border border-slate-300 rounded-lg"
                      />
                      <button
                        type="button"
                        onClick={() => setShowTeacherPwd((v) => !v)}
                        aria-label="Нууц үг харах"
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                      >
                        {showTeacherPwd ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-2.5 px-4 bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer"
                  >
                    {loading ? 'Үүсгэж байна...' : 'Багшийн бүртгэл үүсгээд нэвтрэх'}
                  </button>

                  <div className="text-center">
                    <button
                      type="button"
                      onClick={() => {
                        setTeacherMode('login');
                        setError(null);
                      }}
                      className="text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                    >
                      Бүртгэлтэй бол нэвтрэх хэсэг рүү буцах
                    </button>
                  </div>
                </form>
              )}

              <div className="relative flex items-center py-1">
                <div className="flex-grow border-t border-slate-200" />
                <span className="mx-3 shrink text-xs text-slate-400">эсвэл</span>
                <div className="flex-grow border-t border-slate-200" />
              </div>

              <div className="space-y-2.5">
                {firebaseUser && (
                  <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
                    Одоо <strong className="font-mono">{firebaseUser.email}</strong> хаягаар
                    нэвтэрсэн байна.
                  </div>
                )}

                <button
                  type="button"
                  disabled={loading}
                  onClick={() => handleGoogleSignIn('teacher')}
                  className="w-full py-2.5 px-4 bg-slate-100 hover:bg-slate-200 disabled:opacity-60 text-slate-800 text-sm font-medium rounded-lg transition-colors cursor-pointer inline-flex items-center justify-center gap-2"
                >
                  <ShieldCheck className="w-4 h-4 text-blue-700" />
                  <span>
                    {firebaseUser ? 'Өөр Google хаягаар нэвтрэх' : 'Google хаягаар нэвтрэх'}
                  </span>
                </button>
                <p className="text-[11px] text-slate-400 text-center">
                  Зөвшөөрөгдсөн Google хаяг:{' '}
                  <span className="font-mono text-slate-500">{BOOTSTRAP_TEACHER_EMAIL}</span>
                </p>
              </div>
            </div>
          ) : firebaseUser ? (
            <form onSubmit={handleClaimStudentSubmit} className="space-y-4">
              <div className="p-3.5 rounded-lg bg-blue-50 border border-blue-200 text-xs text-blue-900 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium truncate">
                    Google: <span className="font-mono">{firebaseUser.email}</span>
                  </span>
                  <button
                    type="button"
                    onClick={handleSwitchAccount}
                    className="inline-flex items-center gap-1 text-blue-700 hover:text-blue-900 font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <LogOut className="w-3 h-3" />
                    <span>Гарах</span>
                  </button>
                </div>
                <p className="text-blue-800/90 leading-relaxed">
                  Энэ Google хаяг сурагчийн бүртгэлтэй холбогдоогүй байна. Нэвтрэх код болон
                  нууц үгээрээ шууд нэвтрэхийн тулд дээрх &quot;Гарах&quot; товчийг дарна уу.
                </p>
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5">
                  Сурагчийн нэвтрэх код
                </label>
                <input
                  type="text"
                  required
                  value={studentCode}
                  onChange={(e) => setStudentCode(e.target.value)}
                  placeholder="Ж: 8B-01"
                  autoComplete="username"
                  className="w-full px-3.5 py-2.5 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5">
                  Багшаас өгсөн нууц үг
                </label>
                <div className="relative">
                  <input
                    type={showStudentPwd ? 'text' : 'password'}
                    required
                    value={studentPassword}
                    onChange={(e) => setStudentPassword(e.target.value)}
                    placeholder="••••••••"
                    autoComplete="current-password"
                    className="w-full px-3.5 py-2.5 pr-10 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                  />
                  <button
                    type="button"
                    onClick={() => setShowStudentPwd((v) => !v)}
                    aria-label="Нууц үг харах"
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    {showStudentPwd ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 px-4 bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer"
              >
                {loading ? 'Холбож байна...' : 'Бүртгэлээ холбоод нэвтрэх'}
              </button>
            </form>
          ) : (
            <div className="space-y-4">
              <form onSubmit={handleStudentPasswordLogin} className="space-y-4">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1.5">
                    Сурагчийн нэвтрэх нэр / код
                  </label>
                  <input
                    type="text"
                    required
                    value={studentCode}
                    onChange={(e) => setStudentCode(e.target.value)}
                    placeholder="Ж: 8B-01 эсвэл сурагчийн код"
                    autoComplete="username"
                    className="w-full px-3.5 py-2.5 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1.5">
                    Нууц үг
                  </label>
                  <div className="relative">
                    <input
                      type={showStudentPwd ? 'text' : 'password'}
                      required
                      value={studentPassword}
                      onChange={(e) => setStudentPassword(e.target.value)}
                      placeholder="••••••••"
                      autoComplete="current-password"
                      className="w-full px-3.5 py-2.5 pr-10 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                    />
                    <button
                      type="button"
                      onClick={() => setShowStudentPwd((v) => !v)}
                      aria-label="Нууц үг харах"
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                    >
                      {showStudentPwd ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 px-4 bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer"
                >
                  {loading ? 'Нэвтэрч байна...' : 'Сурагчаар нэвтрэх'}
                </button>
              </form>

              <p className="text-xs text-slate-500 text-center">
                Багшаас өгсөн нэвтрэх код болон нууц үгээ ашиглана уу.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
