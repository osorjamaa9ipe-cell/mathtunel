import {useMemo, useState} from 'react';
import type {FormEvent} from 'react';
import {
  Award,
  Pencil,
  Plus,
  Save,
  Shuffle,
  Trash2,
  UsersRound,
  X,
} from 'lucide-react';
import {apiFetch} from '../../lib/api';
import {
  calculateTeamStandings,
  DEFAULT_TEAM_NAMES,
  formatMnDate,
  getHomeworkEarnedPoints,
  getTodayIso,
} from '../../lib/progress';
import type {
  ActivityScore,
  Homework,
  HomeworkSubmission,
  Student,
  Topic,
} from '../../types';

interface TeacherTeamsViewProps {
  token: string;
  students: Student[];
  topics: Topic[];
  homeworks: Homework[];
  homeworkSubmissions: HomeworkSubmission[];
  activityScores: ActivityScore[];
  teamNames: Record<number, string>;
  onRefresh: () => Promise<void>;
  onToast: (msg: string, isError?: boolean) => void;
}

const TEAM_COLORS: Record<
  number,
  {accentText: string; barAct: string; barHw: string; softBg: string}
> = {
  1: {
    accentText: 'text-blue-700',
    barAct: 'bg-blue-600',
    barHw: 'bg-blue-300',
    softBg: 'bg-blue-50 text-blue-800 border-blue-200',
  },
  2: {
    accentText: 'text-emerald-700',
    barAct: 'bg-emerald-600',
    barHw: 'bg-emerald-300',
    softBg: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
  3: {
    accentText: 'text-amber-700',
    barAct: 'bg-amber-600',
    barHw: 'bg-amber-300',
    softBg: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  4: {
    accentText: 'text-indigo-700',
    barAct: 'bg-indigo-600',
    barHw: 'bg-indigo-300',
    softBg: 'bg-indigo-50 text-indigo-800 border-indigo-200',
  },
};

export function TeacherTeamsView({
  token,
  students,
  topics,
  homeworks,
  homeworkSubmissions,
  activityScores,
  teamNames,
  onRefresh,
  onToast,
}: TeacherTeamsViewProps) {
  const [teamFilter, setTeamFilter] = useState<'all' | 'unassigned' | 1 | 2 | 3 | 4>('all');
  const [entryDate, setEntryDate] = useState(getTodayIso());
  const [entryTopicId, setEntryTopicId] = useState<string>('');
  const [entryNote, setEntryNote] = useState('');
  const [customPointsByStudent, setCustomPointsByStudent] = useState<Record<number, string>>({});
  const [busyKey, setBusyKey] = useState<string | null>(null);

  // Team names modal
  const [showNamesModal, setShowNamesModal] = useState(false);
  const [nameDrafts, setNameDrafts] = useState<Record<number, string>>({
    1: teamNames[1] || DEFAULT_TEAM_NAMES[1],
    2: teamNames[2] || DEFAULT_TEAM_NAMES[2],
    3: teamNames[3] || DEFAULT_TEAM_NAMES[3],
    4: teamNames[4] || DEFAULT_TEAM_NAMES[4],
  });
  const [savingNames, setSavingNames] = useState(false);

  const standings = useMemo(
    () =>
      calculateTeamStandings(
        students,
        homeworks,
        homeworkSubmissions,
        activityScores,
        teamNames,
      ),
    [students, homeworks, homeworkSubmissions, activityScores, teamNames],
  );

  const rankByTeam = useMemo(() => {
    const sorted = [...standings].sort((a, b) => {
      if (b.combinedTotal !== a.combinedTotal) return b.combinedTotal - a.combinedTotal;
      if (b.activityTotal !== a.activityTotal) return b.activityTotal - a.activityTotal;
      return a.teamNumber - b.teamNumber;
    });
    const map = new Map<number, number>();
    sorted.forEach((t, idx) => {
      if (t.combinedTotal > 0 || t.memberCount > 0) {
        map.set(t.teamNumber, idx + 1);
      }
    });
    return map;
  }, [standings]);

  const maxBarTotal = useMemo(() => {
    let m = 1;
    for (const t of standings) {
      if (t.combinedTotal > m) m = t.combinedTotal;
      if (t.activityTotal > m) m = t.activityTotal;
      if (t.homeworkTotal > m) m = t.homeworkTotal;
    }
    return m;
  }, [standings]);

  const studentScoresMap = useMemo(() => {
    const hwMap = new Map(homeworks.map((h) => [h.id, h]));
    const hwTotals = new Map<number, number>();
    for (const sub of homeworkSubmissions) {
      const hw = hwMap.get(sub.homeworkId);
      if (!hw && homeworks.length > 0) continue;
      hwTotals.set(
        sub.studentId,
        (hwTotals.get(sub.studentId) ?? 0) + getHomeworkEarnedPoints(sub, hw),
      );
    }

    const actTotals = new Map<number, number>();
    for (const act of activityScores) {
      actTotals.set(act.studentId, (actTotals.get(act.studentId) ?? 0) + act.points);
    }

    return {hwTotals, actTotals};
  }, [homeworks, homeworkSubmissions, activityScores]);

  const filteredStudents = useMemo(() => {
    return students.filter((s) => {
      if (teamFilter === 'all') return true;
      if (teamFilter === 'unassigned') return s.teamNumber === null;
      return s.teamNumber === teamFilter;
    });
  }, [students, teamFilter]);

  const unassignedCount = useMemo(
    () => students.filter((s) => s.teamNumber === null).length,
    [students],
  );

  const scopedStudentMap = useMemo(
    () => new Map(students.map((s) => [s.id, s])),
    [students],
  );
  const topicMap = useMemo(() => new Map(topics.map((t) => [t.id, t])), [topics]);

  const recentActivityLogs = useMemo(() => {
    return activityScores
      .filter((a) => scopedStudentMap.has(a.studentId))
      .slice(0, 30);
  }, [activityScores, scopedStudentMap]);

  async function assignStudentTeam(studentId: number, teamNumber: number | null) {
    setBusyKey(`team-${studentId}`);
    try {
      await apiFetch('/api/teacher/student-teams', {
        method: 'PUT',
        token,
        body: {assignments: [{studentId, teamNumber}]},
      });
      await onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Баг онооход алдаа гарлаа.', true);
    } finally {
      setBusyKey(null);
    }
  }

  async function handleAutoDistribute(onlyUnassigned: boolean) {
    const targets = onlyUnassigned
      ? students.filter((s) => s.teamNumber === null)
      : students;
    if (targets.length === 0) {
      onToast('Хуваарилах сурагч алга байна.', true);
      return;
    }

    // Balance against current counts when distributing only unassigned
    const counts = [0, 0, 0, 0];
    if (onlyUnassigned) {
      for (const s of students) {
        if (s.teamNumber && s.teamNumber >= 1 && s.teamNumber <= 4) {
          counts[s.teamNumber - 1] += 1;
        }
      }
    }

    const assignments = targets.map((st, idx) => {
      if (!onlyUnassigned) {
        return {studentId: st.id, teamNumber: (idx % 4) + 1};
      }
      let minIdx = 0;
      for (let i = 1; i < 4; i++) {
        if (counts[i] < counts[minIdx]) minIdx = i;
      }
      counts[minIdx] += 1;
      return {studentId: st.id, teamNumber: minIdx + 1};
    });

    setBusyKey('distribute');
    try {
      await apiFetch('/api/teacher/student-teams', {
        method: 'PUT',
        token,
        body: {assignments},
      });
      await onRefresh();
      onToast(`${targets.length} сурагчийг 4 багт тэнцүү хуваариллаа.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Хуваарилахад алдаа гарлаа.', true);
    } finally {
      setBusyKey(null);
    }
  }

  async function addActivityForStudent(studentId: number, points: number, customNote?: string) {
    if (!Number.isInteger(points) || points === 0 || points < -100 || points > 1000) {
      onToast('Идэвхийн оноо 0-ээс ялгаатай бүхэл тоо (-100..1000) байна.', true);
      return;
    }
    setBusyKey(`act-${studentId}`);
    try {
      await apiFetch('/api/teacher/activity-scores', {
        method: 'POST',
        token,
        body: {
          entries: [
            {
              studentId,
              points,
              date: entryDate,
              topicId: entryTopicId ? Number(entryTopicId) : null,
              note: (customNote ?? entryNote).trim(),
            },
          ],
        },
      });
      setCustomPointsByStudent((prev) => {
        const next = {...prev};
        delete next[studentId];
        return next;
      });
      await onRefresh();
      const st = scopedStudentMap.get(studentId);
      onToast(
        `${st?.fullName ?? 'Сурагч'}-д ${points > 0 ? `+${points}` : points} идэвхийн оноо бүртгэлээ.`,
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Оноо бүртгэхэд алдаа гарлаа.', true);
    } finally {
      setBusyKey(null);
    }
  }

  async function addActivityForTeam(teamNumber: number, points: number) {
    const members = students.filter((s) => s.teamNumber === teamNumber);
    if (members.length === 0) {
      onToast(
        `${teamNames[teamNumber] || DEFAULT_TEAM_NAMES[teamNumber]}-т сурагч хуваарилагдаагүй байна.`,
        true,
      );
      return;
    }
    setBusyKey(`team-act-${teamNumber}`);
    try {
      await apiFetch('/api/teacher/activity-scores', {
        method: 'POST',
        token,
        body: {
          entries: members.map((m) => ({
            studentId: m.id,
            points,
            date: entryDate,
            topicId: entryTopicId ? Number(entryTopicId) : null,
            note: entryNote.trim() || `${teamNames[teamNumber] || `${teamNumber}-р баг`} багийн оноо`,
          })),
        },
      });
      await onRefresh();
      onToast(
        `${teamNames[teamNumber] || DEFAULT_TEAM_NAMES[teamNumber]}-ийн ${members.length} гишүүнд тус бүр +${points} оноо нэмлээ.`,
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Багийн оноо нэмэхэд алдаа гарлаа.', true);
    } finally {
      setBusyKey(null);
    }
  }

  async function handleDeleteActivity(id: number) {
    setBusyKey(`del-${id}`);
    try {
      await apiFetch(`/api/teacher/activity-scores/${id}`, {
        method: 'DELETE',
        token,
      });
      await onRefresh();
      onToast('Идэвхийн онооны бичлэг устгагдлаа.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Устгаж чадсангүй.', true);
    } finally {
      setBusyKey(null);
    }
  }

  async function handleSaveTeamNames(e: FormEvent) {
    e.preventDefault();
    setSavingNames(true);
    try {
      await apiFetch('/api/teacher/team-names', {
        method: 'PUT',
        token,
        body: {teamNames: nameDrafts},
      });
      setShowNamesModal(false);
      await onRefresh();
      onToast('Багийн нэрс шинэчлэгдлээ.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Хадгалж чадсангүй.', true);
    } finally {
      setSavingNames(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Header & Distribution Bar */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <UsersRound className="w-5 h-5 text-blue-700" />
            <h2 className="font-display text-base font-bold text-slate-900">
              4 багийн идэвх ба гэрийн даалгаврын оноо
            </h2>
          </div>
          <p className="mt-1 text-xs text-slate-500">
            Сурагчдыг 4 багт хуваарилж баг бүрийн идэвхийн болон гэрийн даалгаврын нийлбэр оноог хянана уу.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setNameDrafts({
                1: teamNames[1] || DEFAULT_TEAM_NAMES[1],
                2: teamNames[2] || DEFAULT_TEAM_NAMES[2],
                3: teamNames[3] || DEFAULT_TEAM_NAMES[3],
                4: teamNames[4] || DEFAULT_TEAM_NAMES[4],
              });
              setShowNamesModal(true);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg whitespace-nowrap cursor-pointer"
          >
            <Pencil className="w-3.5 h-3.5" />
            <span>Багийн нэр засах</span>
          </button>

          {unassignedCount > 0 && unassignedCount < students.length && (
            <button
              type="button"
              disabled={busyKey === 'distribute'}
              onClick={() => handleAutoDistribute(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              <Shuffle className="w-3.5 h-3.5" />
              <span>Үлдсэн {unassignedCount} сурагчийг хуваах</span>
            </button>
          )}

          <button
            type="button"
            disabled={busyKey === 'distribute' || students.length === 0}
            onClick={() => handleAutoDistribute(false)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg whitespace-nowrap cursor-pointer disabled:opacity-50"
          >
            <Shuffle className="w-3.5 h-3.5" />
            <span>Бүгдийг 4 багт тэнцүү хуваах</span>
          </button>
        </div>
      </section>

      {/* 4 Team Summary Cards */}
      <section className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        {standings.map((team) => {
          const rank = rankByTeam.get(team.teamNumber);
          const color = TEAM_COLORS[team.teamNumber] ?? TEAM_COLORS[1];
          const avgPerMember =
            team.memberCount > 0 ? Math.round(team.combinedTotal / team.memberCount) : 0;
          const isTeamBusy = busyKey === `team-act-${team.teamNumber}`;

          return (
            <div
              key={team.teamNumber}
              className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-xs font-medium text-slate-500 font-mono tabular-nums">
                      Баг {team.teamNumber} · {team.memberCount} сурагч
                    </div>
                    <h3 className="mt-0.5 font-display text-lg font-bold text-slate-900">
                      {team.teamName}
                    </h3>
                  </div>
                  {rank && (
                    <span
                      className={`px-2 py-0.5 text-xs font-semibold border rounded ${color.softBg} font-mono tabular-nums`}
                    >
                      #{rank}
                    </span>
                  )}
                </div>

                <div className="mt-4 pt-3 border-t border-slate-100 grid grid-cols-3 gap-2">
                  <div>
                    <div className="text-[11px] text-slate-500">Идэвх</div>
                    <div
                      className={`mt-0.5 font-mono tabular-nums text-lg font-bold ${color.accentText}`}
                    >
                      {team.activityTotal}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">Даалгавар</div>
                    <div className="mt-0.5 font-mono tabular-nums text-lg font-bold text-slate-900">
                      {team.homeworkTotal}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-[11px] text-slate-500">Нийт</div>
                    <div className="mt-0.5 font-mono tabular-nums text-lg font-bold text-slate-900">
                      {team.combinedTotal}
                    </div>
                  </div>
                </div>

                <div className="mt-3 text-[11px] text-slate-500 font-mono tabular-nums flex items-center justify-between">
                  <span>Дундаж / сурагч:</span>
                  <span className="font-semibold text-slate-700">{avgPerMember} оноо</span>
                </div>
              </div>

              {/* Quick Team-Wide Activity Bonus */}
              <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-slate-500">Багийн идэвх:</span>
                <div className="flex items-center gap-1">
                  {[1, 2, 5].map((pts) => (
                    <button
                      key={pts}
                      type="button"
                      disabled={isTeamBusy || team.memberCount === 0}
                      onClick={() => addActivityForTeam(team.teamNumber, pts)}
                      className="px-2 py-1 text-xs font-mono font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-40 rounded cursor-pointer"
                    >
                      +{pts}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          );
        })}
      </section>

      {/* Comparative Breakdown Section */}
      <section className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h3 className="font-display text-sm font-bold text-slate-900">
              Багуудын онооны харьцуулалт
            </h3>
            <p className="text-xs text-slate-500">
              Баг бүрийн идэвхийн оноо болон гэрийн даалгаврын онооны харьцаа.
            </p>
          </div>
          <div className="flex items-center gap-4 text-xs text-slate-600">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-blue-600 inline-block" />
              Идэвхийн оноо
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-slate-400 inline-block" />
              Гэрийн даалгавар
            </span>
          </div>
        </div>

        <div className="space-y-3.5">
          {standings.map((team) => {
            const color = TEAM_COLORS[team.teamNumber] ?? TEAM_COLORS[1];
            const actPct = Math.round((team.activityTotal / maxBarTotal) * 100);
            const hwPct = Math.round((team.homeworkTotal / maxBarTotal) * 100);
            return (
              <div key={`bar-${team.teamNumber}`} className="grid grid-cols-12 items-center gap-3">
                <div className="col-span-4 sm:col-span-3 text-xs font-semibold text-slate-800 truncate">
                  {team.teamName}{' '}
                  <span className="text-slate-400 font-normal font-mono">({team.memberCount})</span>
                </div>
                <div className="col-span-5 sm:col-span-7 space-y-1.5">
                  <div className="h-2 bg-slate-100 rounded-sm overflow-hidden">
                    <div
                      className={`h-full ${color.barAct} transition-all`}
                      style={{width: `${Math.min(100, Math.max(0, actPct))}%`}}
                    />
                  </div>
                  <div className="h-2 bg-slate-100 rounded-sm overflow-hidden">
                    <div
                      className="h-full bg-slate-400 transition-all"
                      style={{width: `${Math.min(100, Math.max(0, hwPct))}%`}}
                    />
                  </div>
                </div>
                <div className="col-span-3 sm:col-span-2 text-right font-mono tabular-nums text-xs">
                  <div className={`font-bold ${color.accentText}`}>+{team.activityTotal} идэвх</div>
                  <div className="text-slate-600">{team.homeworkTotal} даалгавар</div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Activity Recording Context + Roster */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-base font-bold text-slate-900">
                Сурагчдын баг хуваарилалт ба Идэвх бүртгэл
              </h3>
              <p className="mt-0.5 text-xs text-slate-500">
                Сурагчийн багийг <span className="font-mono">1–4</span> товчоор шууд сольж, хичээлийн идэвхийн оноог нэмнэ үү.
              </p>
            </div>

            <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => setTeamFilter('all')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer ${
                  teamFilter === 'all' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                }`}
              >
                Бүгд ({students.length})
              </button>
              {[1, 2, 3, 4].map((num) => (
                <button
                  key={num}
                  type="button"
                  onClick={() => setTeamFilter(num as 1 | 2 | 3 | 4)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer ${
                    teamFilter === num ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                  }`}
                >
                  {teamNames[num] || `${num}-р баг`}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setTeamFilter('unassigned')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer ${
                  teamFilter === 'unassigned'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600'
                }`}
              >
                Хуваарилаагүй ({unassignedCount})
              </button>
            </div>
          </div>

          {/* Activity Entry Defaults Bar */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3.5 bg-slate-50 border border-slate-200 rounded-lg">
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                Огноо
              </label>
              <input
                type="date"
                value={entryDate}
                onChange={(e) => setEntryDate(e.target.value)}
                className="w-full px-3 py-1.5 text-xs font-mono border border-slate-300 rounded-lg bg-white"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                Холбогдох сэдэв (заавал биш)
              </label>
              <select
                value={entryTopicId}
                onChange={(e) => setEntryTopicId(e.target.value)}
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="">Ерөнхий хичээл</option>
                {topics.map((t) => (
                  <option key={t.id} value={t.id}>
                    {String(t.orderIndex).padStart(2, '0')}. {t.title}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                Тайлбар (заавал биш)
              </label>
              <input
                type="text"
                value={entryNote}
                onChange={(e) => setEntryNote(e.target.value)}
                placeholder="Ж: Самбарт бодлого бодсон"
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              />
            </div>
          </div>
        </div>

        {filteredStudents.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            Энэ шүүлтэд тохирох сурагч алга байна.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
                  <th className="py-3 px-6">Сурагч</th>
                  <th className="py-3 px-4">Баг сонгох</th>
                  <th className="py-3 px-4 text-right">Идэвхийн оноо</th>
                  <th className="py-3 px-4">Идэвх нэмэх</th>
                  <th className="py-3 px-4 text-right">Гэрийн даалгавар</th>
                  <th className="py-3 px-6 text-right">Нийт оноо</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredStudents.map((st) => {
                  const actPts = studentScoresMap.actTotals.get(st.id) ?? 0;
                  const hwPts = studentScoresMap.hwTotals.get(st.id) ?? 0;
                  const totalPts = actPts + hwPts;
                  const draftPts = customPointsByStudent[st.id] ?? '';
                  const isBusy =
                    busyKey === `team-${st.id}` || busyKey === `act-${st.id}`;

                  return (
                    <tr key={st.id} className="hover:bg-slate-50/50">
                      <td className="py-3 px-6">
                        <div className="font-medium text-slate-900">{st.fullName}</div>
                        <div className="text-xs font-mono text-slate-400">
                          {st.studentCode} · {st.className}
                        </div>
                      </td>

                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="inline-flex items-center gap-0.5 p-0.5 bg-slate-100 rounded-lg border border-slate-200">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => assignStudentTeam(st.id, null)}
                            title="Багаас хасах"
                            className={`px-2 py-1 text-xs font-mono rounded-md cursor-pointer ${
                              st.teamNumber === null
                                ? 'bg-white text-slate-800 shadow-sm font-semibold'
                                : 'text-slate-400 hover:text-slate-700'
                            }`}
                          >
                            —
                          </button>
                          {[1, 2, 3, 4].map((num) => (
                            <button
                              key={num}
                              type="button"
                              disabled={isBusy}
                              onClick={() => assignStudentTeam(st.id, num)}
                              title={teamNames[num] || `${num}-р баг`}
                              className={`px-2.5 py-1 text-xs font-mono rounded-md cursor-pointer ${
                                st.teamNumber === num
                                  ? 'bg-blue-700 text-white shadow-sm font-semibold'
                                  : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                              }`}
                            >
                              {num}
                            </button>
                          ))}
                        </div>
                      </td>

                      <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-blue-700">
                        {actPts}
                      </td>

                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          {[1, 2, 5].map((pts) => (
                            <button
                              key={pts}
                              type="button"
                              disabled={isBusy}
                              onClick={() => addActivityForStudent(st.id, pts)}
                              className="px-2 py-1 text-xs font-mono font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded cursor-pointer disabled:opacity-50"
                            >
                              +{pts}
                            </button>
                          ))}
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => addActivityForStudent(st.id, -1)}
                            className="px-2 py-1 text-xs font-mono font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded cursor-pointer disabled:opacity-50"
                          >
                            -1
                          </button>
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              const val = Number(draftPts);
                              if (!Number.isInteger(val) || val === 0) {
                                onToast('Бүхэл тоо оруулна уу.', true);
                                return;
                              }
                              addActivityForStudent(st.id, val);
                            }}
                            className="inline-flex items-center ml-1"
                          >
                            <input
                              type="number"
                              value={draftPts}
                              onChange={(e) =>
                                setCustomPointsByStudent((prev) => ({
                                  ...prev,
                                  [st.id]: e.target.value,
                                }))
                              }
                              placeholder="±оноо"
                              className="w-16 px-2 py-1 text-xs font-mono border border-slate-300 rounded-l bg-white focus:outline-none focus:border-blue-600"
                            />
                            <button
                              type="submit"
                              disabled={isBusy || !draftPts}
                              aria-label="Идэвх нэмэх"
                              className="px-2 py-1 text-xs font-semibold text-white bg-slate-800 hover:bg-slate-900 disabled:opacity-40 rounded-r cursor-pointer"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </form>
                        </div>
                      </td>

                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                        {hwPts}
                      </td>

                      <td className="py-3 px-6 text-right font-mono tabular-nums font-bold text-slate-900">
                        {totalPts}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Recent Activity Log */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Award className="w-4 h-4 text-blue-700" />
            <h3 className="font-display text-sm font-bold text-slate-900">
              Сүүлийн идэвхийн бүртгэл
            </h3>
          </div>
          <span className="text-xs text-slate-500 font-mono tabular-nums">
            Сүүлийн {recentActivityLogs.length} бичлэг
          </span>
        </div>

        {recentActivityLogs.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            Одоогоор идэвхийн оноо бүртгэгдээгүй байна. Дээрх товчуудаас оноо нэмнэ үү.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-6">Огноо</th>
                  <th className="py-2.5 px-4">Сурагч</th>
                  <th className="py-2.5 px-4">Баг</th>
                  <th className="py-2.5 px-4">Сэдэв / Тайлбар</th>
                  <th className="py-2.5 px-4 text-right">Оноо</th>
                  <th className="py-2.5 px-6 text-right">Устгах</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {recentActivityLogs.map((log) => {
                  const st = scopedStudentMap.get(log.studentId);
                  const topic = log.topicId ? topicMap.get(log.topicId) : undefined;
                  return (
                    <tr key={log.id} className="hover:bg-slate-50/60">
                      <td className="py-2.5 px-6 font-mono tabular-nums text-xs text-slate-500 whitespace-nowrap">
                        {formatMnDate(log.date)}
                      </td>
                      <td className="py-2.5 px-4 font-medium text-slate-900">
                        {st?.fullName ?? '—'}
                      </td>
                      <td className="py-2.5 px-4 text-xs text-slate-600 whitespace-nowrap">
                        {st?.teamNumber
                          ? teamNames[st.teamNumber] || `${st.teamNumber}-р баг`
                          : 'Хуваарилаагүй'}
                      </td>
                      <td className="py-2.5 px-4 text-xs text-slate-600">
                        {topic ? topic.title : 'Ерөнхий хичээл'}
                        {log.note ? ` · ${log.note}` : ''}
                      </td>
                      <td
                        className={`py-2.5 px-4 text-right font-mono tabular-nums font-bold ${
                          log.points > 0 ? 'text-emerald-700' : 'text-rose-700'
                        }`}
                      >
                        {log.points > 0 ? `+${log.points}` : log.points}
                      </td>
                      <td className="py-2.5 px-6 text-right">
                        <button
                          type="button"
                          disabled={busyKey === `del-${log.id}`}
                          onClick={() => handleDeleteActivity(log.id)}
                          aria-label="Идэвхийн бичлэг устгах"
                          className="p-1.5 text-slate-400 hover:text-rose-600 rounded cursor-pointer disabled:opacity-40"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Edit Team Names Modal */}
      {showNamesModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-6 shadow-xl">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200">
              <h3 className="font-display font-bold text-slate-900">4 багийн нэр засах</h3>
              <button
                type="button"
                onClick={() => setShowNamesModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveTeamNames} className="mt-4 space-y-3.5">
              {[1, 2, 3, 4].map((num) => (
                <div key={num}>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {num}-р багийн нэр
                  </label>
                  <input
                    type="text"
                    required
                    value={nameDrafts[num] ?? ''}
                    onChange={(e) =>
                      setNameDrafts((prev) => ({...prev, [num]: e.target.value}))
                    }
                    placeholder={DEFAULT_TEAM_NAMES[num]}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              ))}
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowNamesModal(false)}
                  className="px-4 py-2 text-xs font-medium bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                >
                  Цуцлах
                </button>
                <button
                  type="submit"
                  disabled={savingNames}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-lg cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{savingNames ? 'Хадгалж байна...' : 'Хадгалах'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
