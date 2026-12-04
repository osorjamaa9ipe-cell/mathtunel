import {useMemo, useState} from 'react';
import type {FormEvent} from 'react';
import {
  BookOpen,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  FileSpreadsheet,
  Plus,
  Printer,
  Trash2,
  X,
} from 'lucide-react';
import {apiFetch} from '../../lib/api';
import {formatMnDate} from '../../lib/progress';
import type {
  ClassGroup,
  Student,
  Topic,
  Worksheet,
  WorksheetProblem,
  WorksheetSubmission,
} from '../../types';
import {MathFraction} from '../MathExpr';

interface TeacherWorksheetsViewProps {
  token: string;
  classes: ClassGroup[];
  selectedClass: string;
  topics: Topic[];
  students: Student[];
  worksheets: Worksheet[];
  worksheetProblems: WorksheetProblem[];
  worksheetSubmissions: WorksheetSubmission[];
  onRefresh: () => Promise<void>;
  onToast: (message: string, isError?: boolean) => void;
}

interface DraftProblem {
  sectionTitle: string;
  promptText: string;
  numeratorExpr: string;
  denominatorExpr: string;
  answerNumerator: string;
  answerDenominator: string;
  hint: string;
  solutionSteps: string;
  points: number;
}

const EMPTY_DRAFT_PROBLEM: DraftProblem = {
  sectionTitle: 'Үндсэн дасгал',
  promptText: 'Бутархайг хураана уу:',
  numeratorExpr: '',
  denominatorExpr: '',
  answerNumerator: '',
  answerDenominator: '1',
  hint: '',
  solutionSteps: '',
  points: 1,
};

export function TeacherWorksheetsView({
  token,
  classes,
  selectedClass,
  topics,
  students,
  worksheets,
  worksheetProblems,
  worksheetSubmissions,
  onRefresh,
  onToast,
}: TeacherWorksheetsViewProps) {
  const scopedWorksheets = useMemo(() => {
    if (selectedClass === 'all') return worksheets;
    return worksheets.filter((w) => !w.className || w.className === selectedClass);
  }, [worksheets, selectedClass]);

  const [selectedWsId, setSelectedWsId] = useState<number | null>(
    scopedWorksheets[0]?.id ?? null,
  );
  const [showAnswers, setShowAnswers] = useState(false);
  const [confirmDeleteWsId, setConfirmDeleteWsId] = useState<number | null>(null);
  const [inspectSubmission, setInspectSubmission] = useState<{
    student: Student;
    submission: WorksheetSubmission;
  } | null>(null);

  // Create worksheet modal
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [wsTitle, setWsTitle] = useState('');
  const [wsGrade, setWsGrade] = useState('8-р анги');
  const [wsClassName, setWsClassName] = useState(selectedClass === 'all' ? '' : selectedClass);
  const [wsTopicId, setWsTopicId] = useState<string>(topics[0]?.id ? String(topics[0].id) : '');
  const [wsDesc, setWsDesc] = useState('');
  const [wsTheory, setWsTheory] = useState('');
  const [draftProblems, setDraftProblems] = useState<DraftProblem[]>([{...EMPTY_DRAFT_PROBLEM}]);
  const [creating, setCreating] = useState(false);

  // Add single problem modal
  const [showAddProbModal, setShowAddProbModal] = useState(false);
  const [newProb, setNewProb] = useState<DraftProblem>({...EMPTY_DRAFT_PROBLEM});
  const [addingProb, setAddingProb] = useState(false);

  const activeWorksheet = useMemo(() => {
    if (scopedWorksheets.length === 0) return null;
    return (
      scopedWorksheets.find((w) => w.id === selectedWsId) ?? scopedWorksheets[0]
    );
  }, [scopedWorksheets, selectedWsId]);

  const activeProblems = useMemo(() => {
    if (!activeWorksheet) return [];
    return worksheetProblems
      .filter((p) => p.worksheetId === activeWorksheet.id)
      .sort((a, b) => a.orderIndex - b.orderIndex || a.id - b.id);
  }, [activeWorksheet, worksheetProblems]);

  const groupedSections = useMemo(() => {
    const groups: {title: string; items: WorksheetProblem[]}[] = [];
    const map = new Map<string, WorksheetProblem[]>();
    for (const p of activeProblems) {
      const sec = p.sectionTitle || 'Бодлогууд';
      if (!map.has(sec)) {
        const arr: WorksheetProblem[] = [];
        map.set(sec, arr);
        groups.push({title: sec, items: arr});
      }
      map.get(sec)!.push(p);
    }
    return groups;
  }, [activeProblems]);

  const totalPoints = useMemo(
    () => activeProblems.reduce((sum, p) => sum + p.points, 0),
    [activeProblems],
  );

  const topicMap = useMemo(() => new Map(topics.map((t) => [t.id, t])), [topics]);

  const submissionByStudent = useMemo(() => {
    if (!activeWorksheet) return new Map<number, WorksheetSubmission>();
    return new Map(
      worksheetSubmissions
        .filter((s) => s.worksheetId === activeWorksheet.id)
        .map((s) => [s.studentId, s]),
    );
  }, [activeWorksheet, worksheetSubmissions]);

  const submittedCount = useMemo(
    () => students.filter((st) => submissionByStudent.has(st.id)).length,
    [students, submissionByStudent],
  );

  async function handleCreateWorksheet(e: FormEvent) {
    e.preventDefault();
    setCreating(true);
    try {
      const created = await apiFetch<{id: number}>('/api/teacher/worksheets', {
        method: 'POST',
        token,
        body: {
          title: wsTitle.trim(),
          gradeLevel: wsGrade.trim() || '8-р анги',
          className: wsClassName,
          topicId: wsTopicId ? Number(wsTopicId) : null,
          description: wsDesc.trim(),
          theorySummary: wsTheory.trim(),
          problems: draftProblems,
        },
      });
      setShowCreateModal(false);
      setWsTitle('');
      setWsDesc('');
      setWsTheory('');
      setDraftProblems([{...EMPTY_DRAFT_PROBLEM}]);
      await onRefresh();
      setSelectedWsId(created.id);
      onToast('Шинэ ажлын хуудас амжилттай үүслээ.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Ажлын хуудас үүсгэхэд алдаа гарлаа.', true);
    } finally {
      setCreating(false);
    }
  }

  async function handleDeleteWorksheet(id: number) {
    try {
      await apiFetch(`/api/teacher/worksheets/${id}`, {
        method: 'DELETE',
        token,
      });
      setConfirmDeleteWsId(null);
      setSelectedWsId(null);
      await onRefresh();
      onToast('Ажлын хуудас устгагдлаа.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Устгахад алдаа гарлаа.', true);
    }
  }

  async function handleAddProblem(e: FormEvent) {
    e.preventDefault();
    if (!activeWorksheet) return;
    setAddingProb(true);
    try {
      await apiFetch(`/api/teacher/worksheets/${activeWorksheet.id}/problems`, {
        method: 'POST',
        token,
        body: newProb,
      });
      setShowAddProbModal(false);
      setNewProb({...EMPTY_DRAFT_PROBLEM});
      await onRefresh();
      onToast('Бодлого нэмэгдлээ.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Бодлого нэмэхэд алдаа гарлаа.', true);
    } finally {
      setAddingProb(false);
    }
  }

  async function handleDeleteProblem(problemId: number) {
    try {
      await apiFetch(`/api/teacher/worksheet-problems/${problemId}`, {
        method: 'DELETE',
        token,
      });
      await onRefresh();
      onToast('Бодлого устгагдлаа.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Бодлого устгахад алдаа гарлаа.', true);
    }
  }

  return (
    <div className="space-y-6">
      {/* Toolbar */}
      <section className="no-print bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2">
          {scopedWorksheets.map((ws) => {
            const active = activeWorksheet?.id === ws.id;
            return (
              <button
                key={ws.id}
                type="button"
                onClick={() => {
                  setSelectedWsId(ws.id);
                  setConfirmDeleteWsId(null);
                }}
                className={`px-3.5 py-2 text-xs font-medium rounded-lg border transition-colors text-left cursor-pointer ${
                  active
                    ? 'bg-blue-50 text-blue-800 border-blue-200 font-semibold'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {ws.title}
              </button>
            );
          })}
          {scopedWorksheets.length === 0 && (
            <span className="text-sm text-slate-500">
              Энэ ангид ажлын хуудас бүртгэгдээгүй байна.
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {activeWorksheet && (
            <>
              <button
                type="button"
                onClick={() => setShowAnswers((prev) => !prev)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                {showAnswers ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                <span>{showAnswers ? 'Хариу нуух' : 'Хариу ба бодолт'}</span>
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Хэвлэх</span>
              </button>
              <button
                type="button"
                onClick={() => setShowAddProbModal(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Бодлого нэмэх</span>
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => {
              setWsClassName(selectedClass === 'all' ? '' : selectedClass);
              setShowCreateModal(true);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Шинэ ажлын хуудас</span>
          </button>
        </div>
      </section>

      {activeWorksheet && (
        <>
          {/* Printable Worksheet Container */}
          <section className="print-sheet bg-white border border-slate-200 rounded-xl overflow-hidden">
            {/* Sheet Header */}
            <div className="p-6 border-b border-slate-200 space-y-3">
              <div className="hidden print:flex items-center justify-between text-xs text-slate-600 pb-3 border-b border-slate-300">
                <span>Сурагчийн нэр: ____________________________</span>
                <span>Анги: ____________</span>
                <span>Огноо: ____ / ____ / ____</span>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span className="font-semibold text-blue-700">{activeWorksheet.gradeLevel}</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {activeWorksheet.className ? `${activeWorksheet.className} анги` : 'Бүх анги'}
                    </span>
                    {activeWorksheet.topicId && topicMap.has(activeWorksheet.topicId) && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>Сэдэв: {topicMap.get(activeWorksheet.topicId)!.title}</span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      {activeProblems.length} бодлого · Нийт {totalPoints} оноо
                    </span>
                  </div>
                  <h2 className="mt-1 font-display text-lg sm:text-xl font-bold text-slate-900">
                    {activeWorksheet.title}
                  </h2>
                  {activeWorksheet.description && (
                    <p className="mt-1 text-sm text-slate-600 max-w-3xl">
                      {activeWorksheet.description}
                    </p>
                  )}
                </div>

                <div className="no-print shrink-0">
                  {confirmDeleteWsId === activeWorksheet.id ? (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleDeleteWorksheet(activeWorksheet.id)}
                        className="px-3 py-1.5 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-lg cursor-pointer"
                      >
                        Устгахыг батлах
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteWsId(null)}
                        className="px-3 py-1.5 text-xs font-medium text-slate-600 bg-slate-100 rounded-lg cursor-pointer"
                      >
                        Болих
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteWsId(activeWorksheet.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Устгах</span>
                    </button>
                  )}
                </div>
              </div>

              {activeWorksheet.theorySummary && (
                <div className="mt-4 bg-slate-50 border border-slate-200 rounded-lg p-4">
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-800 uppercase tracking-wide mb-2">
                    <BookOpen className="w-3.5 h-3.5 text-blue-700" />
                    <span>Онолын санамж ба Хураах алгоритм</span>
                  </div>
                  <div className="text-xs sm:text-sm text-slate-700 space-y-1 whitespace-pre-line leading-relaxed">
                    {activeWorksheet.theorySummary}
                  </div>
                </div>
              )}
            </div>

            {/* Sections & Problems Grid */}
            <div className="p-6 space-y-8">
              {groupedSections.map((group) => (
                <div key={group.title} className="space-y-4">
                  <h3 className="font-display text-sm font-bold text-slate-800 pb-2 border-b border-slate-200">
                    {group.title}
                  </h3>

                  <div className="grid grid-cols-1 md:grid-cols-2 print:grid-cols-2 gap-4">
                    {group.items.map((prob) => (
                      <div
                        key={prob.id}
                        className="border border-slate-200 rounded-xl p-4 flex flex-col justify-between gap-3 bg-white"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="text-xs text-slate-500">
                            <span className="font-mono font-bold text-slate-800 mr-1.5">
                              {String(prob.orderIndex).padStart(2, '0')}.
                            </span>
                            <span>{prob.promptText}</span>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="font-mono tabular-nums text-xs text-slate-500">
                              {prob.points} оноо
                            </span>
                            <button
                              type="button"
                              onClick={() => handleDeleteProblem(prob.id)}
                              title="Бодлого устгах"
                              className="no-print p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        <div className="py-3 px-2 flex items-center justify-center gap-4 bg-slate-50/70 rounded-lg">
                          <MathFraction
                            numerator={prob.numeratorExpr}
                            denominator={prob.denominatorExpr}
                            hideUnitDenominator={false}
                            size="lg"
                          />
                          <span className="text-slate-400 font-mono text-lg">=</span>
                          {showAnswers ? (
                            <div className="px-3 py-1.5 bg-emerald-50 border border-emerald-200 rounded-lg">
                              <MathFraction
                                numerator={prob.answerNumerator}
                                denominator={prob.answerDenominator}
                                size="lg"
                              />
                            </div>
                          ) : (
                            <span className="w-24 border-b border-dashed border-slate-300 h-8 inline-block" />
                          )}
                        </div>

                        {showAnswers && (
                          <div className="text-xs text-slate-600 bg-slate-50 rounded-lg p-3 space-y-1">
                            {prob.solutionSteps && (
                              <div>
                                <span className="font-semibold text-slate-800">Бодолт: </span>
                                <span className="font-mono">{prob.solutionSteps}</span>
                              </div>
                            )}
                            {prob.hint && (
                              <div className="text-slate-500">
                                <span className="font-medium">Зөвлөмж: </span>
                                {prob.hint}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Student Submissions Table */}
          <section className="no-print bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
              <div>
                <div className="flex items-center gap-2">
                  <FileSpreadsheet className="w-4 h-4 text-blue-700" />
                  <h3 className="font-display text-base font-bold text-slate-900">
                    Сурагчдын ажлын хуудасны гүйцэтгэл
                  </h3>
                </div>
                <p className="mt-0.5 text-xs text-slate-500">
                  Сурагчид өөрийн эрхээр орж бодсоны дараа оноо болон бодлого бүрийн хариу энд автоматаар бүртгэгдэнэ.
                </p>
              </div>
              <div className="font-mono tabular-nums text-xs text-slate-600">
                Гүйцэтгэсэн: {submittedCount} / {students.length} сурагч
              </div>
            </div>

            {students.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                Энэ ангид сурагч бүртгэгдээгүй байна.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
                      <th className="py-3 px-6">Код</th>
                      <th className="py-3 px-4">Сурагчийн нэр</th>
                      <th className="py-3 px-4">Анги</th>
                      <th className="py-3 px-4">Төлөв</th>
                      <th className="py-3 px-4 text-right">Оноо</th>
                      <th className="py-3 px-4 text-right">Илгээсэн огноо</th>
                      <th className="py-3 px-6 text-right">Шалгах</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {students.map((st) => {
                      const sub = submissionByStudent.get(st.id);
                      const pct =
                        sub && sub.maxScore > 0
                          ? Math.round((sub.score / sub.maxScore) * 100)
                          : null;
                      return (
                        <tr key={st.id} className="hover:bg-slate-50/70">
                          <td className="py-3 px-6 font-mono text-xs text-slate-500">
                            {st.studentCode}
                          </td>
                          <td className="py-3 px-4 font-medium text-slate-900">
                            {st.fullName}
                          </td>
                          <td className="py-3 px-4 text-xs text-slate-600">{st.className}</td>
                          <td className="py-3 px-4 text-xs whitespace-nowrap">
                            {sub ? (
                              <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>Бодож илгээсэн</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1.5 text-slate-400">
                                <Clock className="w-3.5 h-3.5" />
                                <span>Илгээгээгүй</span>
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums">
                            {sub ? (
                              <span className="font-semibold text-slate-900">
                                {sub.score}/{sub.maxScore}{' '}
                                <span className="text-xs text-slate-500 font-normal">({pct}%)</span>
                              </span>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums text-xs text-slate-500">
                            {sub ? formatMnDate(sub.submittedAt.slice(0, 10)) : '—'}
                          </td>
                          <td className="py-3 px-6 text-right">
                            {sub ? (
                              <button
                                type="button"
                                onClick={() => setInspectSubmission({student: st, submission: sub})}
                                className="text-xs font-medium text-blue-700 hover:underline cursor-pointer"
                              >
                                Хариу харах
                              </button>
                            ) : (
                              <span className="text-xs text-slate-300">—</span>
                            )}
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

      {/* Student Submission Detail Modal */}
      {inspectSubmission && activeWorksheet && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-2xl max-h-[85vh] flex flex-col bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
              <div>
                <h3 className="font-display font-bold text-slate-900">
                  {inspectSubmission.student.fullName} · {inspectSubmission.student.className}
                </h3>
                <p className="text-xs text-slate-500 font-mono tabular-nums">
                  Авсан оноо: {inspectSubmission.submission.score} /{' '}
                  {inspectSubmission.submission.maxScore}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectSubmission(null)}
                className="p-1.5 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 overflow-y-auto space-y-3">
              {activeProblems.map((prob) => {
                const ans = inspectSubmission.submission.answers.find(
                  (a) => a.problemId === prob.id,
                );
                return (
                  <div
                    key={prob.id}
                    className="border border-slate-200 rounded-lg p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3">
                      <span className="font-mono text-xs font-bold text-slate-500">
                        {String(prob.orderIndex).padStart(2, '0')}.
                      </span>
                      <MathFraction
                        numerator={prob.numeratorExpr}
                        denominator={prob.denominatorExpr}
                        hideUnitDenominator={false}
                        size="sm"
                      />
                      <span className="text-slate-400 text-xs">→ Сурагч:</span>
                      {ans && ans.studentNumerator ? (
                        <MathFraction
                          numerator={ans.studentNumerator}
                          denominator={ans.studentDenominator || '1'}
                          size="sm"
                        />
                      ) : (
                        <span className="text-xs text-slate-400">Хоосон</span>
                      )}
                    </div>
                    <div className="flex items-center gap-3 text-xs shrink-0">
                      <span
                        className={`font-medium ${
                          ans?.isCorrect ? 'text-emerald-700' : 'text-rose-700'
                        }`}
                      >
                        {ans?.isCorrect ? 'Зөв' : ans?.feedback || 'Буруу'}
                      </span>
                      <span className="font-mono tabular-nums text-slate-600">
                        {ans?.earnedPoints ?? 0}/{prob.points}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Add Single Problem Modal */}
      {showAddProbModal && activeWorksheet && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg bg-white border border-slate-200 rounded-xl p-6 shadow-xl">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200">
              <h3 className="font-display font-bold text-slate-900">Ажлын хуудсанд бодлого нэмэх</h3>
              <button
                type="button"
                onClick={() => setShowAddProbModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleAddProblem} className="mt-4 space-y-3.5">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Хэсгийн нэр</label>
                  <input
                    type="text"
                    value={newProb.sectionTitle}
                    onChange={(e) => setNewProb({...newProb, sectionTitle: e.target.value})}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Оноо</label>
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={newProb.points}
                    onChange={(e) => setNewProb({...newProb, points: Number(e.target.value) || 1})}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Өгөгдсөн хүртвэр
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Ж: x^2 - 25"
                    value={newProb.numeratorExpr}
                    onChange={(e) => setNewProb({...newProb, numeratorExpr: e.target.value})}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Өгөгдсөн хуваарь
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Ж: x + 5"
                    value={newProb.denominatorExpr}
                    onChange={(e) => setNewProb({...newProb, denominatorExpr: e.target.value})}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Зөв хариу (Хүртвэр)
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Ж: x - 5"
                    value={newProb.answerNumerator}
                    onChange={(e) => setNewProb({...newProb, answerNumerator: e.target.value})}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Зөв хариу (Хуваарь, бүхэл бол 1)
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="1"
                    value={newProb.answerDenominator}
                    onChange={(e) => setNewProb({...newProb, answerDenominator: e.target.value})}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              {newProb.numeratorExpr && newProb.denominatorExpr && (
                <div className="p-3 bg-slate-50 rounded-lg flex items-center justify-center gap-3 text-xs text-slate-600">
                  <span>Урьдчилан харах:</span>
                  <MathFraction
                    numerator={newProb.numeratorExpr}
                    denominator={newProb.denominatorExpr}
                    hideUnitDenominator={false}
                  />
                  <span>=</span>
                  <MathFraction
                    numerator={newProb.answerNumerator || '?'}
                    denominator={newProb.answerDenominator || '1'}
                  />
                </div>
              )}
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Зөвлөмж (заавал биш)
                </label>
                <input
                  type="text"
                  value={newProb.hint}
                  onChange={(e) => setNewProb({...newProb, hint: e.target.value})}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Бодолтын алхам (заавал биш)
                </label>
                <input
                  type="text"
                  value={newProb.solutionSteps}
                  onChange={(e) => setNewProb({...newProb, solutionSteps: e.target.value})}
                  placeholder="Ж: (x^2 - 25)/(x + 5) = (x - 5)(x + 5)/(x + 5) = x - 5"
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddProbModal(false)}
                  className="px-4 py-2 text-xs font-medium bg-slate-100 rounded-lg cursor-pointer"
                >
                  Цуцлах
                </button>
                <button
                  type="submit"
                  disabled={addingProb}
                  className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg cursor-pointer"
                >
                  {addingProb ? 'Нэмж байна...' : 'Нэмэх'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Create Worksheet Modal */}
      {showCreateModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-2xl max-h-[90vh] flex flex-col bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="font-display font-bold text-slate-900">Шинэ ажлын хуудас үүсгэх</h3>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateWorksheet} className="p-6 overflow-y-auto space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Гарчиг</label>
                  <input
                    type="text"
                    required
                    value={wsTitle}
                    onChange={(e) => setWsTitle(e.target.value)}
                    placeholder="Ж: 8-р анги: Алгебрийн бутархай №2"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Түвшин</label>
                  <input
                    type="text"
                    value={wsGrade}
                    onChange={(e) => setWsGrade(e.target.value)}
                    placeholder="8-р анги"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Хамрах анги</label>
                  <select
                    value={wsClassName}
                    onChange={(e) => setWsClassName(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="">Бүх анги</option>
                    {classes.map((c) => (
                      <option key={c.id} value={c.name}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Холбоотой сэдэв</label>
                  <select
                    value={wsTopicId}
                    onChange={(e) => setWsTopicId(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="">Сонгохгүй</option>
                    {topics.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.title}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Тайлбар</label>
                <input
                  type="text"
                  value={wsDesc}
                  onChange={(e) => setWsDesc(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Онолын санамж (заавал биш)
                </label>
                <textarea
                  rows={2}
                  value={wsTheory}
                  onChange={(e) => setWsTheory(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div className="space-y-3 pt-2 border-t border-slate-200">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800">
                    Бодлогууд ({draftProblems.length})
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setDraftProblems((prev) => [...prev, {...EMPTY_DRAFT_PROBLEM}])
                    }
                    className="text-xs font-medium text-blue-700 hover:underline cursor-pointer"
                  >
                    + Мөр нэмэх
                  </button>
                </div>

                {draftProblems.map((dp, idx) => (
                  <div key={idx} className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-2">
                    <div className="flex items-center justify-between text-xs text-slate-500">
                      <span className="font-mono font-semibold">Бодлого #{idx + 1}</span>
                      {draftProblems.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setDraftProblems((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="text-rose-600 hover:underline cursor-pointer"
                        >
                          Хасах
                        </button>
                      )}
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      <input
                        type="text"
                        required
                        placeholder="Хүртвэр (Ж: 6x^2)"
                        value={dp.numeratorExpr}
                        onChange={(e) => {
                          const next = [...draftProblems];
                          next[idx] = {...dp, numeratorExpr: e.target.value};
                          setDraftProblems(next);
                        }}
                        className="px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-lg"
                      />
                      <input
                        type="text"
                        required
                        placeholder="Хуваарь (Ж: 9x)"
                        value={dp.denominatorExpr}
                        onChange={(e) => {
                          const next = [...draftProblems];
                          next[idx] = {...dp, denominatorExpr: e.target.value};
                          setDraftProblems(next);
                        }}
                        className="px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-lg"
                      />
                      <input
                        type="text"
                        required
                        placeholder="Хариу хүртвэр (2x)"
                        value={dp.answerNumerator}
                        onChange={(e) => {
                          const next = [...draftProblems];
                          next[idx] = {...dp, answerNumerator: e.target.value};
                          setDraftProblems(next);
                        }}
                        className="px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-lg"
                      />
                      <input
                        type="text"
                        required
                        placeholder="Хариу хуваарь (3)"
                        value={dp.answerDenominator}
                        onChange={(e) => {
                          const next = [...draftProblems];
                          next[idx] = {...dp, answerDenominator: e.target.value};
                          setDraftProblems(next);
                        }}
                        className="px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-lg"
                      />
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-4 py-2 text-xs font-medium bg-slate-100 rounded-lg cursor-pointer"
                >
                  Цуцлах
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg cursor-pointer"
                >
                  {creating ? 'Үүсгэж байна...' : 'Хадгалах'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
