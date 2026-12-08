export type UserRole = 'teacher' | 'student';

export type HomeworkStatus = 'completed' | 'partial' | 'missing' | 'excused';
export type AttendanceStatus = 'present' | 'late' | 'absent' | 'excused';

export interface AuthUser {
  role: UserRole;
  name: string;
  studentId?: number;
  studentCode?: string;
  className?: string;
}

export interface AuthStatusResponse {
  needsTeacherSetup: boolean;
  isEnvPasscodeManaged: boolean;
  classTitle: string;
  teacherName: string;
}

export interface ClassSettings {
  classTitle: string;
  teacherName: string;
  teacherUsername?: string;
  isEnvPasscodeManaged: boolean;
}

export interface Student {
  id: number;
  studentCode: string;
  fullName: string;
  className: string;
  teamNumber: number | null;
  createdAt: string;
}

export interface ClassGroup {
  id: number;
  name: string;
  description: string;
  createdAt: string;
}

export interface Topic {
  id: number;
  orderIndex: number;
  title: string;
  description: string;
  quarter: string;
  className: string;
  createdAt: string;
}

export interface Homework {
  id: number;
  topicId: number;
  title: string;
  dueDate: string;
  maxScore: number;
}

export interface HomeworkSubmission {
  id: number;
  homeworkId: number;
  studentId: number;
  status: HomeworkStatus;
  score: number | null;
  note: string;
  updatedAt: string;
}

export interface Exam {
  id: number;
  topicId: number;
  title: string;
  examDate: string;
  maxScore: number;
  weight: number;
}

export interface ExamResult {
  id: number;
  examId: number;
  studentId: number;
  score: number;
  note: string;
  updatedAt: string;
}

export interface AttendanceRecord {
  id: number;
  studentId: number;
  date: string;
  topicId: number | null;
  status: AttendanceStatus;
  note: string;
}

export interface WorksheetProblem {
  id: number;
  worksheetId: number;
  orderIndex: number;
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

export interface StudentWorksheetProblem {
  id: number;
  worksheetId: number;
  orderIndex: number;
  sectionTitle: string;
  promptText: string;
  numeratorExpr: string;
  denominatorExpr: string;
  hint: string;
  points: number;
  answerNumerator?: string;
  answerDenominator?: string;
  solutionSteps?: string;
}

export interface Worksheet {
  id: number;
  topicId: number | null;
  title: string;
  gradeLevel: string;
  className: string;
  description: string;
  theorySummary: string;
  createdAt: string;
}

export interface WorksheetAnswerEntry {
  problemId: number;
  studentNumerator: string;
  studentDenominator: string;
  isCorrect: boolean;
  earnedPoints: number;
  feedback?: string;
}

export interface WorksheetSubmission {
  id: number;
  worksheetId: number;
  studentId: number;
  score: number;
  maxScore: number;
  answers: WorksheetAnswerEntry[];
  submittedAt: string;
}

export interface ActivityScore {
  id: number;
  studentId: number;
  topicId: number | null;
  date: string;
  points: number;
  note: string;
  updatedAt: string;
}

export interface TeamStanding {
  teamNumber: number;
  teamName: string;
  memberCount: number;
  activityTotal: number;
  homeworkTotal: number;
  combinedTotal: number;
}

export interface TeacherDashboardData {
  settings: ClassSettings;
  classes: ClassGroup[];
  students: Student[];
  topics: Topic[];
  homeworks: Homework[];
  homeworkSubmissions: HomeworkSubmission[];
  exams: Exam[];
  examResults: ExamResult[];
  attendance: AttendanceRecord[];
  worksheets: Worksheet[];
  worksheetProblems: WorksheetProblem[];
  worksheetSubmissions: WorksheetSubmission[];
  activityScores: ActivityScore[];
  teamNames: Record<number, string>;
}

export interface StudentExamView extends Exam {
  result: ExamResult | null;
  classAveragePercent: number | null;
}

export interface StudentHomeworkView extends Homework {
  submission: HomeworkSubmission | null;
}

export interface StudentWorksheetView extends Worksheet {
  problems: StudentWorksheetProblem[];
  submission: WorksheetSubmission | null;
}

export interface StudentProgressData {
  settings: {
    classTitle: string;
    teacherName: string;
  };
  student: Student;
  topics: Topic[];
  homeworks: StudentHomeworkView[];
  exams: StudentExamView[];
  attendance: AttendanceRecord[];
  worksheets: StudentWorksheetView[];
  activityScores: ActivityScore[];
  teamNames: Record<number, string>;
  classTeamStandings: TeamStanding[];
}

