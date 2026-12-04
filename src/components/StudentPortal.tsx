import {useCallback, useEffect, useMemo, useState} from 'react';
import type {FormEvent} from 'react';
import {
  AlertCircle,
  BookOpenCheck,
  CalendarCheck,
  CheckCircle2,
  FileSpreadsheet,
  GraduationCap,
  KeyRound,
  LogOut,
  Trophy,
  X,
} from 'lucide-react';
import {apiFetch} from '../lib/api';
import {
  calculateStudentSummary,
  DEFAULT_TEAM_NAMES,
  formatMnDate,
} from '../lib/progress';
import type {StudentProgressData} from '../types';
import {
  AttendanceStatusDisplay,
  HomeworkStatusDisplay,
  StandingDisplay,
} from './StatusText';
import {StudentWorksheetRunner} from './student/StudentWorksheetRunner';

interface StudentPortalProps {
  token: string;
  onLogout: () => void;
}

export function StudentPortal({token, onLogout}: StudentPortalProps) {
  const [data, setData] = useState<StudentProgressData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'topics' | 'worksheets' | 'attendance'>('topics');
  const [selectedTopicId, setSelectedTopicId] = useState<number | 'all'>('all');

  // Password change modal
  const [showPwdModal, setShowPwdModal] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [pwdError, setPwdError] = useState<string | null>(null);
  const [pwdSuccess, setPwdSuccess] = useState(false);
  const [pwdSaving, setPwdSaving] = useState(false);

  const loadProgress = useCallback(async () => {
    const res = await apiFetch<StudentProgressData>('/api/student/progress', {token});
    setData(res);
  }, [token]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    loadProgress()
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
  }, [loadProgress]);

  const summary = useMemo(() => {
    if (!data) return null;
    const subs = data.homeworks
      .map((h) => h.submission)
      .filter((s): s is NonNullable<typeof s> => s !== null);
    const examRes = data.exams
      .map((e) => e.result)
      .filter((r): r is NonNullable<typeof r> => r !== null);
    return calculateStudentSummary(
      data.student.id,
      data.homeworks,
      subs,
      data.exams,
      examRes,
      data.attendance,
    );
  }, [data]);

  const myActivityTotal = useMemo(() => {
    if (!data) return 0;
    return data.activityScores.reduce((acc, item) => acc + item.points, 0);
  }, [data]);

  async function handleChangePassword(e: FormEvent) {
    e.preventDefault();
    setPwdError(null);
    setPwdSuccess(false);
    setPwdSaving(true);
    try {
      await apiFetch('/api/auth/change-password', {
        method: 'POST',
        token,
        body: {currentPassword, newPassword},
      });
      setPwdSuccess(true);
      setCurrentPassword('');
      setNewPassword('');
    } catch (err) {
      setPwdError(err instanceof Error ? err.message : 'Нууц үг солиход алдаа гарлаа.');
    } finally {
      setPwdSaving(false);
    }
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F7F8FA] p-6 sm:p-10">
        <div className="max-w-6xl mx-auto space-y-6 animate-pulse">
          <div className="h-14 bg-white border border-slate-200 rounded-xl" />
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
            <div className="h-24 bg-white border border-slate-200 rounded-xl" />
            <div className="h-24 bg-white border border-slate-200 rounded-xl" />
            <div className="h-24 bg-white border border-slate-200 rounded-xl" />
            <div className="h-24 bg-white border border-slate-200 rounded-xl" />
          </div>
          <div className="h-80 bg-white border border-slate-200 rounded-xl" />
        </div>
      </div>
    );
  }

  if (error || !data || !summary) {
    return (
      <div className="min-h-screen bg-[#F7F8FA] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-xl p-6 text-center">
          <AlertCircle className="w-8 h-8 text-rose-600 mx-auto mb-3" />
          <p className="text-sm text-slate-700">{error || 'Өгөгдөл олдсонгүй.'}</p>
          <button
            type="button"
            onClick={onLogout}
            className="mt-4 px-4 py-2 bg-slate-900 text-white text-sm font-medium rounded-lg cursor-pointer"
          >
            Буцах
          </button>
        </div>
      </div>
    );
  }

  const topicMap = new Map(data.topics.map((t) => [t.id, t]));
  const visibleTopics =
    selectedTopicId === 'all'
      ? data.topics
      : data.topics.filter((t) => t.id === selectedTopicId);

  return (
    <div className="min-h-screen bg-[#F7F8FA] text-slate-900">
      {/* Top Bar Contract (3 zones) */}
      <header className="sticky top-0 z-30 bg-white border-b border-slate-200">
        <div className="max-w-6xl mx-auto px-4 sm:px-8 h-16 flex items-center justify-between gap-8">
          <div className="flex items-center gap-2.5 font-display text-base sm:text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
            <GraduationCap className="w-5 h-5 text-blue-700 shrink-0" />
            <span>Математикийн Явц</span>
          </div>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
            <button
              type="button"
              onClick={() => setActiveTab('topics')}
              className={`whitespace-nowrap shrink-0 py-1 transition-colors cursor-pointer ${
                activeTab === 'topics'
                  ? 'text-blue-700 border-b-2 border-blue-700'
                  : 'hover:text-slate-900'
              }`}
            >
              Сэдэв ба Шалгалт
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('worksheets')}
              className={`whitespace-nowrap shrink-0 py-1 transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
                activeTab === 'worksheets'
                  ? 'text-blue-700 border-b-2 border-blue-700'
                  : 'hover:text-slate-900'
              }`}
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Ажлын хуудас</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('attendance')}
              className={`whitespace-nowrap shrink-0 py-1 transition-colors cursor-pointer ${
                activeTab === 'attendance'
                  ? 'text-blue-700 border-b-2 border-blue-700'
                  : 'hover:text-slate-900'
              }`}
            >
              Өдрийн ирц
            </button>
            <button
              type="button"
              onClick={() => {
                setShowPwdModal(true);
                setPwdError(null);
                setPwdSuccess(false);
              }}
              className="whitespace-nowrap shrink-0 py-1 hover:text-slate-900 transition-colors cursor-pointer"
            >
              Нууц үг солих
            </button>
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Гарах</span>
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 sm:px-8 py-8 space-y-8">
        {/* Student Identity Banner */}
        <section className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-slate-200">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span>{data.settings.classTitle}</span>
              <span aria-hidden="true">·</span>
              <span>Багш: {data.settings.teacherName}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono">Код: {data.student.studentCode}</span>
              {data.student.teamNumber && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-semibold text-blue-700">
                    {data.teamNames[data.student.teamNumber] ||
                      DEFAULT_TEAM_NAMES[data.student.teamNumber]}
                  </span>
                </>
              )}
            </div>
            <h1 className="mt-1.5 font-display text-2xl sm:text-3xl font-bold text-slate-900">
              Сайн байна уу, {data.student.fullName}
            </h1>
          </div>
          <div className="flex items-center gap-3">
            <StandingDisplay standing={summary.standing} label={`Ерөнхий үнэлгээ: ${summary.standingLabel}`} />
          </div>
        </section>

        {/* Mobile Nav Switcher */}
        <div className="md:hidden grid grid-cols-4 gap-1 p-1 bg-slate-200/70 rounded-lg">
          <button
            type="button"
            onClick={() => setActiveTab('topics')}
            className={`py-2 px-1.5 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer ${
              activeTab === 'topics' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            Сэдэв
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('worksheets')}
            className={`py-2 px-1.5 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer ${
              activeTab === 'worksheets' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            Хуудас
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('attendance')}
            className={`py-2 px-1.5 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer ${
              activeTab === 'attendance' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            Ирц
          </button>
          <button
            type="button"
            onClick={() => setShowPwdModal(true)}
            className="py-2 px-1.5 text-xs font-medium rounded-md text-slate-600 whitespace-nowrap cursor-pointer"
          >
            Нууц үг
          </button>
        </div>

        {/* 4 KPI Strip */}
        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <div className="text-xs font-medium text-slate-500">Гэрийн даалгавар</div>
            <div className="mt-2 font-mono tabular-nums text-2xl font-bold text-slate-900">
              {summary.hwRate !== null ? `${summary.hwRate}%` : '—'}
            </div>
            <div className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
              {summary.hwCompleted} / {summary.hwTotal} даалгавар үнэлэгдсэн
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <div className="text-xs font-medium text-slate-500">Шалгалтын дундаж</div>
            <div className="mt-2 font-mono tabular-nums text-2xl font-bold text-slate-900">
              {summary.examAvgPercent !== null ? `${summary.examAvgPercent}%` : '—'}
            </div>
            <div className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
              Нийт {summary.examCount} шалгалт өгсөн
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <div className="text-xs font-medium text-slate-500">Хичээлийн ирц</div>
            <div className="mt-2 font-mono tabular-nums text-2xl font-bold text-slate-900">
              {summary.attendanceRate !== null ? `${summary.attendanceRate}%` : '—'}
            </div>
            <div className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
              Ирсэн {summary.presentCount} · Хоцорсон {summary.lateCount} · Тас {summary.absentCount}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <div className="text-xs font-medium text-slate-500">Миний идэвхийн оноо</div>
            <div className="mt-2 font-mono tabular-nums text-2xl font-bold text-blue-700">
              {myActivityTotal}
            </div>
            <div className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
              {data.student.teamNumber
                ? data.teamNames[data.student.teamNumber] ||
                  DEFAULT_TEAM_NAMES[data.student.teamNumber]
                : `${data.topics.length} сэдэв судалж байна`}
            </div>
          </div>
        </section>

        {/* 4-Team Class Standings & Student Activity Breakdown */}
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Trophy className="w-4 h-4 text-blue-700 shrink-0" />
              <div>
                <h2 className="font-display text-sm sm:text-base font-bold text-slate-900">
                  {data.student.className} ангийн 4 багийн оноо (Идэвх ба Гэрийн даалгавар)
                </h2>
              </div>
            </div>
            <div className="text-xs text-slate-500">
              {data.student.teamNumber
                ? `Таны баг: ${
                    data.teamNames[data.student.teamNumber] ||
                    DEFAULT_TEAM_NAMES[data.student.teamNumber]
                  }`
                : 'Танд баг хараахан оноогоогүй байна'}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:gap-px bg-slate-200">
            {data.classTeamStandings.map((team) => {
              const isMine = data.student.teamNumber === team.teamNumber;
              return (
                <div
                  key={team.teamNumber}
                  className={`p-5 ${isMine ? 'bg-blue-50/60' : 'bg-white'}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`font-display text-sm font-bold ${
                        isMine ? 'text-blue-800' : 'text-slate-900'
                      }`}
                    >
                      {team.teamName}
                      {isMine ? ' (Миний баг)' : ''}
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
              );
            })}
          </div>

          {data.activityScores.length > 0 && (
            <div className="px-6 py-3.5 border-t border-slate-200 bg-slate-50/70">
              <div className="text-xs font-semibold text-slate-700 mb-2">
                Миний сүүлийн идэвхийн түүх
              </div>
              <div className="flex flex-wrap gap-3 text-xs">
                {data.activityScores.slice(0, 6).map((act) => (
                  <div
                    key={act.id}
                    className="inline-flex items-center gap-2 px-2.5 py-1 bg-white border border-slate-200 rounded-md"
                  >
                    <span className="font-mono text-slate-500">{formatMnDate(act.date)}</span>
                    <span
                      className={`font-mono font-bold ${
                        act.points > 0 ? 'text-emerald-700' : 'text-rose-700'
                      }`}
                    >
                      {act.points > 0 ? `+${act.points}` : act.points}
                    </span>
                    {act.note && <span className="text-slate-600">{act.note}</span>}
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        {activeTab === 'topics' ? (
          <section className="space-y-5">
            {/* Topic Filter Bar */}
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-2">
                <BookOpenCheck className="w-5 h-5 text-blue-700" />
                <h2 className="font-display text-lg font-bold text-slate-900">
                  Сэдэв бүрийн даалгавар ба шалгалт
                </h2>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setSelectedTopicId('all')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    selectedTopicId === 'all'
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300'
                  }`}
                >
                  Бүх сэдэв
                </button>
                {data.topics.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setSelectedTopicId(t.id)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      selectedTopicId === t.id
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    {String(t.orderIndex).padStart(2, '0')}. {t.title.split(' ')[0]}
                  </button>
                ))}
              </div>
            </div>

            {/* Topic Sections */}
            <div className="space-y-5">
              {visibleTopics.map((topic) => {
                const topicHws = data.homeworks.filter((h) => h.topicId === topic.id);
                const topicExams = data.exams.filter((e) => e.topicId === topic.id);

                return (
                  <div
                    key={topic.id}
                    className="bg-white border border-slate-200 rounded-xl overflow-hidden"
                  >
                    <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2 text-xs text-slate-500">
                          <span className="font-mono">
                            Сэдэв {String(topic.orderIndex).padStart(2, '0')}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{topic.quarter}</span>
                        </div>
                        <h3 className="mt-0.5 font-display text-base sm:text-lg font-bold text-slate-900">
                          {topic.title}
                        </h3>
                        {topic.description && (
                          <p className="mt-1 text-sm text-slate-500 max-w-2xl">
                            {topic.description}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-4 text-xs text-slate-500 font-mono tabular-nums">
                        <span>{topicHws.length} даалгавар</span>
                        <span aria-hidden="true">·</span>
                        <span>{topicExams.length} шалгалт</span>
                      </div>
                    </div>

                    {topicHws.length === 0 && topicExams.length === 0 ? (
                      <div className="px-6 py-5 text-sm text-slate-400">
                        Энэ сэдэвт одоогоор даалгавар болон шалгалт ороогүй байна.
                      </div>
                    ) : (
                      <div className="divide-y divide-slate-100">
                        {topicHws.map((hw) => (
                          <div
                            key={`hw-${hw.id}`}
                            className="px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/50 transition-colors"
                          >
                            <div>
                              <div className="flex items-center gap-2 text-xs text-slate-500">
                                <span className="font-medium text-slate-700">Гэрийн даалгавар</span>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono tabular-nums">
                                  Хугацаа: {formatMnDate(hw.dueDate)}
                                </span>
                              </div>
                              <div className="mt-0.5 text-sm font-semibold text-slate-900">
                                {hw.title}
                              </div>
                              {hw.submission?.note && (
                                <p className="mt-1 text-xs text-slate-500">
                                  Багшийн тэмдэглэл: {hw.submission.note}
                                </p>
                              )}
                            </div>

                            <div className="flex items-center gap-5 shrink-0">
                              <HomeworkStatusDisplay status={hw.submission?.status ?? null} />
                              <div className="text-right min-w-[72px]">
                                <span className="font-mono tabular-nums text-sm font-semibold text-slate-900">
                                  {typeof hw.submission?.score === 'number'
                                    ? `${hw.submission.score}`
                                    : '—'}
                                </span>
                                <span className="font-mono tabular-nums text-xs text-slate-400">
                                  /{hw.maxScore}
                                </span>
                              </div>
                            </div>
                          </div>
                        ))}

                        {topicExams.map((ex) => {
                          const pct =
                            ex.result && ex.maxScore > 0
                              ? Math.round((ex.result.score / ex.maxScore) * 100)
                              : null;
                          return (
                            <div
                              key={`ex-${ex.id}`}
                              className="px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-blue-50/25"
                            >
                              <div>
                                <div className="flex items-center gap-2 text-xs text-blue-700 font-medium">
                                  <span>Шалгалт</span>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-mono tabular-nums">
                                    {formatMnDate(ex.examDate)}
                                  </span>
                                  {ex.classAveragePercent !== null && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span className="text-slate-500 font-normal font-mono tabular-nums">
                                        Ангийн дундаж: {ex.classAveragePercent}%
                                      </span>
                                    </>
                                  )}
                                </div>
                                <div className="mt-0.5 text-sm font-semibold text-slate-900">
                                  {ex.title}
                                </div>
                                {ex.result?.note && (
                                  <p className="mt-1 text-xs text-slate-500">
                                    Багшийн тэмдэглэл: {ex.result.note}
                                  </p>
                                )}
                              </div>

                              <div className="flex items-center gap-4 shrink-0">
                                <div className="text-right">
                                  <span className="font-mono tabular-nums text-base font-bold text-slate-900">
                                    {ex.result ? ex.result.score : '—'}
                                  </span>
                                  <span className="font-mono tabular-nums text-xs text-slate-400">
                                    /{ex.maxScore}
                                  </span>
                                </div>
                                {pct !== null && (
                                  <span className="font-mono tabular-nums text-xs font-semibold text-blue-700 w-10 text-right">
                                    {pct}%
                                  </span>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        ) : activeTab === 'worksheets' ? (
          <StudentWorksheetRunner
            token={token}
            worksheets={data.worksheets}
            onSubmitted={loadProgress}
          />
        ) : (
          <section className="space-y-4">
            <div className="flex items-center gap-2">
              <CalendarCheck className="w-5 h-5 text-blue-700" />
              <h2 className="font-display text-lg font-bold text-slate-900">
                Өдөр өдрийн ирцийн бүртгэл
              </h2>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              {data.attendance.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-500">
                  Одоогоор ирцийн бүртгэл хийгдээгүй байна.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-sm">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
                        <th className="py-3 px-6">Огноо</th>
                        <th className="py-3 px-6">Орсон сэдэв</th>
                        <th className="py-3 px-6">Ирцийн төлөв</th>
                        <th className="py-3 px-6">Тэмдэглэл</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {data.attendance.map((rec) => {
                        const topic = rec.topicId ? topicMap.get(rec.topicId) : undefined;
                        return (
                          <tr key={rec.id} className="hover:bg-slate-50/60">
                            <td className="py-3 px-6 font-mono tabular-nums font-medium text-slate-900 whitespace-nowrap">
                              {formatMnDate(rec.date)}
                            </td>
                            <td className="py-3 px-6 text-slate-700">
                              {topic ? topic.title : 'Ерөнхий хичээл'}
                            </td>
                            <td className="py-3 px-6 whitespace-nowrap">
                              <AttendanceStatusDisplay status={rec.status} />
                            </td>
                            <td className="py-3 px-6 text-slate-500 text-xs">
                              {rec.note || '—'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </section>
        )}
      </main>

      {/* Change Password Modal */}
      {showPwdModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-6 shadow-xl">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200">
              <div className="flex items-center gap-2 font-display font-bold text-slate-900">
                <KeyRound className="w-4 h-4 text-blue-700" />
                <span>Нууц үг солих</span>
              </div>
              <button
                type="button"
                onClick={() => setShowPwdModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleChangePassword} className="mt-5 space-y-4">
              {pwdError && (
                <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800">
                  {pwdError}
                </div>
              )}
              {pwdSuccess && (
                <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>Нууц үг амжилттай шинэчлэгдлээ.</span>
                </div>
              )}

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5">
                  Одоогийн нууц үг
                </label>
                <input
                  type="password"
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5">
                  Шинэ нууц үг (4+ тэмдэгт)
                </label>
                <input
                  type="password"
                  required
                  minLength={4}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                />
              </div>

              <div className="flex justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setShowPwdModal(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                >
                  Хаах
                </button>
                <button
                  type="submit"
                  disabled={pwdSaving}
                  className="px-4 py-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-lg cursor-pointer"
                >
                  {pwdSaving ? 'Хадгалж байна...' : 'Шинэчлэх'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
