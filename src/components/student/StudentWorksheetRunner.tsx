import {useEffect, useMemo, useState} from 'react';
import type {FormEvent} from 'react';
import {
  BookOpen,
  CheckCircle2,
  HelpCircle,
  RotateCcw,
  Send,
  XCircle,
} from 'lucide-react';
import {apiFetch} from '../../lib/api';
import {formatMnDate} from '../../lib/progress';
import type {
  StudentWorksheetProblem,
  StudentWorksheetView,
  WorksheetSubmission,
} from '../../types';
import {MathFraction} from '../MathExpr';

interface StudentWorksheetRunnerProps {
  token: string;
  worksheets: StudentWorksheetView[];
  onSubmitted: () => Promise<void>;
}

export function StudentWorksheetRunner({
  token,
  worksheets,
  onSubmitted,
}: StudentWorksheetRunnerProps) {
  const [selectedWsId, setSelectedWsId] = useState<number | null>(
    worksheets[0]?.id ?? null,
  );
  const [inputs, setInputs] = useState<Record<number, {num: string; den: string}>>({});
  const [openHints, setOpenHints] = useState<Record<number, boolean>>({});
  const [editing, setEditing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const activeWorksheet = useMemo(() => {
    if (worksheets.length === 0) return null;
    return worksheets.find((w) => w.id === selectedWsId) ?? worksheets[0];
  }, [worksheets, selectedWsId]);

  useEffect(() => {
    if (!activeWorksheet) return;
    if (activeWorksheet.submission) {
      const prefill: Record<number, {num: string; den: string}> = {};
      for (const a of activeWorksheet.submission.answers) {
        prefill[a.problemId] = {
          num: a.studentNumerator,
          den: a.studentDenominator || '1',
        };
      }
      setInputs(prefill);
      setEditing(false);
    } else {
      setInputs({});
      setEditing(true);
    }
    setSubmitError(null);
  }, [activeWorksheet]);

  const groupedSections = useMemo(() => {
    if (!activeWorksheet) return [];
    const groups: {title: string; items: StudentWorksheetProblem[]}[] = [];
    const map = new Map<string, StudentWorksheetProblem[]>();
    for (const p of activeWorksheet.problems) {
      const sec = p.sectionTitle || 'Бодлогууд';
      if (!map.has(sec)) {
        const arr: StudentWorksheetProblem[] = [];
        map.set(sec, arr);
        groups.push({title: sec, items: arr});
      }
      map.get(sec)!.push(p);
    }
    return groups;
  }, [activeWorksheet]);

  if (worksheets.length === 0 || !activeWorksheet) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
        Танд одоогоор оноогдсон ажлын хуудас алга байна.
      </div>
    );
  }

  const submission = activeWorksheet.submission;
  const isReadOnly = Boolean(submission && !editing);
  const totalPoints = activeWorksheet.problems.reduce((s, p) => s + p.points, 0);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!activeWorksheet) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const answers = activeWorksheet.problems.map((p) => ({
        problemId: p.id,
        studentNumerator: (inputs[p.id]?.num ?? '').trim(),
        studentDenominator: (inputs[p.id]?.den ?? '').trim() || '1',
      }));
      await apiFetch<{submission: WorksheetSubmission}>(
        `/api/student/worksheets/${activeWorksheet.id}/submit`,
        {
          method: 'POST',
          token,
          body: {answers},
        },
      );
      await onSubmitted();
      setEditing(false);
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : 'Ажлын хуудас илгээхэд алдаа гарлаа.',
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      {worksheets.length > 1 && (
        <div className="flex flex-wrap items-center gap-2">
          {worksheets.map((ws) => (
            <button
              key={ws.id}
              type="button"
              onClick={() => setSelectedWsId(ws.id)}
              className={`px-3.5 py-2 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                activeWorksheet.id === ws.id
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              {ws.title}
            </button>
          ))}
        </div>
      )}

      {/* Header + Theory Card */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span className="font-semibold text-blue-700">{activeWorksheet.gradeLevel}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                {activeWorksheet.problems.length} бодлого · Нийт {totalPoints} оноо
              </span>
            </div>
            <h2 className="mt-1 font-display text-lg sm:text-xl font-bold text-slate-900">
              {activeWorksheet.title}
            </h2>
            {activeWorksheet.description && (
              <p className="mt-1 text-sm text-slate-600">{activeWorksheet.description}</p>
            )}
          </div>

          {submission && (
            <div className="flex items-center gap-4 shrink-0 bg-slate-50 border border-slate-200 rounded-xl px-4 py-3">
              <div>
                <div className="text-xs text-slate-500">Таны авсан оноо</div>
                <div className="font-mono tabular-nums text-lg font-bold text-slate-900">
                  {submission.score} / {submission.maxScore}{' '}
                  <span className="text-xs font-medium text-blue-700">
                    (
                    {submission.maxScore > 0
                      ? Math.round((submission.score / submission.maxScore) * 100)
                      : 0}
                    %)
                  </span>
                </div>
                <div className="text-[11px] text-slate-400 font-mono">
                  Илгээсэн: {formatMnDate(submission.submittedAt.slice(0, 10))}
                </div>
              </div>
              {!editing && (
                <button
                  type="button"
                  onClick={() => setEditing(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Дахин бодох</span>
                </button>
              )}
            </div>
          )}
        </div>

        {activeWorksheet.theorySummary && (
          <div className="bg-slate-50 border border-slate-200 rounded-lg p-4">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-800 uppercase tracking-wide mb-1.5">
              <BookOpen className="w-3.5 h-3.5 text-blue-700" />
              <span>Санамж ба Дүрэм</span>
            </div>
            <div className="text-xs sm:text-sm text-slate-700 space-y-1 whitespace-pre-line leading-relaxed">
              {activeWorksheet.theorySummary}
            </div>
          </div>
        )}

        <div className="text-xs text-slate-500">
          Бичлэгийн заавар: Зэргийг <span className="font-mono text-slate-700">x^2</span> хэлбэрээр
          бичнэ үү. Хэрэв хураагдсаны дараа хуваарьгүй бүхэл илэрхийлэл гарвал хуваарийн нүдэнд{' '}
          <span className="font-mono text-slate-700">1</span> гэж бичих эсвэл хоосон орхиж болно.
        </div>
      </section>

      {/* Interactive Problem Form */}
      <form onSubmit={handleSubmit} className="space-y-6">
        {groupedSections.map((group) => (
          <section
            key={group.title}
            className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4"
          >
            <h3 className="font-display text-sm sm:text-base font-bold text-slate-900 pb-2.5 border-b border-slate-200">
              {group.title}
            </h3>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {group.items.map((prob) => {
                const val = inputs[prob.id] ?? {num: '', den: ''};
                const graded = submission?.answers.find((a) => a.problemId === prob.id);
                const hintOpen = Boolean(openHints[prob.id]);

                return (
                  <div
                    key={prob.id}
                    className="border border-slate-200 rounded-xl p-4 flex flex-col justify-between gap-3 bg-white"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="text-xs text-slate-600">
                        <span className="font-mono font-bold text-slate-900 mr-1.5">
                          {String(prob.orderIndex).padStart(2, '0')}.
                        </span>
                        <span>{prob.promptText}</span>
                      </div>
                      <span className="font-mono tabular-nums text-xs text-slate-500 shrink-0">
                        {prob.points} оноо
                      </span>
                    </div>

                    {/* Expression = Fraction Input */}
                    <div className="p-3 bg-slate-50/70 rounded-lg flex flex-wrap items-center justify-center gap-4">
                      <MathFraction
                        numerator={prob.numeratorExpr}
                        denominator={prob.denominatorExpr}
                        hideUnitDenominator={false}
                        size="lg"
                      />
                      <span className="text-slate-500 font-mono text-lg font-semibold">=</span>

                      <div className="flex flex-col items-center gap-1.5 w-32">
                        <input
                          type="text"
                          disabled={isReadOnly}
                          value={val.num}
                          onChange={(e) =>
                            setInputs((prev) => ({
                              ...prev,
                              [prob.id]: {num: e.target.value, den: prev[prob.id]?.den ?? ''},
                            }))
                          }
                          placeholder="Хүртвэр"
                          aria-label={`${prob.orderIndex}-р бодлогын хүртвэр`}
                          className="w-full px-2.5 py-1.5 text-center font-mono text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 disabled:bg-slate-100"
                        />
                        <div className="w-full border-t-2 border-slate-700" />
                        <input
                          type="text"
                          disabled={isReadOnly}
                          value={val.den}
                          onChange={(e) =>
                            setInputs((prev) => ({
                              ...prev,
                              [prob.id]: {num: prev[prob.id]?.num ?? '', den: e.target.value},
                            }))
                          }
                          placeholder="Хуваарь (1)"
                          aria-label={`${prob.orderIndex}-р бодлогын хуваарь`}
                          className="w-full px-2.5 py-1.5 text-center font-mono text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 disabled:bg-slate-100"
                        />
                      </div>

                      {val.num.trim() && (
                        <div className="text-xs text-slate-400 flex items-center gap-2">
                          <span>→</span>
                          <MathFraction
                            numerator={val.num}
                            denominator={val.den || '1'}
                            size="sm"
                          />
                        </div>
                      )}
                    </div>

                    {/* Hint toggle */}
                    {prob.hint && (
                      <div>
                        <button
                          type="button"
                          onClick={() =>
                            setOpenHints((prev) => ({...prev, [prob.id]: !prev[prob.id]}))
                          }
                          className="inline-flex items-center gap-1 text-xs text-blue-700 hover:underline cursor-pointer"
                        >
                          <HelpCircle className="w-3.5 h-3.5" />
                          <span>{hintOpen ? 'Зөвлөмж нуух' : 'Зөвлөмж харах'}</span>
                        </button>
                        {hintOpen && (
                          <p className="mt-1.5 text-xs text-slate-600 bg-blue-50/60 border border-blue-100 rounded-lg p-2.5">
                            {prob.hint}
                          </p>
                        )}
                      </div>
                    )}

                    {/* Feedback & Solution Steps after submission */}
                    {isReadOnly && graded && (
                      <div
                        className={`rounded-lg p-3 text-xs space-y-1.5 border ${
                          graded.isCorrect
                            ? 'bg-emerald-50/70 border-emerald-200 text-emerald-900'
                            : 'bg-rose-50/70 border-rose-200 text-rose-900'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 font-semibold">
                          <span className="inline-flex items-center gap-1.5">
                            {graded.isCorrect ? (
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700" />
                            ) : (
                              <XCircle className="w-3.5 h-3.5 text-rose-700" />
                            )}
                            <span>{graded.feedback}</span>
                          </span>
                          <span className="font-mono tabular-nums">
                            {graded.earnedPoints}/{prob.points} оноо
                          </span>
                        </div>
                        {prob.answerNumerator && (
                          <div className="flex items-center gap-2 text-slate-700 pt-1">
                            <span>Зөв хариу:</span>
                            <MathFraction
                              numerator={prob.answerNumerator}
                              denominator={prob.answerDenominator || '1'}
                              size="sm"
                            />
                          </div>
                        )}
                        {prob.solutionSteps && (
                          <div className="text-slate-600 font-mono">
                            Бодолт: {prob.solutionSteps}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        ))}

        {submitError && (
          <div className="p-4 bg-rose-50 border border-rose-200 rounded-xl text-sm text-rose-800">
            {submitError}
          </div>
        )}

        {!isReadOnly && (
          <div className="flex items-center justify-end gap-3">
            {submission && editing && (
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="px-4 py-2.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
              >
                Болих
              </button>
            )}
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-lg shadow-sm transition-colors cursor-pointer"
            >
              <Send className="w-4 h-4" />
              <span>
                {submitting ? 'Шалгаж байна...' : 'Ажлын хуудас илгээх ба шалгах'}
              </span>
            </button>
          </div>
        )}
      </form>
    </div>
  );
}
