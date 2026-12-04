import {useState} from 'react';
import type {FormEvent} from 'react';
import {
  AlertCircle,
  BookOpenCheck,
  CalendarCheck,
  Eye,
  EyeOff,
  GraduationCap,
  KeyRound,
  LineChart,
  Lock,
  UserCheck,
} from 'lucide-react';
import {apiFetch} from '../lib/api';
import type {AuthStatusResponse, AuthUser} from '../types';

interface LoginViewProps {
  authStatus: AuthStatusResponse;
  onAuthenticated: (token: string, user: AuthUser) => void;
  onSetupCompleted: () => void;
}

export function LoginView({
  authStatus,
  onAuthenticated,
  onSetupCompleted,
}: LoginViewProps) {
  const [roleTab, setRoleTab] = useState<'student' | 'teacher'>(
    authStatus.needsTeacherSetup ? 'teacher' : 'student',
  );
  const [studentCode, setStudentCode] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // First-run teacher setup fields
  const [setupTeacherName, setSetupTeacherName] = useState(authStatus.teacherName);
  const [setupClassTitle, setSetupClassTitle] = useState(authStatus.classTitle);
  const [setupPassword, setSetupPassword] = useState('');
  const [setupConfirm, setSetupConfirm] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [imgFailed, setImgFailed] = useState(false);

  const isTeacherSetupMode = authStatus.needsTeacherSetup && roleTab === 'teacher';

  async function handleLoginSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const payload =
        roleTab === 'teacher'
          ? {role: 'teacher', password}
          : {role: 'student', studentCode: studentCode.trim(), password};

      const res = await apiFetch<{token: string; user: AuthUser}>('/api/auth/login', {
        method: 'POST',
        body: payload,
      });
      onAuthenticated(res.token, res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Нэвтрэхэд алдаа гарлаа.');
    } finally {
      setLoading(false);
    }
  }

  async function handleTeacherSetup(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (setupPassword.length < 6) {
      setError('Багшийн нууц үг хамгийн багадаа 6 тэмдэгт байх ёстой.');
      return;
    }
    if (setupPassword !== setupConfirm) {
      setError('Баталгаажуулах нууц үг таарахгүй байна.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiFetch<{token: string; user: AuthUser}>('/api/auth/setup-teacher', {
        method: 'POST',
        body: {
          teacherName: setupTeacherName.trim(),
          classTitle: setupClassTitle.trim(),
          password: setupPassword,
        },
      });
      onSetupCompleted();
      onAuthenticated(res.token, res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Тохируулахад алдаа гарлаа.');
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
            <span>{authStatus.classTitle}</span>
          </div>

          <h1 className="mt-6 font-display text-3xl sm:text-4xl font-bold tracking-tight text-white leading-[1.16] max-w-lg [text-wrap:balance]">
            Математикийн нэгдсэн систем
          </h1>

          <p className="mt-4 text-slate-300 text-base leading-relaxed max-w-lg">
            Багш ангийн бүх сурагчдын сэдэв бүрийн ахицыг бүрэн хянаж, сурагчид өөрийн нууц
            үгээр нэвтрэн ажлын хуудас, гэрийн даалгавар, шалгалтын дүн болон өдөр өдрийн ирцээ
            хялбар шалгах боломжтой.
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
              Та сурагч эсвэл багшийн эрхээ сонгон нууц үгээрээ нэвтэрнэ үү.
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

          {isTeacherSetupMode ? (
            <form onSubmit={handleTeacherSetup} className="space-y-4">
              <div className="p-3.5 rounded-lg bg-blue-50 border border-blue-200 text-xs text-blue-900 leading-relaxed">
                Анх удаа системд орж байна. Багшийн удирдлагын хэсгийг хамгаалах нууц үгээ
                тохируулснаар сурагчдын бүртгэл болон дүнг бүрэн удирдах боломжтой болно.
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5">
                  Багшийн нэр
                </label>
                <input
                  type="text"
                  required
                  value={setupTeacherName}
                  onChange={(e) => setSetupTeacherName(e.target.value)}
                  placeholder="Ж: Б. Сарантуяа"
                  className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5">
                  Анги ба хичээлийн нэр
                </label>
                <input
                  type="text"
                  required
                  value={setupClassTitle}
                  onChange={(e) => setSetupClassTitle(e.target.value)}
                  placeholder="Ж: 10А анги · Математик"
                  className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5">
                  Багшийн шинэ нууц үг
                </label>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    value={setupPassword}
                    onChange={(e) => setSetupPassword(e.target.value)}
                    placeholder="Хамгийн багадаа 6 тэмдэгт"
                    className="w-full px-3.5 py-2.5 pr-10 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label="Нууц үг харах"
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5">
                  Нууц үг давтах
                </label>
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={6}
                  value={setupConfirm}
                  onChange={(e) => setSetupConfirm(e.target.value)}
                  placeholder="Нууц үгээ дахин оруулна уу"
                  className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 px-4 bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer"
              >
                {loading ? 'Тохируулж байна...' : 'Багшийн нууц үг тохируулж нэвтрэх'}
              </button>
            </form>
          ) : (
            <form onSubmit={handleLoginSubmit} className="space-y-4">
              {roleTab === 'student' ? (
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1.5">
                    Сурагчийн нэвтрэх код
                  </label>
                  <input
                    type="text"
                    required
                    value={studentCode}
                    onChange={(e) => setStudentCode(e.target.value)}
                    placeholder="Ж: Нямдорж эсвэл 8Б-01"
                    autoComplete="username"
                    className="w-full px-3.5 py-2.5 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                  />
                  <p className="mt-1.5 text-xs text-slate-500">
                    Багшаас өгсөн нэвтрэх код болон нууц үгийг ашиглана уу.
                  </p>
                </div>
              ) : (
                <div className="flex items-center gap-2.5 p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600">
                  <Lock className="w-4 h-4 text-slate-500 shrink-0" />
                  <span>
                    <strong className="font-medium text-slate-800">{authStatus.teacherName}</strong>{' '}
                    эрхээр нэвтрэх
                  </span>
                </div>
              )}

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5">
                  Нууц үг
                </label>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    autoComplete="current-password"
                    className="w-full px-3.5 py-2.5 pr-10 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label="Нууц үг харах"
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 px-4 bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer"
              >
                {loading
                  ? 'Шалгаж байна...'
                  : roleTab === 'teacher'
                    ? 'Багшаар нэвтрэх'
                    : 'Сурагчаар нэвтрэх'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
