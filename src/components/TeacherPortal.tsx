import {useCallback, useEffect, useMemo, useState} from 'react';
import type {FormEvent} from 'react';
import {
  AlertCircle,
  BookOpenCheck,
  CalendarCheck,
  CheckCircle2,
  ClipboardList,
  FileSpreadsheet,
  GraduationCap,
  LayoutDashboard,
  LogOut,
  Menu,
  Search,
  Sparkles,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import {apiFetch} from '../lib/api';
import {calculateStudentSummary, calculateTeamStandings} from '../lib/progress';
import type {AuthUser, Student, TeacherDashboardData} from '../types';
import {StandingDisplay} from './StatusText';
import {StudentDetailModal} from './StudentDetailModal';
import {TeacherAttendanceView} from './teacher/TeacherAttendanceView';
import {TeacherExamsView} from './teacher/TeacherExamsView';
import {TeacherHomeworkView} from './teacher/TeacherHomeworkView';
import {TeacherStudentsView} from './teacher/TeacherStudentsView';
import {TeacherTeamsView} from './teacher/TeacherTeamsView';
import {TeacherWorksheetsView} from './teacher/TeacherWorksheetsView';

interface TeacherPortalProps {
  token: string;
  onLogout: () => void;
  onSwitchAccount?: (nextToken: string, nextUser: AuthUser) => void;
}

type TeacherNavTab =
  | 'overview'
  | 'teams'
  | 'homework'
  | 'worksheets'
  | 'exams'
  | 'attendance'
  | 'students';

export function TeacherPortal({token, onLogout, onSwitchAccount}: TeacherPortalProps) {
  const [data, setData] = useState<TeacherDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<TeacherNavTab>('overview');
  const [selectedClass, setSelectedClass] = useState<string>('all');
  const [focusedTopicId, setFocusedTopicId] = useState<number | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Overview filters
  const [searchQuery, setSearchQuery] = useState('');
  const [standingFilter, setStandingFilter] = useState<'all' | 'good' | 'attention' | 'risk'>('all');
  const [detailStudent, setDetailStudent] = useState<Student | null>(null);

  // Quick create class modal
  const [showQuickClassModal, setShowQuickClassModal] = useState(false);
  const [quickClassName, setQuickClassName] = useState('');
  const [quickClassDesc, setQuickClassDesc] = useState('');

  // Demo seed modal
  const [showSeedModal, setShowSeedModal] = useState(false);
  const [seedPassword, setSeedPassword] = useState('');
  const [seeding, setSeeding] = useState(false);

  // Toast feedback
  const [toast, setToast] = useState<{message: string; isError: boolean} | null>(null);

  const showToast = useCallback((message: string, isError = false) => {
    setToast({message, isError});
    setTimeout(() => {
      setToast((cur) => (cur?.message === message ? null : cur));
    }, 3500);
  }, []);

  const loadDashboard = useCallback(async () => {
    const res = await apiFetch<TeacherDashboardData>('/api/teacher/dashboard', {token});
    setData(res);
  }, [token]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    loadDashboard()
      .then(() => {
        if (active) setError(null);
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof Error ? err.message : 'Мэдээлэл ачаалахад алдаа гарлаа.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [loadDashboard]);

  async function handleSeedDemo(e: FormEvent) {
    e.preventDefault();
    setSeeding(true);
    try {
      const updated = await apiFetch<TeacherDashboardData>('/api/teacher/seed-demo', {
        method: 'POST',
        token,
        body: {defaultStudentPassword: seedPassword},
      });
      setData(updated);
      setShowSeedModal(false);
      setSeedPassword('');
      showToast('Жишээ ангийн 6 сурагч, даалгавар, шалгалт ба ирц амжилттай үүслээ.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Өгөгдөл үүсгэхэд алдаа гарлаа.', true);
    } finally {
      setSeeding(false);
    }
  }

  async function handleQuickCreateClass(e: FormEvent) {
    e.preventDefault();
    try {
      const created = await apiFetch<{name: string}>('/api/teacher/classes', {
        method: 'POST',
        token,
        body: {name: quickClassName.trim(), description: quickClassDesc.trim()},
      });
      setShowQuickClassModal(false);
      setQuickClassName('');
      setQuickClassDesc('');
      await loadDashboard();
      setSelectedClass(created.name);
      showToast(`${created.name} анги үүслээ.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Анги үүсгэхэд алдаа гарлаа.', true);
    }
  }

  async function handlePreviewStudent(studentId: number) {
    if (!onSwitchAccount) return;
    try {
      const res = await apiFetch<{token: string; user: AuthUser}>(
        `/api/teacher/preview-student/${studentId}`,
        {method: 'POST', token},
      );
      onSwitchAccount(res.token, res.user);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Сурагчийн эрхээр ороход алдаа гарлаа.', true);
    }
  }

  const scopedStudents = useMemo(() => {
    if (!data) return [];
    if (selectedClass === 'all') return data.students;
    return data.students.filter((s) => s.className === selectedClass);
  }, [data, selectedClass]);

  const scopedTopics = useMemo(() => {
    if (!data) return [];
    if (selectedClass === 'all') return data.topics;
    return data.topics.filter((t) => !t.className || t.className === selectedClass);
  }, [data, selectedClass]);

  const scopedTopicIds = useMemo(
    () => new Set(scopedTopics.map((t) => t.id)),
    [scopedTopics],
  );

  const scopedStudentIds = useMemo(
    () => new Set(scopedStudents.map((s) => s.id)),
    [scopedStudents],
  );

  const scopedHomeworks = useMemo(() => {
    if (!data) return [];
    return data.homeworks.filter((h) => scopedTopicIds.has(h.topicId));
  }, [data, scopedTopicIds]);

  const scopedExams = useMemo(() => {
    if (!data) return [];
    return data.exams.filter((e) => scopedTopicIds.has(e.topicId));
  }, [data, scopedTopicIds]);

  const scopedAttendance = useMemo(() => {
    if (!data) return [];
    return data.attendance.filter((a) => scopedStudentIds.has(a.studentId));
  }, [data, scopedStudentIds]);

  const studentRows = useMemo(() => {
    if (!data) return [];
    return scopedStudents.map((st) => ({
      student: st,
      summary: calculateStudentSummary(
        st.id,
        scopedHomeworks,
        data.homeworkSubmissions,
        scopedExams,
        data.examResults,
        data.attendance,
      ),
    }));
  }, [data, scopedStudents, scopedHomeworks, scopedExams]);

  const classKpis = useMemo(() => {
    if (!data || studentRows.length === 0) {
      return {hwRate: null, examAvg: null, attendanceRate: null};
    }
    const hwVals = studentRows.map((r) => r.summary.hwRate).filter((v): v is number => v !== null);
    const exVals = studentRows
      .map((r) => r.summary.examAvgPercent)
      .filter((v): v is number => v !== null);
    const attVals = studentRows
      .map((r) => r.summary.attendanceRate)
      .filter((v): v is number => v !== null);

    return {
      hwRate: hwVals.length > 0 ? Math.round(hwVals.reduce((a, b) => a + b, 0) / hwVals.length) : null,
      examAvg: exVals.length > 0 ? Math.round(exVals.reduce((a, b) => a + b, 0) / exVals.length) : null,
      attendanceRate:
        attVals.length > 0 ? Math.round(attVals.reduce((a, b) => a + b, 0) / attVals.length) : null,
    };
  }, [data, studentRows]);

  const topicStats = useMemo(() => {
    if (!data) return [];
    return scopedTopics.map((topic) => {
      const tHws = scopedHomeworks.filter((h) => h.topicId === topic.id);
      const tHwIds = new Set(tHws.map((h) => h.id));
      const tSubs = data.homeworkSubmissions.filter(
        (s) => tHwIds.has(s.homeworkId) && scopedStudentIds.has(s.studentId) && s.status !== 'excused',
      );
      let hwPoints = 0;
      for (const s of tSubs) {
        if (s.status === 'completed') hwPoints += 1;
        else if (s.status === 'partial') hwPoints += 0.5;
      }
      const hwRate = tSubs.length > 0 ? Math.round((hwPoints / tSubs.length) * 100) : null;

      const tExams = scopedExams.filter((e) => e.topicId === topic.id);
      const tExamMap = new Map(tExams.map((e) => [e.id, e]));
      const tResults = data.examResults.filter(
        (r) => tExamMap.has(r.examId) && scopedStudentIds.has(r.studentId),
      );
      let exSum = 0;
      for (const r of tResults) {
        const ex = tExamMap.get(r.examId)!;
        if (ex.maxScore > 0) exSum += (r.score / ex.maxScore) * 100;
      }
      const examAvg = tResults.length > 0 ? Math.round(exSum / tResults.length) : null;

      return {
        topic,
        hwCount: tHws.length,
        examCount: tExams.length,
        hwRate,
        examAvg,
      };
    });
  }, [data, scopedTopics, scopedHomeworks, scopedExams, scopedStudentIds]);

  const teamStandings = useMemo(() => {
    if (!data) return [];
    return calculateTeamStandings(
      scopedStudents,
      scopedHomeworks,
      data.homeworkSubmissions,
      data.activityScores,
      data.teamNames,
    );
  }, [data, scopedStudents, scopedHomeworks]);

  const activityTotalByStudent = useMemo(() => {
    const map = new Map<number, number>();
    if (!data) return map;
    for (const act of data.activityScores) {
      map.set(act.studentId, (map.get(act.studentId) ?? 0) + act.points);
    }
    return map;
  }, [data]);

  const filteredStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return studentRows.filter(({student, summary}) => {
      if (standingFilter !== 'all' && summary.standing !== standingFilter) return false;
      if (!q) return true;
      return (
        student.fullName.toLowerCase().includes(q) ||
        student.studentCode.toLowerCase().includes(q)
      );
    });
  }, [studentRows, searchQuery, standingFilter]);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F7F8FA] p-8">
        <div className="max-w-7xl mx-auto space-y-6 animate-pulse">
          <div className="h-14 bg-white border border-slate-200 rounded-xl" />
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
            <div className="h-24 bg-white border border-slate-200 rounded-xl" />
            <div className="h-24 bg-white border border-slate-200 rounded-xl" />
            <div className="h-24 bg-white border border-slate-200 rounded-xl" />
            <div className="h-24 bg-white border border-slate-200 rounded-xl" />
          </div>
          <div className="h-96 bg-white border border-slate-200 rounded-xl" />
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="min-h-screen bg-[#F7F8FA] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-xl p-6 text-center">
          <AlertCircle className="w-8 h-8 text-rose-600 mx-auto mb-3" />
          <p className="text-sm text-slate-700">{error || 'Алдаа гарлаа.'}</p>
          <button
            type="button"
            onClick={onLogout}
            className="mt-4 px-4 py-2 bg-slate-900 text-white text-sm font-medium rounded-lg cursor-pointer"
          >
            Дахин нэвтрэх
          </button>
        </div>
      </div>
    );
  }

  const navItems: {id: TeacherNavTab; label: string; icon: typeof LayoutDashboard}[] = [
    {id: 'overview', label: 'Ерөнхий тойм', icon: LayoutDashboard},
    {id: 'teams', label: 'Багууд ба Идэвх', icon: Trophy},
    {id: 'homework', label: 'Сэдэв ба Даалгавар', icon: BookOpenCheck},
    {id: 'worksheets', label: 'Ажлын хуудас', icon: FileSpreadsheet},
    {id: 'exams', label: 'Шалгалт ба Дүн', icon: ClipboardList},
    {id: 'attendance', label: 'Өдөр өдрийн ирц', icon: CalendarCheck},
    {id: 'students', label: 'Сурагчид ба Ангиуд', icon: Users},
  ];

  const activeNavLabel = navItems.find((n) => n.id === activeTab)?.label ?? '';

  return (
    <div className="min-h-screen bg-[#F7F8FA] text-slate-900 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 bg-white border-r border-slate-200 sticky top-0 h-screen">
        <div className="h-16 px-6 flex items-center gap-2.5 border-b border-slate-200">
          <GraduationCap className="w-5 h-5 text-blue-700 shrink-0" />
          <span className="font-display font-bold text-slate-900 tracking-tight truncate">
            Математик · Багш
          </span>
        </div>

        <div className="px-4 py-4 flex-1 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-blue-50 text-blue-800'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                }`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-blue-700' : 'text-slate-400'}`} />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </div>

        <div className="p-4 border-t border-slate-200 space-y-3">
          <div className="px-2">
            <div className="text-xs font-semibold text-slate-900 truncate">
              {data.settings.teacherName}
            </div>
            <div className="text-xs text-slate-500 truncate">{data.settings.classTitle}</div>
          </div>
          <button
            type="button"
            onClick={onLogout}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Системээс гарах</span>
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/40"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative z-10 w-64 bg-white h-full flex flex-col border-r border-slate-200">
            <div className="h-16 px-5 flex items-center justify-between border-b border-slate-200">
              <span className="font-display font-bold text-slate-900">Математик · Багш</span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-3 flex-1 space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium ${
                      active ? 'bg-blue-50 text-blue-800' : 'text-slate-600'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>
            <div className="p-4 border-t border-slate-200">
              <button
                type="button"
                onClick={onLogout}
                className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Гарах</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar */}
        <header className="sticky top-0 z-20 h-16 bg-white border-b border-slate-200 px-4 sm:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Цэс нээх"
              className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-slate-900"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-400 hidden sm:inline truncate">
                {data.settings.classTitle}
              </span>
              <span className="text-slate-300 hidden sm:inline">/</span>
              <h1 className="font-display font-bold text-slate-900 truncate">
                {activeNavLabel}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setActiveTab('attendance')}
              className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Өдрийн ирц
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('students')}
              className="px-3.5 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Сурагч нэмэх
            </button>
          </div>
        </header>

        {/* Viewport Body */}
        <main className="flex-1 p-4 sm:p-8 max-w-7xl w-full mx-auto space-y-6">
          {/* Class Switcher Bar */}
          <div className="no-print flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-slate-500 mr-1">Анги:</span>
              <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
                <button
                  type="button"
                  onClick={() => setSelectedClass('all')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    selectedClass === 'all'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Бүх анги ({data.students.length})
                </button>
                {data.classes.map((cls) => {
                  const count = data.students.filter((s) => s.className === cls.name).length;
                  const active = selectedClass === cls.name;
                  return (
                    <button
                      key={cls.id}
                      type="button"
                      onClick={() => setSelectedClass(cls.name)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                        active
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {cls.name} ({count})
                    </button>
                  );
                })}
              </div>
            </div>

            <button
              type="button"
              onClick={() => setShowQuickClassModal(true)}
              className="px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              + Шинэ анги
            </button>
          </div>

          {activeTab === 'overview' && (
            <>
              {/* Empty Class Onboarding Prompt */}
              {data.students.length === 0 && (
                <section className="bg-white border border-blue-200 rounded-xl p-6 flex flex-col md:flex-row md:items-center justify-between gap-5">
                  <div className="max-w-2xl">
                    <h2 className="font-display text-lg font-bold text-slate-900">
                      Ангийн сурагчдаа бүртгэж эхэлнэ үү
                    </h2>
                    <p className="mt-1 text-sm text-slate-600">
                      Анги бүрээр сурагчдаа нэмж сэдэв, ажлын хуудас, шалгалт болон ирцээ удирдаарай.
                      Системийг шууд турших бол жишээ өгөгдлийг үүсгэж болно.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setShowSeedModal(true)}
                      className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg whitespace-nowrap cursor-pointer"
                    >
                      <Sparkles className="w-4 h-4" />
                      <span>Жишээ ангийн өгөгдөл үүсгэх</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab('students')}
                      className="px-4 py-2.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg whitespace-nowrap cursor-pointer"
                    >
                      Сурагч ангиар нэмэх
                    </button>
                  </div>
                </section>
              )}

              {/* 4 KPI Strip */}
              <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <div className="text-xs font-medium text-slate-500">
                    {selectedClass === 'all' ? 'Нийт сурагч' : `${selectedClass} ангийн сурагч`}
                  </div>
                  <div className="mt-2 font-mono tabular-nums text-2xl font-bold text-slate-900">
                    {scopedStudents.length}
                  </div>
                  <div className="mt-1 text-xs text-slate-500">
                    {scopedTopics.length} бүлэг сэдэв идэвхтэй
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <div className="text-xs font-medium text-slate-500">
                    Гэрийн даалгаврын гүйцэтгэл
                  </div>
                  <div className="mt-2 font-mono tabular-nums text-2xl font-bold text-slate-900">
                    {classKpis.hwRate !== null ? `${classKpis.hwRate}%` : '—'}
                  </div>
                  <div className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
                    Нийт {scopedHomeworks.length} даалгавар
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <div className="text-xs font-medium text-slate-500">Шалгалтын дундаж</div>
                  <div className="mt-2 font-mono tabular-nums text-2xl font-bold text-slate-900">
                    {classKpis.examAvg !== null ? `${classKpis.examAvg}%` : '—'}
                  </div>
                  <div className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
                    Нийт {scopedExams.length} шалгалт
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <div className="text-xs font-medium text-slate-500">Ангийн ирцийн хувь</div>
                  <div className="mt-2 font-mono tabular-nums text-2xl font-bold text-slate-900">
                    {classKpis.attendanceRate !== null ? `${classKpis.attendanceRate}%` : '—'}
                  </div>
                  <div className="mt-1 text-xs text-slate-500">
                    Өдөр өдрийн бүртгэлээс
                  </div>
                </div>
              </section>

              {/* 4-Team Scoreboard Overview */}
              <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="font-display text-base font-bold text-slate-900">
                      4 багийн онооны тойм (Идэвх ба Гэрийн даалгавар)
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-500">
                      Баг бүрийн сурагчдын идэвхийн оноо болон гэрийн даалгаврын онооны нийлбэр.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('teams')}
                    className="px-3.5 py-2 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg whitespace-nowrap cursor-pointer"
                  >
                    Баг ба Идэвх удирдах
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 divide-y sm:divide-y-0 sm:gap-px bg-slate-200">
                  {teamStandings.map((team) => (
                    <div key={team.teamNumber} className="bg-white p-5">
                      <div className="flex items-center justify-between">
                        <span className="font-display text-sm font-bold text-slate-900">
                          {team.teamName}
                        </span>
                        <span className="text-xs font-mono tabular-nums text-slate-500">
                          {team.memberCount} сурагч
                        </span>
                      </div>
                      <div className="mt-3 grid grid-cols-3 gap-2">
                        <div>
                          <div className="text-[11px] text-slate-500">Идэвх</div>
                          <div className="font-mono tabular-nums text-base font-bold text-blue-700">
                            {team.activityTotal}
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] text-slate-500">Даалгавар</div>
                          <div className="font-mono tabular-nums text-base font-bold text-slate-900">
                            {team.homeworkTotal}
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="text-[11px] text-slate-500">Нийт</div>
                          <div className="font-mono tabular-nums text-base font-bold text-slate-900">
                            {team.combinedTotal}
                          </div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </section>

              {/* Topic-by-Topic Class Progress Table */}
              <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
                  <div>
                    <h2 className="font-display text-base font-bold text-slate-900">
                      Сэдэв сэдвийн ангийн явц
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-500">
                      Аль ч сэдэв дээр дарж тухайн сэдвийн гэрийн даалгаврыг шалгана уу.
                    </p>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-sm">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
                        <th className="py-3 px-6">Сэдэв</th>
                        <th className="py-3 px-4">Улирал</th>
                        <th className="py-3 px-4 text-right">Даалгавар</th>
                        <th className="py-3 px-4">Даалгаврын гүйцэтгэл</th>
                        <th className="py-3 px-4 text-right">Шалгалт</th>
                        <th className="py-3 px-6 text-right">Шалгалтын дундаж</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {topicStats.map(({topic, hwCount, examCount, hwRate, examAvg}) => (
                        <tr
                          key={topic.id}
                          onClick={() => {
                            setFocusedTopicId(topic.id);
                            setActiveTab('homework');
                          }}
                          className="hover:bg-slate-50/70 cursor-pointer transition-colors"
                        >
                          <td className="py-3.5 px-6">
                            <span className="font-mono text-xs text-slate-400 mr-2">
                              {String(topic.orderIndex).padStart(2, '0')}.
                            </span>
                            <span className="font-medium text-slate-900">{topic.title}</span>
                          </td>
                          <td className="py-3.5 px-4 text-xs text-slate-500 whitespace-nowrap">
                            {topic.quarter}
                          </td>
                          <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-700">
                            {hwCount}
                          </td>
                          <td className="py-3.5 px-4 min-w-[180px]">
                            {hwRate !== null ? (
                              <div className="flex items-center gap-3">
                                <div className="flex-1 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                                  <div
                                    className="h-full bg-blue-600 rounded-full"
                                    style={{width: `${hwRate}%`}}
                                  />
                                </div>
                                <span className="font-mono tabular-nums text-xs font-semibold text-slate-700 w-9 text-right">
                                  {hwRate}%
                                </span>
                              </div>
                            ) : (
                              <span className="text-xs text-slate-400">—</span>
                            )}
                          </td>
                          <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-700">
                            {examCount}
                          </td>
                          <td className="py-3.5 px-6 text-right font-mono tabular-nums font-semibold text-slate-900">
                            {examAvg !== null ? `${examAvg}%` : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>

              {/* Student Progress Matrix */}
              <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <h2 className="font-display text-base font-bold text-slate-900">
                      Сурагчдын нэгдсэн хяналт
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-500">
                      Сурагчийн мөр дээр дарж сэдэв бүрийн даалгавар, шалгалт ба ирцийг дэлгэрэнгүй харна уу.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Нэр эсвэл кодоор хайх..."
                        className="pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white w-48 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                      />
                    </div>

                    <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                      {(
                        [
                          ['all', 'Бүгд'],
                          ['good', 'Сайн'],
                          ['attention', 'Анхаарах'],
                          ['risk', 'Хоцрогдолтой'],
                        ] as const
                      ).map(([key, label]) => (
                        <button
                          key={key}
                          type="button"
                          onClick={() => setStandingFilter(key)}
                          className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                            standingFilter === key
                              ? 'bg-white text-slate-900 shadow-sm'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {filteredStudents.length === 0 ? (
                  <div className="p-10 text-center text-sm text-slate-500">
                    Тохирох сурагч олдсонгүй.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-sm">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
                          <th className="py-3 px-6">Код</th>
                          <th className="py-3 px-4">Сурагчийн нэр</th>
                          {selectedClass === 'all' && <th className="py-3 px-4">Анги</th>}
                          <th className="py-3 px-4">Баг</th>
                          <th className="py-3 px-4 text-right">Идэвх</th>
                          <th className="py-3 px-4 text-right">Даалгавар %</th>
                          <th className="py-3 px-4 text-right">Шалгалт дундаж</th>
                          <th className="py-3 px-4 text-right">Ирц %</th>
                          <th className="py-3 px-4">Ерөнхий төлөв</th>
                          <th className="py-3 px-6 text-right">Тайлан</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredStudents.map(({student, summary}) => {
                          const actScore = activityTotalByStudent.get(student.id) ?? 0;
                          return (
                            <tr
                              key={student.id}
                              onClick={() => setDetailStudent(student)}
                              className="hover:bg-slate-50/70 cursor-pointer transition-colors"
                            >
                              <td className="py-3.5 px-6 font-mono text-xs text-slate-500">
                                {student.studentCode}
                              </td>
                              <td className="py-3.5 px-4 font-medium text-slate-900">
                                {student.fullName}
                              </td>
                              {selectedClass === 'all' && (
                                <td className="py-3.5 px-4 text-xs text-slate-600 whitespace-nowrap">
                                  {student.className}
                                </td>
                              )}
                              <td className="py-3.5 px-4 text-xs text-slate-600 whitespace-nowrap">
                                {student.teamNumber
                                  ? data.teamNames[student.teamNumber] || `${student.teamNumber}-р баг`
                                  : '—'}
                              </td>
                              <td className="py-3.5 px-4 text-right font-mono tabular-nums font-semibold text-blue-700">
                                {actScore}
                              </td>
                              <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-800">
                                {summary.hwRate !== null ? `${summary.hwRate}%` : '—'}
                              </td>
                              <td className="py-3.5 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                                {summary.examAvgPercent !== null ? `${summary.examAvgPercent}%` : '—'}
                              </td>
                              <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-800">
                                {summary.attendanceRate !== null ? `${summary.attendanceRate}%` : '—'}
                              </td>
                              <td className="py-3.5 px-4 whitespace-nowrap">
                                <StandingDisplay
                                  standing={summary.standing}
                                  label={summary.standingLabel}
                                />
                              </td>
                              <td className="py-3.5 px-6 text-right">
                                <span className="text-xs font-medium text-blue-700 hover:underline">
                                  Дэлгэрэнгүй
                                </span>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </>
          )}

          {activeTab === 'teams' && (
            <TeacherTeamsView
              token={token}
              students={scopedStudents}
              topics={scopedTopics}
              homeworks={scopedHomeworks}
              homeworkSubmissions={data.homeworkSubmissions}
              activityScores={data.activityScores}
              teamNames={data.teamNames}
              onRefresh={loadDashboard}
              onToast={showToast}
            />
          )}

          {activeTab === 'homework' && (
            <TeacherHomeworkView
              token={token}
              classes={data.classes}
              selectedClass={selectedClass}
              topics={scopedTopics}
              homeworks={scopedHomeworks}
              submissions={data.homeworkSubmissions}
              students={scopedStudents}
              initialTopicId={focusedTopicId}
              onRefresh={loadDashboard}
              onToast={showToast}
            />
          )}

          {activeTab === 'exams' && (
            <TeacherExamsView
              token={token}
              topics={scopedTopics}
              exams={scopedExams}
              examResults={data.examResults}
              students={scopedStudents}
              onRefresh={loadDashboard}
              onToast={showToast}
            />
          )}

          {activeTab === 'attendance' && (
            <TeacherAttendanceView
              token={token}
              students={scopedStudents}
              topics={scopedTopics}
              attendance={scopedAttendance}
              onRefresh={loadDashboard}
              onToast={showToast}
            />
          )}

          {activeTab === 'worksheets' && (
            <TeacherWorksheetsView
              token={token}
              classes={data.classes}
              selectedClass={selectedClass}
              topics={scopedTopics}
              students={scopedStudents}
              worksheets={data.worksheets}
              worksheetProblems={data.worksheetProblems}
              worksheetSubmissions={data.worksheetSubmissions}
              onRefresh={loadDashboard}
              onToast={showToast}
            />
          )}

          {activeTab === 'students' && (
            <TeacherStudentsView
              token={token}
              classes={data.classes}
              students={data.students}
              teamNames={data.teamNames}
              selectedClass={selectedClass}
              onSelectClass={setSelectedClass}
              settings={data.settings}
              onRefresh={loadDashboard}
              onToast={showToast}
              onOpenSeedModal={() => setShowSeedModal(true)}
              onPreviewStudent={onSwitchAccount ? handlePreviewStudent : undefined}
            />
          )}
        </main>
      </div>

      {/* Student Detail Modal */}
      {detailStudent && (
        <StudentDetailModal
          student={detailStudent}
          topics={data.topics}
          homeworks={data.homeworks}
          homeworkSubmissions={data.homeworkSubmissions}
          exams={data.exams}
          examResults={data.examResults}
          attendance={data.attendance}
          onClose={() => setDetailStudent(null)}
        />
      )}

      {/* Quick Create Class Modal */}
      {showQuickClassModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-6 shadow-xl">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200">
              <h3 className="font-display font-bold text-slate-900">Шинэ анги үүсгэх</h3>
              <button
                type="button"
                onClick={() => setShowQuickClassModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleQuickCreateClass} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Ангийн нэр
                </label>
                <input
                  type="text"
                  required
                  value={quickClassName}
                  onChange={(e) => setQuickClassName(e.target.value)}
                  placeholder="Ж: 10Б эсвэл 11А"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Тайлбар (заавал биш)
                </label>
                <input
                  type="text"
                  value={quickClassDesc}
                  onChange={(e) => setQuickClassDesc(e.target.value)}
                  placeholder="Ж: Математикийн гүнзгийрүүлсэн бүлэг"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowQuickClassModal(false)}
                  className="px-4 py-2 text-xs font-medium bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                >
                  Цуцлах
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg cursor-pointer"
                >
                  Үүсгэх
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Demo Seed Modal */}
      {showSeedModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-6 shadow-xl">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200">
              <h3 className="font-display font-bold text-slate-900">
                Жишээ ангийн өгөгдөл үүсгэх
              </h3>
              <button
                type="button"
                onClick={() => setShowSeedModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSeedDemo} className="mt-4 space-y-4">
              <p className="text-sm text-slate-600 leading-relaxed">
                Энэ үйлдэл нь <span className="font-mono text-xs">10А</span> (4 сурагч) болон{' '}
                <span className="font-mono text-xs">10Б</span> (2 сурагч) ангийн 6 сурагч, 5
                гэрийн даалгавар, 2 шалгалт болон 6 өдрийн ирцийн өгөгдлийг үүсгэнэ.
              </p>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Жишээ сурагчдад оноох анхны нууц үг (4+ тэмдэгт)
                </label>
                <input
                  type="password"
                  required
                  minLength={4}
                  value={seedPassword}
                  onChange={(e) => setSeedPassword(e.target.value)}
                  placeholder="Сурагчаар шалгаж нэвтрэх нууц үг"
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowSeedModal(false)}
                  className="px-4 py-2 text-xs font-medium bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                >
                  Цуцлах
                </button>
                <button
                  type="submit"
                  disabled={seeding}
                  className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-lg cursor-pointer"
                >
                  {seeding ? 'Үүсгэж байна...' : 'Өгөгдөл үүсгэх'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          className={`fixed bottom-5 right-5 z-50 flex items-center gap-2.5 px-4 py-3 rounded-xl border shadow-lg text-sm font-medium ${
            toast.isError
              ? 'bg-rose-50 border-rose-200 text-rose-900'
              : 'bg-white border-slate-200 text-slate-900'
          }`}
        >
          {toast.isError ? (
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
          ) : (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          )}
          <span>{toast.message}</span>
        </div>
      )}
    </div>
  );
}
