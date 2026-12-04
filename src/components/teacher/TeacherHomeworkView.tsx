import {useEffect, useMemo, useState} from 'react';
import type {FormEvent} from 'react';
import {
  Check,
  Plus,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import {apiFetch} from '../../lib/api';
import {
  formatMnDate,
  getTodayIso,
  HOMEWORK_STATUS_META,
} from '../../lib/progress';
import type {
  ClassGroup,
  Homework,
  HomeworkStatus,
  HomeworkSubmission,
  Student,
  Topic,
} from '../../types';

interface TeacherHomeworkViewProps {
  token: string;
  classes: ClassGroup[];
  selectedClass: string;
  topics: Topic[];
  homeworks: Homework[];
  submissions: HomeworkSubmission[];
  students: Student[];
  initialTopicId?: number | null;
  onRefresh: () => Promise<void>;
  onToast: (msg: string, isError?: boolean) => void;
}

interface DraftSubmission {
  status: HomeworkStatus;
  score: string;
  note: string;
}

export function TeacherHomeworkView({
  token,
  classes,
  selectedClass,
  topics,
  homeworks,
  submissions,
  students,
  initialTopicId,
  onRefresh,
  onToast,
}: TeacherHomeworkViewProps) {
  const [selectedTopicId, setSelectedTopicId] = useState<number | null>(
    initialTopicId ?? topics[0]?.id ?? null,
  );
  const [selectedHwId, setSelectedHwId] = useState<number | null>(null);

  // Draft edits for the selected homework across all students
  const [drafts, setDrafts] = useState<Record<number, DraftSubmission>>({});
  const [savingSubs, setSavingSubs] = useState(false);

  // Add Topic Modal
  const [showTopicModal, setShowTopicModal] = useState(false);
  const [topicTitle, setTopicTitle] = useState('');
  const [topicDesc, setTopicDesc] = useState('');
  const [topicQuarter, setTopicQuarter] = useState('1-р улирал');
  const [topicClassName, setTopicClassName] = useState(
    selectedClass !== 'all' ? selectedClass : '',
  );
  const [topicOrder, setTopicOrder] = useState(String(topics.length + 1));

  // Add Homework Modal
  const [showHwModal, setShowHwModal] = useState(false);
  const [hwTitle, setHwTitle] = useState('');
  const [hwDueDate, setHwDueDate] = useState(getTodayIso());
  const [hwMaxScore, setHwMaxScore] = useState('100');

  useEffect(() => {
    if (initialTopicId) {
      setSelectedTopicId(initialTopicId);
    }
  }, [initialTopicId]);

  useEffect(() => {
    if (topics.length > 0 && !topics.some((t) => t.id === selectedTopicId)) {
      setSelectedTopicId(topics[0].id);
    }
  }, [topics, selectedTopicId]);

  const topicHomeworks = useMemo(
    () => homeworks.filter((h) => h.topicId === selectedTopicId),
    [homeworks, selectedTopicId],
  );

  useEffect(() => {
    if (topicHomeworks.length === 0) {
      setSelectedHwId(null);
    } else if (!topicHomeworks.some((h) => h.id === selectedHwId)) {
      setSelectedHwId(topicHomeworks[0].id);
    }
  }, [topicHomeworks, selectedHwId]);

  const selectedHw = useMemo(
    () => topicHomeworks.find((h) => h.id === selectedHwId) ?? null,
    [topicHomeworks, selectedHwId],
  );

  useEffect(() => {
    if (!selectedHw) {
      setDrafts({});
      return;
    }
    const subMap = new Map(
      submissions
        .filter((s) => s.homeworkId === selectedHw.id)
        .map((s) => [s.studentId, s]),
    );
    const next: Record<number, DraftSubmission> = {};
    for (const st of students) {
      const existing = subMap.get(st.id);
      next[st.id] = {
        status: existing?.status ?? 'completed',
        score:
          typeof existing?.score === 'number' ? String(existing.score) : '',
        note: existing?.note ?? '',
      };
    }
    setDrafts(next);
  }, [selectedHw, students, submissions]);

  async function handleCreateTopic(e: FormEvent) {
    e.preventDefault();
    try {
      const created = await apiFetch<Topic>('/api/teacher/topics', {
        method: 'POST',
        token,
        body: {
          title: topicTitle,
          description: topicDesc,
          quarter: topicQuarter,
          className: topicClassName,
          orderIndex: Number(topicOrder) || topics.length + 1,
        },
      });
      setShowTopicModal(false);
      setTopicTitle('');
      setTopicDesc('');
      await onRefresh();
      setSelectedTopicId(created.id);
      onToast('Шинэ сэдэв амжилттай нэмэгдлээ.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Алдаа гарлаа.', true);
    }
  }

  async function handleDeleteTopic(id: number) {
    try {
      await apiFetch(`/api/teacher/topics/${id}`, {method: 'DELETE', token});
      await onRefresh();
      onToast('Сэдэв устгагдлаа.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Устгаж чадсангүй.', true);
    }
  }

  async function handleCreateHomework(e: FormEvent) {
    e.preventDefault();
    if (!selectedTopicId) return;
    try {
      const created = await apiFetch<Homework>('/api/teacher/homeworks', {
        method: 'POST',
        token,
        body: {
          topicId: selectedTopicId,
          title: hwTitle,
          dueDate: hwDueDate,
          maxScore: Number(hwMaxScore) || 100,
        },
      });
      setShowHwModal(false);
      setHwTitle('');
      await onRefresh();
      setSelectedHwId(created.id);
      onToast('Гэрийн даалгавар нэмэгдлээ.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Алдаа гарлаа.', true);
    }
  }

  async function handleDeleteHomework(id: number) {
    try {
      await apiFetch(`/api/teacher/homeworks/${id}`, {method: 'DELETE', token});
      await onRefresh();
      onToast('Даалгавар устгагдлаа.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Устгаж чадсангүй.', true);
    }
  }

  function updateDraft(studentId: number, patch: Partial<DraftSubmission>) {
    setDrafts((prev) => ({
      ...prev,
      [studentId]: {
        ...(prev[studentId] ?? {status: 'completed', score: '', note: ''}),
        ...patch,
      },
    }));
  }

  function markAllCompleted() {
    if (!selectedHw) return;
    setDrafts((prev) => {
      const next: Record<number, DraftSubmission> = {...prev};
      for (const st of students) {
        const cur = next[st.id] ?? {status: 'completed', score: '', note: ''};
        next[st.id] = {
          ...cur,
          status: 'completed',
          score: cur.score || String(selectedHw.maxScore),
        };
      }
      return next;
    });
  }

  async function handleSaveSubmissions() {
    if (!selectedHw || students.length === 0) return;
    setSavingSubs(true);
    try {
      const payload = students.map((st) => {
        const d = drafts[st.id] ?? {status: 'completed', score: '', note: ''};
        return {
          homeworkId: selectedHw.id,
          studentId: st.id,
          status: d.status,
          score: d.score.trim() === '' ? null : Number(d.score),
          note: d.note.trim(),
        };
      });

      await apiFetch('/api/teacher/homework-submissions', {
        method: 'PUT',
        token,
        body: {submissions: payload},
      });
      await onRefresh();
      onToast('Гэрийн даалгаврын гүйцэтгэл хадгалагдлаа.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Хадгалахад алдаа гарлаа.', true);
    } finally {
      setSavingSubs(false);
    }
  }

  const selectedTopic = topics.find((t) => t.id === selectedTopicId) ?? null;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left Column: Math Topics List */}
      <aside className="lg:col-span-4 bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
          <h2 className="font-display text-sm font-bold text-slate-900">
            Хичээлийн сэдвүүд ({topics.length})
          </h2>
          <button
            type="button"
            onClick={() => {
              setTopicOrder(String(topics.length + 1));
              setTopicClassName(selectedClass !== 'all' ? selectedClass : '');
              setShowTopicModal(true);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Сэдэв нэмэх</span>
          </button>
        </div>

        <div className="divide-y divide-slate-100">
          {topics.length === 0 ? (
            <div className="p-6 text-center text-sm text-slate-500">
              Сэдэв нэмж эхэлнэ үү.
            </div>
          ) : (
            topics.map((topic) => {
              const count = homeworks.filter((h) => h.topicId === topic.id).length;
              const isSelected = topic.id === selectedTopicId;
              return (
                <div
                  key={topic.id}
                  onClick={() => setSelectedTopicId(topic.id)}
                  className={`px-5 py-3.5 flex items-start justify-between gap-3 cursor-pointer transition-colors ${
                    isSelected ? 'bg-blue-50/60' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-xs text-slate-500">
                      <span className="font-mono font-semibold text-slate-700">
                        {String(topic.orderIndex).padStart(2, '0')}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{topic.quarter}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">{count} даалгавар</span>
                    </div>
                    <div
                      className={`mt-1 text-sm font-semibold ${
                        isSelected ? 'text-blue-900' : 'text-slate-900'
                      }`}
                    >
                      {topic.title}
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label={`${topic.title} устгах`}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDeleteTopic(topic.id);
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

      {/* Right Column: Homeworks & Grading Table */}
      <div className="lg:col-span-8 space-y-5">
        {selectedTopic ? (
          <>
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-200">
                <div>
                  <div className="text-xs text-slate-500">
                    Сэдэв {String(selectedTopic.orderIndex).padStart(2, '0')} · {selectedTopic.quarter} ·{' '}
                    {selectedTopic.className ? `${selectedTopic.className} анги` : 'Бүх анги'}
                  </div>
                  <h3 className="mt-0.5 font-display text-lg font-bold text-slate-900">
                    {selectedTopic.title}
                  </h3>
                  {selectedTopic.description && (
                    <p className="mt-1 text-sm text-slate-500">{selectedTopic.description}</p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setShowHwModal(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Даалгавар нэмэх</span>
                </button>
              </div>

              {/* Homework Selector Tabs */}
              {topicHomeworks.length === 0 ? (
                <div className="py-8 text-center text-sm text-slate-500">
                  Энэ сэдэвт гэрийн даалгавар хараахан нэмэгдээгүй байна.
                </div>
              ) : (
                <div className="mt-4 flex flex-wrap items-center gap-2">
                  {topicHomeworks.map((hw) => {
                    const active = hw.id === selectedHwId;
                    return (
                      <div
                        key={hw.id}
                        className={`inline-flex items-center rounded-lg border text-xs font-medium transition-colors ${
                          active
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-slate-300'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => setSelectedHwId(hw.id)}
                          className="px-3 py-2 text-left cursor-pointer"
                        >
                          <span>{hw.title}</span>
                          <span
                            className={`ml-2 font-mono tabular-nums ${
                              active ? 'text-slate-300' : 'text-slate-400'
                            }`}
                          >
                            {formatMnDate(hw.dueDate)}
                          </span>
                        </button>
                        <button
                          type="button"
                          aria-label={`${hw.title} устгах`}
                          onClick={() => handleDeleteHomework(hw.id)}
                          className={`pr-2.5 pl-1 py-2 cursor-pointer ${
                            active
                              ? 'text-slate-400 hover:text-rose-300'
                              : 'text-slate-400 hover:text-rose-600'
                          }`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Grading Table for Selected Homework */}
            {selectedHw && (
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h4 className="font-display text-base font-bold text-slate-900">
                      {selectedHw.title}
                    </h4>
                    <div className="mt-0.5 text-xs text-slate-500 font-mono tabular-nums">
                      Хугацаа: {formatMnDate(selectedHw.dueDate)} · Дээд оноо: {selectedHw.maxScore}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={markAllCompleted}
                      disabled={students.length === 0}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>Бүгдийг хийсэн болгох</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleSaveSubmissions}
                      disabled={savingSubs || students.length === 0}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>{savingSubs ? 'Хадгалж байна...' : 'Өөрчлөлт хадгалах'}</span>
                    </button>
                  </div>
                </div>

                {students.length === 0 ? (
                  <div className="p-8 text-center text-sm text-slate-500">
                    Ангид сурагч бүртгэлгүй байна. Сурагчид цэснээс сурагч нэмнэ үү.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-sm">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
                          <th className="py-3 px-4">Сурагч</th>
                          <th className="py-3 px-4">Гүйцэтгэлийн төлөв</th>
                          <th className="py-3 px-4 w-28">Оноо</th>
                          <th className="py-3 px-4">Багшийн тэмдэглэл</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {students.map((st) => {
                          const d = drafts[st.id] ?? {
                            status: 'completed',
                            score: '',
                            note: '',
                          };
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
                                    ['completed', 'partial', 'missing', 'excused'] as HomeworkStatus[]
                                  ).map((statusKey) => {
                                    const active = d.status === statusKey;
                                    return (
                                      <button
                                        key={statusKey}
                                        type="button"
                                        onClick={() => updateDraft(st.id, {status: statusKey})}
                                        className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                                          active
                                            ? 'bg-white text-slate-900 shadow-sm'
                                            : 'text-slate-600 hover:text-slate-900'
                                        }`}
                                      >
                                        {HOMEWORK_STATUS_META[statusKey].label}
                                      </button>
                                    );
                                  })}
                                </div>
                              </td>
                              <td className="py-3 px-4">
                                <input
                                  type="number"
                                  min={0}
                                  max={selectedHw.maxScore}
                                  value={d.score}
                                  onChange={(e) => updateDraft(st.id, {score: e.target.value})}
                                  placeholder={`0-${selectedHw.maxScore}`}
                                  className="w-24 px-2.5 py-1.5 text-sm font-mono tabular-nums border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                                />
                              </td>
                              <td className="py-3 px-4">
                                <input
                                  type="text"
                                  value={d.note}
                                  onChange={(e) => updateDraft(st.id, {note: e.target.value})}
                                  placeholder="Тайлбар..."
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
            )}
          </>
        ) : (
          <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
            Зүүн талын жагсаалтаас сэдэв сонгох эсвэл шинэ сэдэв нэмнэ үү.
          </div>
        )}
      </div>

      {/* Add Topic Modal */}
      {showTopicModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-6 shadow-xl">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200">
              <h3 className="font-display font-bold text-slate-900">Шинэ сэдэв нэмэх</h3>
              <button
                type="button"
                onClick={() => setShowTopicModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateTopic} className="mt-4 space-y-4">
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Дараалал</label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={topicOrder}
                    onChange={(e) => setTopicOrder(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Улирал</label>
                  <input
                    type="text"
                    required
                    value={topicQuarter}
                    onChange={(e) => setTopicQuarter(e.target.value)}
                    placeholder="Ж: 2-р улирал"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Анги</label>
                  <select
                    value={topicClassName}
                    onChange={(e) => setTopicClassName(e.target.value)}
                    className="w-full px-2.5 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="">Бүх анги</option>
                    {classes.map((c) => (
                      <option key={c.id} value={c.name}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Сэдвийн нэр</label>
                <input
                  type="text"
                  required
                  value={topicTitle}
                  onChange={(e) => setTopicTitle(e.target.value)}
                  placeholder="Ж: Логарифм ба илтгэгч функц"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Тайлбар</label>
                <textarea
                  rows={2}
                  value={topicDesc}
                  onChange={(e) => setTopicDesc(e.target.value)}
                  placeholder="Сэдвийн агуулга, зорилго..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowTopicModal(false)}
                  className="px-4 py-2 text-xs font-medium bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                >
                  Цуцлах
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg cursor-pointer"
                >
                  Нэмэх
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add Homework Modal */}
      {showHwModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-6 shadow-xl">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200">
              <h3 className="font-display font-bold text-slate-900">Гэрийн даалгавар нэмэх</h3>
              <button
                type="button"
                onClick={() => setShowHwModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateHomework} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Даалгаврын нэр
                </label>
                <input
                  type="text"
                  required
                  value={hwTitle}
                  onChange={(e) => setHwTitle(e.target.value)}
                  placeholder="Ж: Дасгал 3.2: Тригонометр тэгшитгэл"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Шалгах огноо
                  </label>
                  <input
                    type="date"
                    required
                    value={hwDueDate}
                    onChange={(e) => setHwDueDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Дээд оноо
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={1000}
                    required
                    value={hwMaxScore}
                    onChange={(e) => setHwMaxScore(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowHwModal(false)}
                  className="px-4 py-2 text-xs font-medium bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                >
                  Цуцлах
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg cursor-pointer"
                >
                  Нэмэх
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
