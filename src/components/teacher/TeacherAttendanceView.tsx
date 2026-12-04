import {useEffect, useMemo, useState} from 'react';
import {Check, Save} from 'lucide-react';
import {apiFetch} from '../../lib/api';
import {
  ATTENDANCE_STATUS_META,
  formatMnDate,
  getTodayIso,
} from '../../lib/progress';
import type {
  AttendanceRecord,
  AttendanceStatus,
  Student,
  Topic,
} from '../../types';

interface TeacherAttendanceViewProps {
  token: string;
  students: Student[];
  topics: Topic[];
  attendance: AttendanceRecord[];
  onRefresh: () => Promise<void>;
  onToast: (msg: string, isError?: boolean) => void;
}

interface DraftAttendance {
  status: AttendanceStatus;
  note: string;
}

export function TeacherAttendanceView({
  token,
  students,
  topics,
  attendance,
  onRefresh,
  onToast,
}: TeacherAttendanceViewProps) {
  const [mode, setMode] = useState<'daily' | 'matrix'>('daily');
  const [selectedDate, setSelectedDate] = useState(getTodayIso());
  const [selectedTopicId, setSelectedTopicId] = useState<string>(
    topics[0] ? String(topics[0].id) : '',
  );
  const [drafts, setDrafts] = useState<Record<number, DraftAttendance>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const existingForDate = attendance.filter((a) => a.date === selectedDate);
    if (existingForDate.length > 0 && existingForDate[0].topicId) {
      setSelectedTopicId(String(existingForDate[0].topicId));
    }
    const map = new Map(existingForDate.map((a) => [a.studentId, a]));
    const next: Record<number, DraftAttendance> = {};
    for (const st of students) {
      const rec = map.get(st.id);
      next[st.id] = {
        status: rec?.status ?? 'present',
        note: rec?.note ?? '',
      };
    }
    setDrafts(next);
  }, [selectedDate, students, attendance]);

  const recordedDates = useMemo(() => {
    const set = new Set(attendance.map((a) => a.date));
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [attendance]);

  const attendanceLookup = useMemo(() => {
    const map = new Map<string, AttendanceRecord>();
    for (const rec of attendance) {
      map.set(`${rec.studentId}:${rec.date}`, rec);
    }
    return map;
  }, [attendance]);

  function markAllPresent() {
    setDrafts((prev) => {
      const next: Record<number, DraftAttendance> = {...prev};
      for (const st of students) {
        next[st.id] = {
          status: 'present',
          note: next[st.id]?.note ?? '',
        };
      }
      return next;
    });
  }

  async function handleSaveAttendance() {
    if (students.length === 0) return;
    setSaving(true);
    try {
      const records = students.map((st) => {
        const d = drafts[st.id] ?? {status: 'present', note: ''};
        return {
          studentId: st.id,
          date: selectedDate,
          topicId: selectedTopicId ? Number(selectedTopicId) : null,
          status: d.status,
          note: d.note.trim(),
        };
      });
      await apiFetch('/api/teacher/attendance', {
        method: 'PUT',
        token,
        body: {records},
      });
      await onRefresh();
      onToast(`${formatMnDate(selectedDate)} өдрийн ирц хадгалагдлаа.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Ирц хадгалахад алдаа гарлаа.', true);
    } finally {
      setSaving(false);
    }
  }

  const dailySummary = useMemo(() => {
    let present = 0;
    let late = 0;
    let absent = 0;
    let excused = 0;
    for (const st of students) {
      const s = drafts[st.id]?.status ?? 'present';
      if (s === 'present') present += 1;
      else if (s === 'late') late += 1;
      else if (s === 'absent') absent += 1;
      else excused += 1;
    }
    return {present, late, absent, excused};
  }, [students, drafts]);

  return (
    <div className="space-y-5">
      {/* Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
          <button
            type="button"
            onClick={() => setMode('daily')}
            className={`px-3.5 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              mode === 'daily'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Өдрийн ирц бүртгэх
          </button>
          <button
            type="button"
            onClick={() => setMode('matrix')}
            className={`px-3.5 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              mode === 'matrix'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Ирцийн түүх ({recordedDates.length} өдөр)
          </button>
        </div>

        {mode === 'daily' && (
          <div className="flex flex-wrap items-center gap-3">
            <div className="text-xs text-slate-500 font-mono tabular-nums">
              Ирсэн {dailySummary.present} · Хоцорсон {dailySummary.late} · Тас{' '}
              {dailySummary.absent} · Чөлөө {dailySummary.excused}
            </div>
          </div>
        )}
      </div>

      {mode === 'daily' ? (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-end justify-between gap-4">
            <div className="flex flex-wrap items-end gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Хичээлийн огноо
                </label>
                <input
                  type="date"
                  value={selectedDate}
                  onChange={(e) => setSelectedDate(e.target.value)}
                  className="px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg bg-white"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Энэ өдрийн сэдэв
                </label>
                <select
                  value={selectedTopicId}
                  onChange={(e) => setSelectedTopicId(e.target.value)}
                  className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white min-w-[220px]"
                >
                  <option value="">Ерөнхий хичээл</option>
                  {topics.map((t) => (
                    <option key={t.id} value={t.id}>
                      {String(t.orderIndex).padStart(2, '0')}. {t.title}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={markAllPresent}
                disabled={students.length === 0}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 rounded-lg whitespace-nowrap cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Бүгдийг ирсэн болгох</span>
              </button>
              <button
                type="button"
                onClick={handleSaveAttendance}
                disabled={saving || students.length === 0}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-lg whitespace-nowrap cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{saving ? 'Хадгалж байна...' : 'Ирц хадгалах'}</span>
              </button>
            </div>
          </div>

          {students.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              Ангид сурагч бүртгэлгүй байна.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
                    <th className="py-3 px-4">Сурагч</th>
                    <th className="py-3 px-4">Ирцийн төлөв</th>
                    <th className="py-3 px-4">Тэмдэглэл</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {students.map((st) => {
                    const d = drafts[st.id] ?? {status: 'present', note: ''};
                    return (
                      <tr key={st.id} className="hover:bg-slate-50/50">
                        <td className="py-3 px-4 whitespace-nowrap">
                          <div className="font-medium text-slate-900">{st.fullName}</div>
                          <div className="text-xs font-mono text-slate-400">
                            {st.studentCode}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                            {(
                              ['present', 'late', 'absent', 'excused'] as AttendanceStatus[]
                            ).map((statusKey) => {
                              const active = d.status === statusKey;
                              return (
                                <button
                                  key={statusKey}
                                  type="button"
                                  onClick={() =>
                                    setDrafts((prev) => ({
                                      ...prev,
                                      [st.id]: {...d, status: statusKey},
                                    }))
                                  }
                                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                                    active
                                      ? 'bg-white text-slate-900 shadow-sm'
                                      : 'text-slate-600 hover:text-slate-900'
                                  }`}
                                >
                                  {ATTENDANCE_STATUS_META[statusKey].label}
                                </button>
                              );
                            })}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <input
                            type="text"
                            value={d.note}
                            onChange={(e) =>
                              setDrafts((prev) => ({
                                ...prev,
                                [st.id]: {...d, note: e.target.value},
                              }))
                            }
                            placeholder="Шалтгаан, тайлбар..."
                            className="w-full min-w-[180px] px-2.5 py-1.5 text-xs border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <h3 className="font-display text-sm font-bold text-slate-900">
              Ирцийн нэгдсэн хүснэгт
            </h3>
            <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600">
              <span>
                <strong className="font-mono text-emerald-700">И</strong> = Ирсэн
              </span>
              <span>
                <strong className="font-mono text-amber-700">Х</strong> = Хоцорсон
              </span>
              <span>
                <strong className="font-mono text-rose-700">Т</strong> = Тасалсан
              </span>
              <span>
                <strong className="font-mono text-slate-600">Ч</strong> = Чөлөөтэй
              </span>
            </div>
          </div>

          {recordedDates.length === 0 || students.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              Одоогоор бүртгэгдсэн ирц байхгүй байна.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-medium">
                    <th className="py-3 px-4 sticky left-0 bg-slate-50 z-10">Сурагч</th>
                    {recordedDates.map((d) => (
                      <th
                        key={d}
                        className="py-3 px-2.5 text-center font-mono tabular-nums whitespace-nowrap"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedDate(d);
                            setMode('daily');
                          }}
                          className="hover:text-blue-700 underline-offset-2 hover:underline cursor-pointer"
                          title="Энэ өдрийн ирцийг засах"
                        >
                          {d.slice(5).replace('-', '/')}
                        </button>
                      </th>
                    ))}
                    <th className="py-3 px-4 text-right whitespace-nowrap">Нийт %</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {students.map((st) => {
                    let present = 0;
                    let late = 0;
                    let countable = 0;
                    return (
                      <tr key={st.id} className="hover:bg-slate-50/50">
                        <td className="py-2.5 px-4 sticky left-0 bg-white font-medium text-slate-900 whitespace-nowrap border-r border-slate-100">
                          {st.fullName}
                        </td>
                        {recordedDates.map((d) => {
                          const rec = attendanceLookup.get(`${st.id}:${d}`);
                          if (rec) {
                            if (rec.status === 'present') {
                              present += 1;
                              countable += 1;
                            } else if (rec.status === 'late') {
                              late += 1;
                              countable += 1;
                            } else if (rec.status === 'absent') {
                              countable += 1;
                            }
                          }
                          const meta = rec ? ATTENDANCE_STATUS_META[rec.status] : null;
                          return (
                            <td key={d} className="py-2 px-2 text-center">
                              {meta ? (
                                <span
                                  title={`${meta.label}${rec?.note ? `: ${rec.note}` : ''}`}
                                  className={`inline-flex items-center justify-center w-6 h-6 rounded border font-mono font-semibold ${meta.cellClass}`}
                                >
                                  {meta.short}
                                </span>
                              ) : (
                                <span className="text-slate-300">—</span>
                              )}
                            </td>
                          );
                        })}
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                          {countable > 0
                            ? `${Math.round(((present + late * 0.75) / countable) * 100)}%`
                            : '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
