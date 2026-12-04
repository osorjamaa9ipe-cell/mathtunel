import {useEffect, useMemo, useState} from 'react';
import type {FormEvent} from 'react';
import {Plus, Save, Trash2, X} from 'lucide-react';
import {apiFetch} from '../../lib/api';
import {formatMnDate, getTodayIso} from '../../lib/progress';
import type {Exam, ExamResult, Student, Topic} from '../../types';

interface TeacherExamsViewProps {
  token: string;
  topics: Topic[];
  exams: Exam[];
  examResults: ExamResult[];
  students: Student[];
  onRefresh: () => Promise<void>;
  onToast: (msg: string, isError?: boolean) => void;
}

interface DraftResult {
  score: string;
  note: string;
}

export function TeacherExamsView({
  token,
  topics,
  exams,
  examResults,
  students,
  onRefresh,
  onToast,
}: TeacherExamsViewProps) {
  const [selectedExamId, setSelectedExamId] = useState<number | null>(exams[0]?.id ?? null);
  const [drafts, setDrafts] = useState<Record<number, DraftResult>>({});
  const [saving, setSaving] = useState(false);

  // New exam modal
  const [showModal, setShowModal] = useState(false);
  const [topicId, setTopicId] = useState<string>(String(topics[0]?.id ?? ''));
  const [title, setTitle] = useState('');
  const [examDate, setExamDate] = useState(getTodayIso());
  const [maxScore, setMaxScore] = useState('100');
  const [weight, setWeight] = useState('1');

  useEffect(() => {
    if (exams.length === 0) {
      setSelectedExamId(null);
    } else if (!exams.some((e) => e.id === selectedExamId)) {
      setSelectedExamId(exams[0].id);
    }
  }, [exams, selectedExamId]);

  useEffect(() => {
    if (topics.length > 0 && !topicId) {
      setTopicId(String(topics[0].id));
    }
  }, [topics, topicId]);

  const selectedExam = useMemo(
    () => exams.find((e) => e.id === selectedExamId) ?? null,
    [exams, selectedExamId],
  );

  useEffect(() => {
    if (!selectedExam) {
      setDrafts({});
      return;
    }
    const resMap = new Map(
      examResults
        .filter((r) => r.examId === selectedExam.id)
        .map((r) => [r.studentId, r]),
    );
    const next: Record<number, DraftResult> = {};
    for (const st of students) {
      const existing = resMap.get(st.id);
      next[st.id] = {
        score: existing ? String(existing.score) : '',
        note: existing?.note ?? '',
      };
    }
    setDrafts(next);
  }, [selectedExam, students, examResults]);

  const topicMap = useMemo(() => new Map(topics.map((t) => [t.id, t])), [topics]);

  const examStats = useMemo(() => {
    if (!selectedExam) return null;
    const nums = students
      .map((s) => drafts[s.id]?.score.trim())
      .filter((v): v is string => Boolean(v && !Number.isNaN(Number(v))))
      .map(Number);

    if (nums.length === 0) return {count: 0, avg: null, max: null, min: null};
    const sum = nums.reduce((a, b) => a + b, 0);
    return {
      count: nums.length,
      avg: Math.round((sum / nums.length / selectedExam.maxScore) * 100),
      max: Math.max(...nums),
      min: Math.min(...nums),
    };
  }, [selectedExam, students, drafts]);

  async function handleCreateExam(e: FormEvent) {
    e.preventDefault();
    try {
      const created = await apiFetch<Exam>('/api/teacher/exams', {
        method: 'POST',
        token,
        body: {
          topicId: Number(topicId),
          title,
          examDate,
          maxScore: Number(maxScore) || 100,
          weight: Number(weight) || 1,
        },
      });
      setShowModal(false);
      setTitle('');
      await onRefresh();
      setSelectedExamId(created.id);
      onToast('Шалгалт амжилттай бүртгэгдлээ.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Алдаа гарлаа.', true);
    }
  }

  async function handleDeleteExam(id: number) {
    try {
      await apiFetch(`/api/teacher/exams/${id}`, {method: 'DELETE', token});
      await onRefresh();
      onToast('Шалгалт устгагдлаа.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Устгаж чадсангүй.', true);
    }
  }

  async function handleSaveResults() {
    if (!selectedExam || students.length === 0) return;
    setSaving(true);
    try {
      const results = students.map((st) => {
        const d = drafts[st.id] ?? {score: '', note: ''};
        return {
          examId: selectedExam.id,
          studentId: st.id,
          score: d.score.trim() === '' ? null : Number(d.score),
          note: d.note.trim(),
        };
      });
      await apiFetch('/api/teacher/exam-results', {
        method: 'PUT',
        token,
        body: {results},
      });
      await onRefresh();
      onToast('Шалгалтын дүн хадгалагдлаа.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Хадгалахад алдаа гарлаа.', true);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left: Exam List */}
      <aside className="lg:col-span-4 bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
          <h2 className="font-display text-sm font-bold text-slate-900">
            Шалгалтууд ({exams.length})
          </h2>
          <button
            type="button"
            onClick={() => setShowModal(true)}
            disabled={topics.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Шалгалт нэмэх</span>
          </button>
        </div>

        <div className="divide-y divide-slate-100">
          {exams.length === 0 ? (
            <div className="p-6 text-center text-sm text-slate-500">
              Одоогоор шалгалт бүртгэгдээгүй байна.
            </div>
          ) : (
            exams.map((ex) => {
              const topic = topicMap.get(ex.topicId);
              const active = ex.id === selectedExamId;
              return (
                <div
                  key={ex.id}
                  onClick={() => setSelectedExamId(ex.id)}
                  className={`px-5 py-3.5 flex items-start justify-between gap-3 cursor-pointer transition-colors ${
                    active ? 'bg-blue-50/60' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-xs text-slate-500">
                      <span className="font-mono tabular-nums">{formatMnDate(ex.examDate)}</span>
                      <span aria-hidden="true">·</span>
                      <span className="truncate">{topic?.title ?? 'Сэдэв'}</span>
                    </div>
                    <div
                      className={`mt-1 text-sm font-semibold ${
                        active ? 'text-blue-900' : 'text-slate-900'
                      }`}
                    >
                      {ex.title}
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label={`${ex.title} устгах`}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDeleteExam(ex.id);
                    }}
                    className="p-1.5 rounded text-slate-300 hover:text-rose-600 hover:bg-rose-50 transition-colors shrink-0 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })
          )}
        </div>
      </aside>

      {/* Right: Score Entry */}
      <div className="lg:col-span-8">
        {selectedExam ? (
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
              <div>
                <div className="text-xs text-slate-500">
                  {topicMap.get(selectedExam.topicId)?.title ?? 'Сэдэв'} ·{' '}
                  <span className="font-mono tabular-nums">
                    {formatMnDate(selectedExam.examDate)}
                  </span>
                </div>
                <h3 className="mt-0.5 font-display text-lg font-bold text-slate-900">
                  {selectedExam.title}
                </h3>
              </div>

              <button
                type="button"
                onClick={handleSaveResults}
                disabled={saving || students.length === 0}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{saving ? 'Хадгалж байна...' : 'Дүнг хадгалах'}</span>
              </button>
            </div>

            {examStats && (
              <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 border-b border-slate-200 bg-slate-50/70">
                <div className="px-5 py-3">
                  <div className="text-xs text-slate-500">Дүн орсон</div>
                  <div className="mt-0.5 font-mono tabular-nums text-base font-semibold text-slate-900">
                    {examStats.count} / {students.length}
                  </div>
                </div>
                <div className="px-5 py-3">
                  <div className="text-xs text-slate-500">Ангийн дундаж</div>
                  <div className="mt-0.5 font-mono tabular-nums text-base font-semibold text-slate-900">
                    {examStats.avg !== null ? `${examStats.avg}%` : '—'}
                  </div>
                </div>
                <div className="px-5 py-3">
                  <div className="text-xs text-slate-500">Хамгийн өндөр</div>
                  <div className="mt-0.5 font-mono tabular-nums text-base font-semibold text-emerald-700">
                    {examStats.max !== null ? `${examStats.max}/${selectedExam.maxScore}` : '—'}
                  </div>
                </div>
                <div className="px-5 py-3">
                  <div className="text-xs text-slate-500">Хамгийн бага</div>
                  <div className="mt-0.5 font-mono tabular-nums text-base font-semibold text-rose-700">
                    {examStats.min !== null ? `${examStats.min}/${selectedExam.maxScore}` : '—'}
                  </div>
                </div>
              </div>
            )}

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
                      <th className="py-3 px-4 w-32">Авсан оноо</th>
                      <th className="py-3 px-4 w-20 text-right">Хувь</th>
                      <th className="py-3 px-4">Тэмдэглэл</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {students.map((st) => {
                      const d = drafts[st.id] ?? {score: '', note: ''};
                      const num = Number(d.score);
                      const pct =
                        d.score.trim() !== '' &&
                        !Number.isNaN(num) &&
                        selectedExam.maxScore > 0
                          ? Math.round((num / selectedExam.maxScore) * 100)
                          : null;

                      return (
                        <tr key={st.id} className="hover:bg-slate-50/50">
                          <td className="py-3 px-4 whitespace-nowrap">
                            <div className="font-medium text-slate-900">{st.fullName}</div>
                            <div className="text-xs font-mono text-slate-400">
                              {st.studentCode}
                            </div>
                          </td>
                          <td className="py-3 px-4">
                            <div className="flex items-center gap-1.5">
                              <input
                                type="number"
                                min={0}
                                max={selectedExam.maxScore}
                                value={d.score}
                                onChange={(e) =>
                                  setDrafts((prev) => ({
                                    ...prev,
                                    [st.id]: {...d, score: e.target.value},
                                  }))
                                }
                                placeholder="—"
                                className="w-20 px-2.5 py-1.5 text-sm font-mono tabular-nums border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                              />
                              <span className="text-xs font-mono text-slate-400">
                                /{selectedExam.maxScore}
                              </span>
                            </div>
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold">
                            {pct !== null ? (
                              <span
                                className={
                                  pct >= 80
                                    ? 'text-emerald-700'
                                    : pct >= 60
                                      ? 'text-amber-700'
                                      : 'text-rose-700'
                                }
                              >
                                {pct}%
                              </span>
                            ) : (
                              <span className="text-slate-300">—</span>
                            )}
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
                              placeholder="Дүгнэлт, анхаарах зүйл..."
                              className="w-full min-w-[160px] px-2.5 py-1.5 text-xs border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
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
          <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
            Шалгалт нэмж сурагчдын оноог бүртгэж эхэлнэ үү.
          </div>
        )}
      </div>

      {/* Add Exam Modal */}
      {showModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-6 shadow-xl">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200">
              <h3 className="font-display font-bold text-slate-900">Шинэ шалгалт бүртгэх</h3>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateExam} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Холбогдох сэдэв
                </label>
                <select
                  required
                  value={topicId}
                  onChange={(e) => setTopicId(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  {topics.map((t) => (
                    <option key={t.id} value={t.id}>
                      {String(t.orderIndex).padStart(2, '0')}. {t.title}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Шалгалтын нэр
                </label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Ж: Бүлэг сэдвийн шалгалт №3"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-1">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Дээд оноо
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={1000}
                    required
                    value={maxScore}
                    onChange={(e) => setMaxScore(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="col-span-1">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Жин
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    min="0.5"
                    max="10"
                    required
                    value={weight}
                    onChange={(e) => setWeight(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="col-span-1">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Огноо
                  </label>
                  <input
                    type="date"
                    required
                    value={examDate}
                    onChange={(e) => setExamDate(e.target.value)}
                    className="w-full px-2.5 py-2 text-xs font-mono border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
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
    </div>
  );
}
