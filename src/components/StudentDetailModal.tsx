import {useState} from 'react';
import {X} from 'lucide-react';
import {
  calculateStudentSummary,
  formatMnDate,
} from '../lib/progress';
import type {
  AttendanceRecord,
  Exam,
  ExamResult,
  Homework,
  HomeworkSubmission,
  Student,
  Topic,
} from '../types';
import {
  AttendanceStatusDisplay,
  HomeworkStatusDisplay,
  StandingDisplay,
} from './StatusText';

interface StudentDetailModalProps {
  student: Student;
  topics: Topic[];
  homeworks: Homework[];
  homeworkSubmissions: HomeworkSubmission[];
  exams: Exam[];
  examResults: ExamResult[];
  attendance: AttendanceRecord[];
  onClose: () => void;
}

export function StudentDetailModal({
  student,
  topics,
  homeworks,
  homeworkSubmissions,
  exams,
  examResults,
  attendance,
  onClose,
}: StudentDetailModalProps) {
  const [tab, setTab] = useState<'topics' | 'attendance'>('topics');

  const summary = calculateStudentSummary(
    student.id,
    homeworks,
    homeworkSubmissions,
    exams,
    examResults,
    attendance,
  );

  const subByHw = new Map(
    homeworkSubmissions
      .filter((s) => s.studentId === student.id)
      .map((s) => [s.homeworkId, s]),
  );
  const resByExam = new Map(
    examResults
      .filter((r) => r.studentId === student.id)
      .map((r) => [r.examId, r]),
  );
  const topicMap = new Map(topics.map((t) => [t.id, t]));
  const studentAttendance = attendance
    .filter((a) => a.studentId === student.id)
    .sort((a, b) => b.date.localeCompare(a.date));

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={`${student.fullName} дэлгэрэнгүй явц`}
    >
      <div className="w-full max-w-4xl max-h-[90vh] flex flex-col bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 px-6 py-5 border-b border-slate-200 bg-white">
          <div>
            <div className="flex items-center gap-2.5 text-xs text-slate-500">
              <span className="font-mono">{student.studentCode}</span>
              <span aria-hidden="true">·</span>
              <span>{student.className} анги</span>
              <span aria-hidden="true">·</span>
              <StandingDisplay standing={summary.standing} label={summary.standingLabel} />
            </div>
            <h2 className="mt-1 font-display text-xl font-bold text-slate-900">
              {student.fullName}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Хаах"
            className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Summary Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 border-b border-slate-200 bg-slate-50/70">
          <div className="px-5 py-3.5">
            <div className="text-xs text-slate-500">Гэрийн даалгавар</div>
            <div className="mt-1 font-mono tabular-nums text-lg font-semibold text-slate-900">
              {summary.hwRate !== null ? `${summary.hwRate}%` : '—'}
            </div>
          </div>
          <div className="px-5 py-3.5">
            <div className="text-xs text-slate-500">Шалгалтын дундаж</div>
            <div className="mt-1 font-mono tabular-nums text-lg font-semibold text-slate-900">
              {summary.examAvgPercent !== null ? `${summary.examAvgPercent}%` : '—'}
            </div>
          </div>
          <div className="px-5 py-3.5">
            <div className="text-xs text-slate-500">Ирцийн хувь</div>
            <div className="mt-1 font-mono tabular-nums text-lg font-semibold text-slate-900">
              {summary.attendanceRate !== null ? `${summary.attendanceRate}%` : '—'}
            </div>
          </div>
          <div className="px-5 py-3.5">
            <div className="text-xs text-slate-500">Ирсэн / Тасалсан</div>
            <div className="mt-1 font-mono tabular-nums text-lg font-semibold text-slate-900">
              {summary.presentCount} / {summary.absentCount}
            </div>
          </div>
        </div>

        {/* Sub-nav */}
        <div className="px-6 pt-4 border-b border-slate-200 flex items-center gap-2 bg-white">
          <button
            type="button"
            onClick={() => setTab('topics')}
            className={`px-3.5 py-2 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              tab === 'topics'
                ? 'border-blue-700 text-blue-700'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            Сэдэв сэдвийн даалгавар ба шалгалт
          </button>
          <button
            type="button"
            onClick={() => setTab('attendance')}
            className={`px-3.5 py-2 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              tab === 'attendance'
                ? 'border-blue-700 text-blue-700'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            Өдөр өдрийн ирц ({studentAttendance.length})
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {tab === 'topics' ? (
            topics.length === 0 ? (
              <p className="text-sm text-slate-500">Бүртгэлтэй сэдэв алга.</p>
            ) : (
              topics.map((topic) => {
                const tHws = homeworks.filter((h) => h.topicId === topic.id);
                const tExams = exams.filter((e) => e.topicId === topic.id);

                return (
                  <section
                    key={topic.id}
                    className="border border-slate-200 rounded-lg overflow-hidden"
                  >
                    <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="text-xs text-slate-500 mr-2 font-mono">
                          {String(topic.orderIndex).padStart(2, '0')}.
                        </span>
                        <span className="font-display font-semibold text-slate-900 text-sm">
                          {topic.title}
                        </span>
                      </div>
                      <span className="text-xs text-slate-500">{topic.quarter}</span>
                    </div>

                    <div className="divide-y divide-slate-100">
                      {tHws.length === 0 && tExams.length === 0 && (
                        <div className="px-4 py-3 text-xs text-slate-400">
                          Энэ сэдэвт даалгавар эсвэл шалгалт хараахан бүртгэгдээгүй байна.
                        </div>
                      )}

                      {tHws.map((hw) => {
                        const sub = subByHw.get(hw.id);
                        return (
                          <div
                            key={`hw-${hw.id}`}
                            className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-sm"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 text-xs text-slate-500">
                                <span>Гэрийн даалгавар</span>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono tabular-nums">
                                  Хугацаа: {formatMnDate(hw.dueDate)}
                                </span>
                              </div>
                              <div className="font-medium text-slate-900 mt-0.5">{hw.title}</div>
                              {sub?.note && (
                                <div className="text-xs text-slate-500 mt-0.5">
                                  Тэмдэглэл: {sub.note}
                                </div>
                              )}
                            </div>
                            <div className="flex items-center gap-4 shrink-0">
                              <HomeworkStatusDisplay status={sub?.status ?? null} />
                              <span className="font-mono tabular-nums text-sm font-medium text-slate-900 w-16 text-right">
                                {typeof sub?.score === 'number'
                                  ? `${sub.score}/${hw.maxScore}`
                                  : `—/${hw.maxScore}`}
                              </span>
                            </div>
                          </div>
                        );
                      })}

                      {tExams.map((ex) => {
                        const res = resByExam.get(ex.id);
                        const pct =
                          res && ex.maxScore > 0
                            ? Math.round((res.score / ex.maxScore) * 100)
                            : null;
                        return (
                          <div
                            key={`ex-${ex.id}`}
                            className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-sm bg-blue-50/30"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 text-xs text-blue-700 font-medium">
                                <span>Шалгалт</span>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono tabular-nums">
                                  {formatMnDate(ex.examDate)}
                                </span>
                              </div>
                              <div className="font-medium text-slate-900 mt-0.5">{ex.title}</div>
                              {res?.note && (
                                <div className="text-xs text-slate-500 mt-0.5">
                                  Тэмдэглэл: {res.note}
                                </div>
                              )}
                            </div>
                            <div className="flex items-center gap-3 shrink-0">
                              <span className="font-mono tabular-nums text-sm font-semibold text-slate-900">
                                {res ? `${res.score}/${ex.maxScore}` : `—/${ex.maxScore}`}
                              </span>
                              {pct !== null && (
                                <span className="font-mono tabular-nums text-xs text-slate-600 w-10 text-right">
                                  {pct}%
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                );
              })
            )
          ) : studentAttendance.length === 0 ? (
            <p className="text-sm text-slate-500">Ирцийн бүртгэл олдсонгүй.</p>
          ) : (
            <div className="border border-slate-200 rounded-lg overflow-hidden">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500 font-medium">
                    <th className="py-2.5 px-4">Огноо</th>
                    <th className="py-2.5 px-4">Судалсан сэдэв</th>
                    <th className="py-2.5 px-4">Төлөв</th>
                    <th className="py-2.5 px-4">Тэмдэглэл</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {studentAttendance.map((rec) => {
                    const topic = rec.topicId ? topicMap.get(rec.topicId) : undefined;
                    return (
                      <tr key={rec.id} className="hover:bg-slate-50/60">
                        <td className="py-2.5 px-4 font-mono tabular-nums text-slate-900 whitespace-nowrap">
                          {formatMnDate(rec.date)}
                        </td>
                        <td className="py-2.5 px-4 text-slate-600">
                          {topic ? topic.title : 'Ерөнхий хичээл'}
                        </td>
                        <td className="py-2.5 px-4 whitespace-nowrap">
                          <AttendanceStatusDisplay status={rec.status} />
                        </td>
                        <td className="py-2.5 px-4 text-slate-500 text-xs">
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
      </div>
    </div>
  );
}
