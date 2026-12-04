import type {
  ActivityScore,
  AttendanceRecord,
  AttendanceStatus,
  Exam,
  ExamResult,
  Homework,
  HomeworkStatus,
  HomeworkSubmission,
  Student,
  TeamStanding,
} from '../types';

export const DEFAULT_TEAM_NAMES: Record<number, string> = {
  1: '1-р баг',
  2: '2-р баг',
  3: '3-р баг',
  4: '4-р баг',
};

export function getHomeworkEarnedPoints(
  sub: HomeworkSubmission,
  hw: Homework | undefined,
): number {
  if (typeof sub.score === 'number') return sub.score;
  const max = hw?.maxScore ?? 100;
  if (sub.status === 'completed') return max;
  if (sub.status === 'partial') return Math.round(max * 0.5);
  return 0;
}

export function calculateTeamStandings(
  students: Student[],
  homeworks: Homework[],
  homeworkSubmissions: HomeworkSubmission[],
  activityScores: ActivityScore[],
  teamNames: Record<number, string> = DEFAULT_TEAM_NAMES,
): TeamStanding[] {
  const hwMap = new Map(homeworks.map((h) => [h.id, h]));

  const hwPointsByStudent = new Map<number, number>();
  for (const sub of homeworkSubmissions) {
    const hw = hwMap.get(sub.homeworkId);
    if (!hw && homeworks.length > 0) continue;
    const prev = hwPointsByStudent.get(sub.studentId) ?? 0;
    hwPointsByStudent.set(sub.studentId, prev + getHomeworkEarnedPoints(sub, hw));
  }

  const actPointsByStudent = new Map<number, number>();
  for (const act of activityScores) {
    const prev = actPointsByStudent.get(act.studentId) ?? 0;
    actPointsByStudent.set(act.studentId, prev + act.points);
  }

  return [1, 2, 3, 4].map((num) => {
    const members = students.filter((s) => s.teamNumber === num);
    let activityTotal = 0;
    let homeworkTotal = 0;
    for (const m of members) {
      activityTotal += actPointsByStudent.get(m.id) ?? 0;
      homeworkTotal += hwPointsByStudent.get(m.id) ?? 0;
    }
    return {
      teamNumber: num,
      teamName: teamNames[num] || DEFAULT_TEAM_NAMES[num],
      memberCount: members.length,
      activityTotal,
      homeworkTotal,
      combinedTotal: activityTotal + homeworkTotal,
    };
  });
}

export const HOMEWORK_STATUS_META: Record<
  HomeworkStatus,
  {label: string; short: string; textColor: string; bgSubtle: string}
> = {
  completed: {
    label: 'Хийсэн',
    short: 'Х',
    textColor: 'text-emerald-700',
    bgSubtle: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
  partial: {
    label: 'Дутуу',
    short: 'Д',
    textColor: 'text-amber-700',
    bgSubtle: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  missing: {
    label: 'Хийгээгүй',
    short: 'Ү',
    textColor: 'text-rose-700',
    bgSubtle: 'bg-rose-50 text-rose-800 border-rose-200',
  },
  excused: {
    label: 'Чөлөөтэй',
    short: 'Ч',
    textColor: 'text-slate-600',
    bgSubtle: 'bg-slate-100 text-slate-700 border-slate-200',
  },
};

export const ATTENDANCE_STATUS_META: Record<
  AttendanceStatus,
  {label: string; short: string; textColor: string; cellClass: string}
> = {
  present: {
    label: 'Ирсэн',
    short: 'И',
    textColor: 'text-emerald-700',
    cellClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
  late: {
    label: 'Хоцорсон',
    short: 'Х',
    textColor: 'text-amber-700',
    cellClass: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  absent: {
    label: 'Тасалсан',
    short: 'Т',
    textColor: 'text-rose-700',
    cellClass: 'bg-rose-50 text-rose-800 border-rose-200',
  },
  excused: {
    label: 'Чөлөөтэй',
    short: 'Ч',
    textColor: 'text-slate-600',
    cellClass: 'bg-slate-100 text-slate-700 border-slate-200',
  },
};

export function formatMnDate(dateStr: string): string {
  if (!dateStr) return '—';
  return dateStr.replaceAll('-', '.');
}

export function getTodayIso(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export interface StudentProgressSummary {
  hwCompleted: number;
  hwTotal: number;
  hwRate: number | null;
  hwAvgScorePercent: number | null;
  examCount: number;
  examAvgPercent: number | null;
  presentCount: number;
  lateCount: number;
  absentCount: number;
  excusedCount: number;
  attendanceTotal: number;
  attendanceRate: number | null;
  standing: 'good' | 'attention' | 'risk' | 'none';
  standingLabel: string;
}

export function calculateStudentSummary(
  studentId: number,
  homeworks: Homework[],
  submissions: HomeworkSubmission[],
  exams: Exam[],
  examResults: ExamResult[],
  attendance: AttendanceRecord[],
): StudentProgressSummary {
  const subMap = new Map<number, HomeworkSubmission>();
  for (const s of submissions) {
    if (s.studentId === studentId) subMap.set(s.homeworkId, s);
  }

  let hwEvaluated = 0;
  let hwCompletedPoints = 0;
  let hwScoreSum = 0;
  let hwScoreCount = 0;

  for (const hw of homeworks) {
    const sub = subMap.get(hw.id);
    if (!sub) continue;
    if (sub.status === 'excused') continue;
    hwEvaluated += 1;
    if (sub.status === 'completed') hwCompletedPoints += 1;
    else if (sub.status === 'partial') hwCompletedPoints += 0.5;

    if (typeof sub.score === 'number' && hw.maxScore > 0) {
      hwScoreSum += (sub.score / hw.maxScore) * 100;
      hwScoreCount += 1;
    }
  }

  const hwRate =
    hwEvaluated > 0 ? Math.round((hwCompletedPoints / hwEvaluated) * 100) : null;
  const hwAvgScorePercent =
    hwScoreCount > 0 ? Math.round(hwScoreSum / hwScoreCount) : null;

  const examMap = new Map(exams.map((e) => [e.id, e]));
  let weightedSum = 0;
  let weightTotal = 0;
  let examCount = 0;

  for (const r of examResults) {
    if (r.studentId !== studentId) continue;
    const exam = examMap.get(r.examId);
    if (!exam || exam.maxScore <= 0) continue;
    const pct = (r.score / exam.maxScore) * 100;
    const w = exam.weight > 0 ? exam.weight : 1;
    weightedSum += pct * w;
    weightTotal += w;
    examCount += 1;
  }
  const examAvgPercent =
    weightTotal > 0 ? Math.round(weightedSum / weightTotal) : null;

  let presentCount = 0;
  let lateCount = 0;
  let absentCount = 0;
  let excusedCount = 0;

  for (const rec of attendance) {
    if (rec.studentId !== studentId) continue;
    if (rec.status === 'present') presentCount += 1;
    else if (rec.status === 'late') lateCount += 1;
    else if (rec.status === 'absent') absentCount += 1;
    else if (rec.status === 'excused') excusedCount += 1;
  }

  const attendanceTotal = presentCount + lateCount + absentCount + excusedCount;
  const countableDays = presentCount + lateCount + absentCount;
  const attendanceRate =
    countableDays > 0
      ? Math.round(((presentCount + lateCount * 0.75) / countableDays) * 100)
      : null;

  // Standing determination
  const signals: number[] = [];
  if (hwRate !== null) signals.push(hwRate);
  if (examAvgPercent !== null) signals.push(examAvgPercent);
  if (attendanceRate !== null) signals.push(attendanceRate);

  let standing: 'good' | 'attention' | 'risk' | 'none' = 'none';
  let standingLabel = 'Мэдээлэлгүй';

  if (signals.length > 0) {
    const avg = signals.reduce((a, b) => a + b, 0) / signals.length;
    if (avg >= 82 && (examAvgPercent === null || examAvgPercent >= 75)) {
      standing = 'good';
      standingLabel = 'Сайн';
    } else if (avg >= 65) {
      standing = 'attention';
      standingLabel = 'Анхаарах';
    } else {
      standing = 'risk';
      standingLabel = 'Хоцрогдолтой';
    }
  }

  return {
    hwCompleted: Math.round(hwCompletedPoints),
    hwTotal: hwEvaluated,
    hwRate,
    hwAvgScorePercent,
    examCount,
    examAvgPercent,
    presentCount,
    lateCount,
    absentCount,
    excusedCount,
    attendanceTotal,
    attendanceRate,
    standing,
    standingLabel,
  };
}
