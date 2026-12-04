import {checkSimplifiedFractionAnswer} from './mathEval';
import {calculateTeamStandings, DEFAULT_TEAM_NAMES} from './progress';
import type {
  ActivityScore,
  AttendanceRecord,
  AttendanceStatus,
  AuthStatusResponse,
  AuthUser,
  ClassGroup,
  Exam,
  ExamResult,
  Homework,
  HomeworkStatus,
  HomeworkSubmission,
  Student,
  StudentProgressData,
  TeacherDashboardData,
  Topic,
  Worksheet,
  WorksheetAnswerEntry,
  WorksheetProblem,
  WorksheetSubmission,
} from '../types';

const STORAGE_KEY = 'math_tracker_static_db_v1';

interface StoredStudent extends Student {
  passwordHash: string;
}

interface StaticDbState {
  nextId: number;
  settings: {
    classTitle: string;
    teacherName: string;
    teacherPasswordHash: string;
  };
  classes: ClassGroup[];
  students: StoredStudent[];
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

export class StaticApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function sha256Hex(input: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const buf = new TextEncoder().encode(input);
    const hash = await crypto.subtle.digest('SHA-256', buf);
    return toHex(new Uint8Array(hash));
  }
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

async function hashPassword(password: string): Promise<string> {
  const saltBytes = new Uint8Array(12);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(saltBytes);
  }
  const salt = toHex(saltBytes);
  const digest = await sha256Hex(`${salt}:${password}`);
  return `${salt}:${digest}`;
}

async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, expected] = parts;
  if (!salt || !expected) return false;
  const actual = await sha256Hex(`${salt}:${password}`);
  return actual === expected;
}

function createToken(payload: {role: 'teacher' | 'student'; studentId?: number}): string {
  const obj = {...payload, exp: Date.now() + 1000 * 60 * 60 * 12};
  return btoa(unescape(encodeURIComponent(JSON.stringify(obj))));
}

function parseToken(
  token: string | null | undefined,
): {role: 'teacher' | 'student'; studentId?: number; exp: number} | null {
  if (!token) return null;
  try {
    const raw = decodeURIComponent(escape(atob(token)));
    const parsed = JSON.parse(raw) as {role?: string; studentId?: number; exp?: number};
    if (!parsed || typeof parsed.exp !== 'number' || parsed.exp < Date.now()) return null;
    if (parsed.role !== 'teacher' && parsed.role !== 'student') return null;
    return {role: parsed.role, studentId: parsed.studentId, exp: parsed.exp};
  } catch {
    return null;
  }
}

function createInitialDb(): StaticDbState {
  const now = new Date().toISOString();
  const theorySummary = [
    '1. Алгебрийн бутархайн үндсэн чанар: Хүртвэр ба хуваарийг тэгээс ялгаатай ижил олон гишүүнтээр үржүүлэх буюу хуваахад бутархайн утга өөрчлөгдөхгүй.',
    '2. Нэг гишүүнтүүдийг хураахдаа тоон коэффициентийн хамгийн их ерөнхий хуваагчийг олж, ижил суурьтай зэргүүдийн илтгэгчийг хасна.',
    '3. Олон гишүүнт агуулсан бутархайг хураахын өмнө заавал үржигдэхүүн болгон задална (ерөнхий үржигдэхүүн хаалтнаас гаргах эсвэл a² - b² = (a - b)(a + b), (a ± b)² томьёо ашиглах). Нэмэгдэхүүнийг шууд хурааж болохгүй!',
  ].join('\n');

  const rawProblems: [number, string, string, string, string, string, string, string, string, number][] = [
    [1, 'А хэсэг · Нэг гишүүнтээр хураах', 'Бутархайг хураана уу:', '12x^3', '18x', '2x^2', '3', '12 ба 18-ийн ХИЕХ нь 6. Хувьсагчийн хувьд x^3 : x = x^2 болно.', '12x^3 / 18x = (6 · 2 · x · x^2) / (6 · 3 · x) = 2x^2 / 3', 1],
    [2, 'А хэсэг · Нэг гишүүнтээр хураах', 'Бутархайг хураана уу:', '15a^2b^4', '25ab^2', '3ab^2', '5', 'Тоон коэффициентийг 5-д хувааж, a болон b-ийн зэргүүдийг хасаарай.', '15a^2b^4 / 25ab^2 = 3ab^2 / 5', 1],
    [3, 'А хэсэг · Нэг гишүүнтээр хураах', 'Тэмдэг болон зэргийг нягталж хураана уу:', '-24m^4n^2', '36m^2n^5', '-2m^2', '3n^3', '24 ба 36-г 12-т хуваана. n^2 нь хуваарийн n^5-тай хураагдаад хуваарьт n^3 үлдэнэ.', '-24m^4n^2 / 36m^2n^5 = -2m^2 / 3n^3', 1],
    [4, 'А хэсэг · Нэг гишүүнтээр хураах', 'Бутархайг хураана уу:', '14p^3q^2', '7p^3q^4', '2', 'q^2', 'p^3 үржигдэхүүн бүрэн хураагдаж, хуваарьт q^2 үлдэнэ.', '14p^3q^2 / 7p^3q^4 = 2 / q^2', 1],
    [5, 'Б хэсэг · Ерөнхий үржигдэхүүн хаалтнаас гаргах', 'Эхлээд ерөнхий үржигдэхүүн хаалтнаас гаргаад хураана уу:', '3x + 6', '3x', 'x + 2', 'x', 'Хүртвэрийн 3x + 6 илэрхийллээс 3-ыг хаалтнаас гаргаарай.', '(3x + 6) / 3x = 3(x + 2) / (3 · x) = (x + 2) / x', 2],
    [6, 'Б хэсэг · Ерөнхий үржигдэхүүн хаалтнаас гаргах', 'Хүртвэр ба хуваарийг үржигдэхүүнд задалж хураана уу:', '4a - 8b', '6a - 12b', '2', '3', 'Хүртвэрээс 4-ийг, хуваариас 6-г гаргавал хоёуланд нь (a - 2b) үржигдэхүүн үүснэ.', '(4a - 8b) / (6a - 12b) = 4(a - 2b) / 6(a - 2b) = 2 / 3', 2],
    [7, 'Б хэсэг · Ерөнхий үржигдэхүүн хаалтнаас гаргах', 'Бутархайг хураана уу:', 'x^2 + 5x', 'x^2 - 5x', 'x + 5', 'x - 5', 'Хүртвэр болон хуваариас x-ийг хаалтнаас гаргаарай.', '(x^2 + 5x) / (x^2 - 5x) = (x + 5) / (x - 5)', 2],
    [8, 'Б хэсэг · Ерөнхий үржигдэхүүн хаалтнаас гаргах', 'Хялбарчилж бодно уу (хуваарь 1 бол 1 гэж бичнэ):', '2y^2 - 6y', 'y^2 - 3y', '2', '1', 'Хүртвэрээс 2y, хуваариас y-ийг гаргахад (y - 3) болон y хураагдана.', '(2y^2 - 6y) / (y^2 - 3y) = 2', 2],
    [9, 'В хэсэг · Хураангуй үржүүлэхийн томьёо ашиглах', 'Квадратуудын ялгаврын томьёогоор задалж хураана уу:', 'x^2 - 9', 'x + 3', 'x - 3', '1', 'x^2 - 9 = (x - 3)(x + 3) томьёог ашиглаарай.', '(x^2 - 9) / (x + 3) = x - 3', 3],
    [10, 'В хэсэг · Хураангуй үржүүлэхийн томьёо ашиглах', 'Бутархайг хураана уу:', 'a^2 - 16', 'a^2 + 4a', 'a - 4', 'a', 'Хүртвэрийг (a - 4)(a + 4), хуваарийг a(a + 4) хэлбэрт оруулаарай.', '(a^2 - 16) / (a^2 + 4a) = (a - 4) / a', 3],
    [11, 'В хэсэг · Хураангуй үржүүлэхийн томьёо ашиглах', 'Бүтэн квадратын болон ялгаврын томьёо ашиглан хураана уу:', 'x^2 + 4x + 4', 'x^2 - 4', 'x + 2', 'x - 2', 'x^2 + 4x + 4 = (x + 2)^2, харин x^2 - 4 = (x - 2)(x + 2) байна.', '(x^2 + 4x + 4) / (x^2 - 4) = (x + 2) / (x - 2)', 3],
    [12, 'В хэсэг · Хураангуй үржүүлэхийн томьёо ашиглах', 'Олон гишүүнтүүдийг бүрэн задалж хураана уу:', '2m^2 - 18', 'm^2 - 6m + 9', '2(m + 3)', 'm - 3', 'Хүртвэрээс 2-ыг гаргаад m^2 - 9-ийг задална. Хуваарь нь (m - 3)^2 болно.', '(2m^2 - 18) / (m^2 - 6m + 9) = 2(m + 3) / (m - 3)', 3],
  ];

  const worksheetProblems: WorksheetProblem[] = rawProblems.map((p, idx) => ({
    id: idx + 1,
    worksheetId: 1,
    orderIndex: p[0],
    sectionTitle: p[1],
    promptText: p[2],
    numeratorExpr: p[3],
    denominatorExpr: p[4],
    answerNumerator: p[5],
    answerDenominator: p[6],
    hint: p[7],
    solutionSteps: p[8],
    points: p[9],
  }));

  return {
    nextId: 100,
    settings: {
      classTitle: 'Математикийн ангиуд',
      teacherName: 'Математикийн багш',
      teacherPasswordHash: '',
    },
    classes: [
      {id: 1, name: '8Б', description: 'Үндсэн бүлэг', createdAt: now},
    ],
    students: [],
    topics: [
      {
        id: 1,
        orderIndex: 1,
        title: 'Алгебрийн бутархайг хураах үйлдэл',
        description:
          '8-р анги: Хүртвэр ба хуваарийг ерөнхий үржигдэхүүнд задалж, алгебрийн бутархайг хураах.',
        quarter: '2-р улирал',
        className: '',
        createdAt: now,
      },
    ],
    homeworks: [],
    homeworkSubmissions: [],
    exams: [],
    examResults: [],
    attendance: [],
    worksheets: [
      {
        id: 1,
        topicId: 1,
        title: '8-р анги: Алгебрийн бутархайг хураах үйлдэл — Ажлын хуудас №1',
        gradeLevel: '8-р анги',
        className: '',
        description:
          'Нэг гишүүнтээр хураах, ерөнхий үржигдэхүүн хаалтнаас гаргах болон хураангуй үржүүлэхийн томьёо ашиглан бутархайг хураах 12 бодлоготой цогц дасгал.',
        theorySummary,
        createdAt: now,
      },
    ],
    worksheetProblems,
    worksheetSubmissions: [],
    activityScores: [],
    teamNames: {...DEFAULT_TEAM_NAMES},
  };
}

function loadDb(): StaticDbState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      return JSON.parse(raw) as StaticDbState;
    }
  } catch {
    // ignore corrupt storage
  }
  const initial = createInitialDb();
  saveDb(initial);
  return initial;
}

function saveDb(db: StaticDbState): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
}

function allocId(db: StaticDbState): number {
  db.nextId += 1;
  return db.nextId;
}

function cleanStr(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

function ensureClass(db: StaticDbState, name: string, description = ''): void {
  const clean = cleanStr(name, 40);
  if (!clean) return;
  if (!db.classes.some((c) => c.name.toLowerCase() === clean.toLowerCase())) {
    db.classes.push({
      id: allocId(db),
      name: clean,
      description: cleanStr(description, 200),
      createdAt: new Date().toISOString(),
    });
  }
}

function buildTeacherSnapshot(db: StaticDbState): TeacherDashboardData {
  return {
    settings: {
      classTitle: db.settings.classTitle || 'Математикийн ангиуд',
      teacherName: db.settings.teacherName || 'Математикийн багш',
      isEnvPasscodeManaged: false,
    },
    classes: [...db.classes].sort((a, b) => a.name.localeCompare(b.name)),
    students: db.students
      .map(({passwordHash: _ph, ...rest}) => rest)
      .sort((a, b) => a.className.localeCompare(b.className) || a.fullName.localeCompare(b.fullName)),
    topics: [...db.topics].sort((a, b) => a.orderIndex - b.orderIndex || a.id - b.id),
    homeworks: [...db.homeworks],
    homeworkSubmissions: [...db.homeworkSubmissions],
    exams: [...db.exams],
    examResults: [...db.examResults],
    attendance: [...db.attendance],
    worksheets: [...db.worksheets],
    worksheetProblems: [...db.worksheetProblems],
    worksheetSubmissions: [...db.worksheetSubmissions],
    activityScores: [...db.activityScores],
    teamNames: {...DEFAULT_TEAM_NAMES, ...db.teamNames},
  };
}

function buildStudentProgress(db: StaticDbState, studentId: number): StudentProgressData {
  const found = db.students.find((s) => s.id === studentId);
  if (!found) throw new StaticApiError('Сурагчийн мэдээлэл олдсонгүй.', 404);
  const {passwordHash: _ph, ...student} = found;
  const topics = db.topics
    .filter((t) => !t.className || t.className === student.className)
    .sort((a, b) => a.orderIndex - b.orderIndex || a.id - b.id);
  const topicIds = new Set(topics.map((t) => t.id));

  const homeworks = db.homeworks
    .filter((h) => topicIds.has(h.topicId))
    .map((h) => ({
      ...h,
      submission:
        db.homeworkSubmissions.find((s) => s.homeworkId === h.id && s.studentId === studentId) ??
        null,
    }));

  const exams = db.exams
    .filter((e) => topicIds.has(e.topicId))
    .map((e) => {
      const results = db.examResults.filter((r) => r.examId === e.id);
      const mine = results.find((r) => r.studentId === studentId) ?? null;
      const avg =
        results.length > 0 && e.maxScore > 0
          ? Math.round(
              (results.reduce((sum, r) => sum + (r.score / e.maxScore) * 100, 0) /
                results.length),
            )
          : null;
      return {...e, result: mine, classAveragePercent: avg};
    });

  const attendance = db.attendance
    .filter((a) => a.studentId === studentId)
    .sort((a, b) => b.date.localeCompare(a.date));

  const worksheets = db.worksheets
    .filter((w) => !w.className || w.className === student.className)
    .map((w) => {
      const submission =
        db.worksheetSubmissions.find(
          (s) => s.worksheetId === w.id && s.studentId === studentId,
        ) ?? null;
      const problems = db.worksheetProblems
        .filter((p) => p.worksheetId === w.id)
        .sort((a, b) => a.orderIndex - b.orderIndex)
        .map((p) => {
          if (submission) return p;
          const {answerNumerator: _an, answerDenominator: _ad, solutionSteps: _ss, ...safe} = p;
          return safe;
        });
      return {...w, problems, submission};
    });

  const activityScores = db.activityScores
    .filter((a) => a.studentId === studentId)
    .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);

  const classStudents = db.students
    .filter((s) => s.className === student.className)
    .map(({passwordHash: _p, ...rest}) => rest);
  const classStudentIds = new Set(classStudents.map((s) => s.id));
  const teamNames = {...DEFAULT_TEAM_NAMES, ...db.teamNames};
  const classTeamStandings = calculateTeamStandings(
    classStudents,
    homeworks,
    db.homeworkSubmissions.filter((s) => classStudentIds.has(s.studentId)),
    db.activityScores.filter((a) => classStudentIds.has(a.studentId)),
    teamNames,
  );

  return {
    settings: {
      classTitle: db.settings.classTitle || 'Математикийн ангиуд',
      teacherName: db.settings.teacherName || 'Математикийн багш',
    },
    student,
    topics,
    homeworks,
    exams,
    attendance,
    worksheets,
    activityScores,
    teamNames,
    classTeamStandings,
  };
}

export async function handleStaticApi<T>(
  url: string,
  options: {method?: string; body?: unknown; token?: string | null} = {},
): Promise<T> {
  const method = (options.method ?? 'GET').toUpperCase();
  const body = (options.body ?? {}) as Record<string, unknown>;
  const pathname = url.split('?')[0];
  const db = loadDb();

  if (pathname === '/api/auth/status' && method === 'GET') {
    const res: AuthStatusResponse = {
      needsTeacherSetup: !db.settings.teacherPasswordHash,
      isEnvPasscodeManaged: false,
      classTitle: db.settings.classTitle || 'Математикийн ангиуд',
      teacherName: db.settings.teacherName || 'Математикийн багш',
    };
    return res as T;
  }

  if (pathname === '/api/auth/setup-teacher' && method === 'POST') {
    if (db.settings.teacherPasswordHash) {
      throw new StaticApiError('Багшийн нууц үг аль хэдийн тохируулагдсан байна.', 409);
    }
    const password = cleanStr(body.password, 128);
    if (password.length < 6) {
      throw new StaticApiError('Нууц үг хамгийн багадаа 6 тэмдэгт байх ёстой.', 400);
    }
    db.settings.teacherName = cleanStr(body.teacherName, 80) || 'Математикийн багш';
    db.settings.classTitle = cleanStr(body.classTitle, 80) || 'Математикийн ангиуд';
    db.settings.teacherPasswordHash = await hashPassword(password);
    saveDb(db);
    return {
      token: createToken({role: 'teacher'}),
      user: {role: 'teacher', name: db.settings.teacherName},
    } as T;
  }

  if (pathname === '/api/auth/login' && method === 'POST') {
    const password = cleanStr(body.password, 128);
    if (!password) throw new StaticApiError('Нууц үгээ оруулна уу.', 400);
    if (body.role === 'teacher') {
      if (!db.settings.teacherPasswordHash) {
        throw new StaticApiError('Эхлээд багшийн анхны нууц үгийг тохируулна уу.', 400);
      }
      const ok = await verifyPassword(password, db.settings.teacherPasswordHash);
      if (!ok) throw new StaticApiError('Багшийн нууц үг буруу байна.', 401);
      return {
        token: createToken({role: 'teacher'}),
        user: {role: 'teacher', name: db.settings.teacherName},
      } as T;
    }
    if (body.role === 'student') {
      const code = cleanStr(body.studentCode, 40).toLowerCase();
      if (!code) throw new StaticApiError('Сурагчийн нэвтрэх кодоо оруулна уу.', 400);
      const st = db.students.find((s) => s.studentCode.toLowerCase() === code);
      if (!st || !(await verifyPassword(password, st.passwordHash))) {
        throw new StaticApiError('Нэвтрэх код эсвэл нууц үг буруу байна.', 401);
      }
      const user: AuthUser = {
        role: 'student',
        studentId: st.id,
        studentCode: st.studentCode,
        name: st.fullName,
        className: st.className,
      };
      return {token: createToken({role: 'student', studentId: st.id}), user} as T;
    }
    throw new StaticApiError('Нэвтрэх төрөл буруу байна.', 400);
  }

  const auth = parseToken(options.token);
  if (!auth) throw new StaticApiError('Нэвтрэх эрх шаардлагатай.', 401);

  if (pathname === '/api/auth/me' && method === 'GET') {
    if (auth.role === 'teacher') {
      return {
        user: {role: 'teacher', name: db.settings.teacherName || 'Математикийн багш'},
      } as T;
    }
    const st = db.students.find((s) => s.id === auth.studentId);
    if (!st) throw new StaticApiError('Сурагчийн бүртгэл олдсонгүй.', 401);
    return {
      user: {
        role: 'student',
        studentId: st.id,
        studentCode: st.studentCode,
        name: st.fullName,
        className: st.className,
      },
    } as T;
  }

  if (pathname === '/api/auth/change-password' && method === 'POST') {
    const currentPassword = cleanStr(body.currentPassword, 128);
    const newPassword = cleanStr(body.newPassword, 128);
    if (newPassword.length < 4) {
      throw new StaticApiError('Шинэ нууц үг хамгийн багадаа 4 тэмдэгт байх ёстой.', 400);
    }
    if (auth.role === 'teacher') {
      if (!(await verifyPassword(currentPassword, db.settings.teacherPasswordHash))) {
        throw new StaticApiError('Одоогийн нууц үг буруу байна.', 401);
      }
      if (newPassword.length < 6) {
        throw new StaticApiError('Багшийн нууц үг хамгийн багадаа 6 тэмдэгт байх ёстой.', 400);
      }
      db.settings.teacherPasswordHash = await hashPassword(newPassword);
      saveDb(db);
      return {ok: true} as T;
    }
    const st = db.students.find((s) => s.id === auth.studentId);
    if (!st || !(await verifyPassword(currentPassword, st.passwordHash))) {
      throw new StaticApiError('Одоогийн нууц үг буруу байна.', 401);
    }
    st.passwordHash = await hashPassword(newPassword);
    saveDb(db);
    return {ok: true} as T;
  }

  // Student Routes
  if (pathname === '/api/student/progress' && method === 'GET') {
    if (auth.role !== 'student' || !auth.studentId) {
      throw new StaticApiError('Зөвхөн сурагчийн эрхээр хандах боломжтой.', 403);
    }
    return buildStudentProgress(db, auth.studentId) as T;
  }

  const wsSubmitMatch = pathname.match(/^\/api\/student\/worksheets\/(\d+)\/submit$/);
  if (wsSubmitMatch && method === 'POST') {
    if (auth.role !== 'student' || !auth.studentId) {
      throw new StaticApiError('Зөвхөн сурагчийн эрхээр хандах боломжтой.', 403);
    }
    const wsId = Number(wsSubmitMatch[1]);
    const problems = db.worksheetProblems
      .filter((p) => p.worksheetId === wsId)
      .sort((a, b) => a.orderIndex - b.orderIndex);
    const rawAnswers = Array.isArray(body.answers) ? body.answers : [];
    const answerMap = new Map<number, {studentNumerator: string; studentDenominator: string}>();
    for (const item of rawAnswers as {problemId?: number; studentNumerator?: string; studentDenominator?: string}[]) {
      if (item && typeof item.problemId === 'number') {
        answerMap.set(item.problemId, {
          studentNumerator: cleanStr(item.studentNumerator ?? '', 120),
          studentDenominator: cleanStr(item.studentDenominator ?? '1', 120) || '1',
        });
      }
    }
    let totalScore = 0;
    let maxScore = 0;
    const gradedAnswers: WorksheetAnswerEntry[] = problems.map((p) => {
      maxScore += p.points;
      const ans = answerMap.get(p.id) ?? {studentNumerator: '', studentDenominator: '1'};
      const check = checkSimplifiedFractionAnswer(
        ans.studentNumerator,
        ans.studentDenominator,
        p.answerNumerator,
        p.answerDenominator,
      );
      const earned = check.isCorrect ? p.points : 0;
      totalScore += earned;
      return {
        problemId: p.id,
        studentNumerator: ans.studentNumerator,
        studentDenominator: ans.studentNumerator ? ans.studentDenominator : '',
        isCorrect: check.isCorrect,
        earnedPoints: earned,
        feedback: check.feedback,
      };
    });
    const now = new Date().toISOString();
    const existingIdx = db.worksheetSubmissions.findIndex(
      (s) => s.worksheetId === wsId && s.studentId === auth.studentId,
    );
    const submission: WorksheetSubmission = {
      id: existingIdx >= 0 ? db.worksheetSubmissions[existingIdx].id : allocId(db),
      worksheetId: wsId,
      studentId: auth.studentId,
      score: totalScore,
      maxScore,
      answers: gradedAnswers,
      submittedAt: now,
    };
    if (existingIdx >= 0) db.worksheetSubmissions[existingIdx] = submission;
    else db.worksheetSubmissions.push(submission);
    saveDb(db);
    return {
      submission,
      solutions: problems.map((p) => ({
        problemId: p.id,
        answerNumerator: p.answerNumerator,
        answerDenominator: p.answerDenominator,
        solutionSteps: p.solutionSteps,
      })),
    } as T;
  }

  // Teacher Routes
  if (auth.role !== 'teacher') {
    throw new StaticApiError('Зөвхөн багшийн эрхээр хандах боломжтой.', 403);
  }

  if (pathname === '/api/teacher/dashboard' && method === 'GET') {
    return buildTeacherSnapshot(db) as T;
  }

  if (pathname === '/api/teacher/settings' && method === 'PATCH') {
    const classTitle = cleanStr(body.classTitle, 80);
    const teacherName = cleanStr(body.teacherName, 80);
    if (classTitle) db.settings.classTitle = classTitle;
    if (teacherName) db.settings.teacherName = teacherName;
    saveDb(db);
    return {
      classTitle: db.settings.classTitle,
      teacherName: db.settings.teacherName,
      isEnvPasscodeManaged: false,
    } as T;
  }

  if (pathname === '/api/teacher/seed-demo' && method === 'POST') {
    const pwd = cleanStr(body.defaultStudentPassword, 128);
    if (pwd.length < 4) {
      throw new StaticApiError('Жишээ сурагчдын нууц үг хамгийн багадаа 4 тэмдэгт байна.', 400);
    }
    if (db.students.length > 0) {
      throw new StaticApiError('Ангид сурагчид бүртгэлтэй байна.', 409);
    }
    const ph = await hashPassword(pwd);
    const now = new Date().toISOString();
    ensureClass(db, '8Б', 'Үндсэн бүлэг');
    ensureClass(db, '8А', 'Гүнзгийрүүлсэн');
    const defs: [string, string, string, number][] = [
      ['8B-01', 'Б. Тэмүүлэн', '8Б', 1],
      ['8B-02', 'Э. Номин', '8Б', 2],
      ['8B-03', 'Д. Бат-Оргил', '8Б', 3],
      ['8B-04', 'С. Анужин', '8Б', 4],
      ['8A-01', 'Г. Хүслэн', '8А', 1],
      ['8A-02', 'О. Мөнх-Эрдэнэ', '8А', 2],
    ];
    for (const [code, name, cls, team] of defs) {
      db.students.push({
        id: allocId(db),
        studentCode: code,
        fullName: name,
        className: cls,
        teamNumber: team,
        passwordHash: ph,
        createdAt: now,
      });
    }
    saveDb(db);
    return buildTeacherSnapshot(db) as T;
  }

  if (pathname === '/api/teacher/classes' && method === 'POST') {
    const name = cleanStr(body.name, 40);
    if (!name) throw new StaticApiError('Ангийн нэрийг оруулна уу.', 400);
    if (db.classes.some((c) => c.name.toLowerCase() === name.toLowerCase())) {
      throw new StaticApiError('Энэ нэртэй анги бүртгэлтэй байна.', 409);
    }
    const cls: ClassGroup = {
      id: allocId(db),
      name,
      description: cleanStr(body.description, 200),
      createdAt: new Date().toISOString(),
    };
    db.classes.push(cls);
    saveDb(db);
    return cls as T;
  }

  const clsMatch = pathname.match(/^\/api\/teacher\/classes\/(\d+)$/);
  if (clsMatch && method === 'PATCH') {
    const id = Number(clsMatch[1]);
    const cls = db.classes.find((c) => c.id === id);
    if (!cls) throw new StaticApiError('Анги олдсонгүй.', 404);
    const oldName = cls.name;
    const newName = cleanStr(body.name, 40);
    if (!newName) throw new StaticApiError('Ангийн нэр оруулна уу.', 400);
    if (db.classes.some((c) => c.id !== id && c.name.toLowerCase() === newName.toLowerCase())) {
      throw new StaticApiError('Энэ нэртэй өөр анги бүртгэлтэй байна.', 409);
    }
    cls.name = newName;
    cls.description = cleanStr(body.description, 200);
    if (oldName !== newName) {
      db.students.forEach((s) => {
        if (s.className === oldName) s.className = newName;
      });
      db.topics.forEach((t) => {
        if (t.className === oldName) t.className = newName;
      });
      db.worksheets.forEach((w) => {
        if (w.className === oldName) w.className = newName;
      });
    }
    saveDb(db);
    return {ok: true} as T;
  }
  if (clsMatch && method === 'DELETE') {
    const id = Number(clsMatch[1]);
    const cls = db.classes.find((c) => c.id === id);
    if (!cls) throw new StaticApiError('Анги олдсонгүй.', 404);
    if (db.students.some((s) => s.className === cls.name)) {
      throw new StaticApiError('Ангид сурагчид бүртгэлтэй байна.', 409);
    }
    db.classes = db.classes.filter((c) => c.id !== id);
    saveDb(db);
    return {ok: true} as T;
  }

  if (pathname === '/api/teacher/students' && method === 'POST') {
    const studentCode = cleanStr(body.studentCode, 40);
    const fullName = cleanStr(body.fullName, 100);
    const className = cleanStr(body.className, 40) || '8Б';
    const password = cleanStr(body.password, 128);
    const tn = Number(body.teamNumber);
    const teamNumber = Number.isInteger(tn) && tn >= 1 && tn <= 4 ? tn : null;
    if (!studentCode || !fullName) throw new StaticApiError('Мэдээлэл дутуу байна.', 400);
    if (password.length < 4) throw new StaticApiError('Нууц үг 4+ тэмдэгт байна.', 400);
    if (db.students.some((s) => s.studentCode.toLowerCase() === studentCode.toLowerCase())) {
      throw new StaticApiError('Энэ нэвтрэх код бүртгэлтэй байна.', 409);
    }
    ensureClass(db, className);
    const st: StoredStudent = {
      id: allocId(db),
      studentCode,
      fullName,
      className,
      teamNumber,
      passwordHash: await hashPassword(password),
      createdAt: new Date().toISOString(),
    };
    db.students.push(st);
    saveDb(db);
    const {passwordHash: _p, ...pub} = st;
    return pub as T;
  }

  if (pathname === '/api/teacher/students/bulk' && method === 'POST') {
    const className = cleanStr(body.className, 40);
    const defaultPassword = cleanStr(body.defaultPassword, 128);
    const items = Array.isArray(body.students) ? body.students : [];
    if (!className || items.length === 0) throw new StaticApiError('Мэдээлэл дутуу байна.', 400);
    ensureClass(db, className);
    const now = new Date().toISOString();
    for (const raw of items as {studentCode?: string; fullName?: string; password?: string}[]) {
      const code = cleanStr(raw.studentCode, 40);
      const name = cleanStr(raw.fullName, 100);
      const pwd = cleanStr(raw.password ?? defaultPassword, 128);
      if (!code || !name || pwd.length < 4) {
        throw new StaticApiError('Сурагч бүрийн код, нэр болон нууц үг бүрэн байх ёстой.', 400);
      }
      if (db.students.some((s) => s.studentCode.toLowerCase() === code.toLowerCase())) {
        throw new StaticApiError(`"${code}" код давхардаж байна.`, 409);
      }
      db.students.push({
        id: allocId(db),
        studentCode: code,
        fullName: name,
        className,
        teamNumber: null,
        passwordHash: await hashPassword(pwd),
        createdAt: now,
      });
    }
    saveDb(db);
    return {count: items.length, className} as T;
  }

  const stPwdMatch = pathname.match(/^\/api\/teacher\/students\/(\d+)\/password$/);
  if (stPwdMatch && method === 'PATCH') {
    const id = Number(stPwdMatch[1]);
    const st = db.students.find((s) => s.id === id);
    const pwd = cleanStr(body.password, 128);
    if (!st) throw new StaticApiError('Сурагч олдсонгүй.', 404);
    if (pwd.length < 4) throw new StaticApiError('Нууц үг 4+ тэмдэгт байна.', 400);
    st.passwordHash = await hashPassword(pwd);
    saveDb(db);
    return {ok: true} as T;
  }

  const stMatch = pathname.match(/^\/api\/teacher\/students\/(\d+)$/);
  if (stMatch && method === 'PATCH') {
    const id = Number(stMatch[1]);
    const st = db.students.find((s) => s.id === id);
    if (!st) throw new StaticApiError('Сурагч олдсонгүй.', 404);
    const nextCode = cleanStr(body.studentCode, 40) || st.studentCode;
    if (db.students.some((s) => s.id !== id && s.studentCode.toLowerCase() === nextCode.toLowerCase())) {
      throw new StaticApiError('Энэ нэвтрэх код өөр сурагч дээр бүртгэлтэй байна.', 409);
    }
    st.studentCode = nextCode;
    st.fullName = cleanStr(body.fullName, 100) || st.fullName;
    st.className = cleanStr(body.className, 40) || st.className;
    if (Object.prototype.hasOwnProperty.call(body, 'teamNumber')) {
      const tn = Number(body.teamNumber);
      st.teamNumber = Number.isInteger(tn) && tn >= 1 && tn <= 4 ? tn : null;
    }
    ensureClass(db, st.className);
    saveDb(db);
    return {ok: true} as T;
  }
  if (stMatch && method === 'DELETE') {
    const id = Number(stMatch[1]);
    db.students = db.students.filter((s) => s.id !== id);
    db.homeworkSubmissions = db.homeworkSubmissions.filter((s) => s.studentId !== id);
    db.examResults = db.examResults.filter((r) => r.studentId !== id);
    db.attendance = db.attendance.filter((a) => a.studentId !== id);
    db.activityScores = db.activityScores.filter((a) => a.studentId !== id);
    db.worksheetSubmissions = db.worksheetSubmissions.filter((w) => w.studentId !== id);
    saveDb(db);
    return {ok: true} as T;
  }

  const previewMatch = pathname.match(/^\/api\/teacher\/preview-student\/(\d+)$/);
  if (previewMatch && method === 'POST') {
    const id = Number(previewMatch[1]);
    const st = db.students.find((s) => s.id === id);
    if (!st) throw new StaticApiError('Сурагч олдсонгүй.', 404);
    return {
      token: createToken({role: 'student', studentId: st.id}),
      user: {
        role: 'student',
        studentId: st.id,
        studentCode: st.studentCode,
        name: st.fullName,
        className: st.className,
      },
    } as T;
  }

  if (pathname === '/api/teacher/student-teams' && method === 'PUT') {
    const assignments = Array.isArray(body.assignments) ? body.assignments : [];
    for (const item of assignments as {studentId?: number; teamNumber?: number | null}[]) {
      const st = db.students.find((s) => s.id === Number(item?.studentId));
      if (st) {
        const tn = Number(item?.teamNumber);
        st.teamNumber = Number.isInteger(tn) && tn >= 1 && tn <= 4 ? tn : null;
      }
    }
    saveDb(db);
    return {ok: true} as T;
  }

  if (pathname === '/api/teacher/team-names' && method === 'PUT') {
    const raw = (body.teamNames ?? {}) as Record<string, unknown>;
    db.teamNames = {
      1: cleanStr(raw['1'], 40) || DEFAULT_TEAM_NAMES[1],
      2: cleanStr(raw['2'], 40) || DEFAULT_TEAM_NAMES[2],
      3: cleanStr(raw['3'], 40) || DEFAULT_TEAM_NAMES[3],
      4: cleanStr(raw['4'], 40) || DEFAULT_TEAM_NAMES[4],
    };
    saveDb(db);
    return {teamNames: db.teamNames} as T;
  }

  if (pathname === '/api/teacher/activity-scores' && method === 'POST') {
    const entries = Array.isArray(body.entries) ? body.entries : [];
    if (entries.length === 0 || entries.length > 200) {
      throw new StaticApiError('Идэвхийн онооны мэдээлэл хоосон эсвэл хэт их байна.', 400);
    }
    const now = new Date().toISOString();
    const toInsert: ActivityScore[] = [];
    for (const item of entries as {
      studentId?: number;
      points?: number;
      date?: string;
      topicId?: number | null;
      note?: string;
    }[]) {
      const studentId = Number(item.studentId);
      const points = Number(item.points);
      const date = cleanStr(item.date, 20);
      if (
        !Number.isInteger(studentId) ||
        studentId <= 0 ||
        !Number.isInteger(points) ||
        points < -100 ||
        points > 1000 ||
        points === 0 ||
        !/^\d{4}-\d{2}-\d{2}$/.test(date)
      ) {
        throw new StaticApiError('Идэвхийн онооны утга эсвэл огноо буруу байна.', 400);
      }
      toInsert.push({
        id: allocId(db),
        studentId,
        topicId: item.topicId ? Number(item.topicId) : null,
        date,
        points,
        note: cleanStr(item.note ?? '', 250),
        updatedAt: now,
      });
    }
    for (const rec of toInsert) {
      db.activityScores.unshift(rec);
    }
    saveDb(db);
    return {ok: true} as T;
  }

  const actDelMatch = pathname.match(/^\/api\/teacher\/activity-scores\/(\d+)$/);
  if (actDelMatch && method === 'DELETE') {
    const id = Number(actDelMatch[1]);
    db.activityScores = db.activityScores.filter((a) => a.id !== id);
    saveDb(db);
    return {ok: true} as T;
  }

  if (pathname === '/api/teacher/topics' && method === 'POST') {
    const topic: Topic = {
      id: allocId(db),
      orderIndex: Number(body.orderIndex) || db.topics.length + 1,
      title: cleanStr(body.title, 120),
      description: cleanStr(body.description ?? '', 300),
      quarter: cleanStr(body.quarter, 40) || '1-р улирал',
      className: cleanStr(body.className ?? '', 40),
      createdAt: new Date().toISOString(),
    };
    db.topics.push(topic);
    saveDb(db);
    return topic as T;
  }

  const topicMatch = pathname.match(/^\/api\/teacher\/topics\/(\d+)$/);
  if (topicMatch && method === 'PATCH') {
    const t = db.topics.find((x) => x.id === Number(topicMatch[1]));
    if (!t) throw new StaticApiError('Сэдэв олдсонгүй.', 404);
    t.orderIndex = Number(body.orderIndex) || t.orderIndex;
    t.title = cleanStr(body.title, 120) || t.title;
    t.description = cleanStr(body.description ?? '', 300);
    t.quarter = cleanStr(body.quarter, 40) || t.quarter;
    t.className = cleanStr(body.className ?? '', 40);
    saveDb(db);
    return {ok: true} as T;
  }
  if (topicMatch && method === 'DELETE') {
    const id = Number(topicMatch[1]);
    if (!db.topics.some((x) => x.id === id)) {
      throw new StaticApiError('Сэдэв олдсонгүй.', 404);
    }
    db.topics = db.topics.filter((x) => x.id !== id);
    const removedHwIds = new Set(db.homeworks.filter((h) => h.topicId === id).map((h) => h.id));
    db.homeworks = db.homeworks.filter((h) => h.topicId !== id);
    db.homeworkSubmissions = db.homeworkSubmissions.filter((s) => !removedHwIds.has(s.homeworkId));
    const removedExamIds = new Set(db.exams.filter((e) => e.topicId === id).map((e) => e.id));
    db.exams = db.exams.filter((e) => e.topicId !== id);
    db.examResults = db.examResults.filter((r) => !removedExamIds.has(r.examId));
    db.attendance.forEach((a) => {
      if (a.topicId === id) a.topicId = null;
    });
    db.activityScores.forEach((a) => {
      if (a.topicId === id) a.topicId = null;
    });
    db.worksheets.forEach((w) => {
      if (w.topicId === id) w.topicId = null;
    });
    saveDb(db);
    return {ok: true} as T;
  }

  if (pathname === '/api/teacher/homeworks' && method === 'POST') {
    const hw: Homework = {
      id: allocId(db),
      topicId: Number(body.topicId),
      title: cleanStr(body.title, 160),
      dueDate: cleanStr(body.dueDate, 20),
      maxScore: Number(body.maxScore) || 100,
    };
    db.homeworks.push(hw);
    saveDb(db);
    return hw as T;
  }
  const hwMatch = pathname.match(/^\/api\/teacher\/homeworks\/(\d+)$/);
  if (hwMatch && method === 'DELETE') {
    const id = Number(hwMatch[1]);
    db.homeworks = db.homeworks.filter((h) => h.id !== id);
    db.homeworkSubmissions = db.homeworkSubmissions.filter((s) => s.homeworkId !== id);
    saveDb(db);
    return {ok: true} as T;
  }

  if (pathname === '/api/teacher/homework-submissions' && method === 'PUT') {
    const entries = Array.isArray(body.submissions)
      ? body.submissions
      : Array.isArray(body.entries)
        ? body.entries
        : [];
    if (entries.length === 0 || entries.length > 500) {
      throw new StaticApiError('Хадгалах мэдээлэл хоосон эсвэл хэт их байна.', 400);
    }
    const now = new Date().toISOString();
    for (const item of entries as {
      homeworkId: number;
      studentId: number;
      status: HomeworkStatus;
      score?: number | null;
      note?: string;
    }[]) {
      const homeworkId = Number(item.homeworkId);
      const studentId = Number(item.studentId);
      const hw = db.homeworks.find((h) => h.id === homeworkId);
      if (!hw) throw new StaticApiError('Даалгавар олдсонгүй.', 404);
      let score: number | null = null;
      if (item.score !== null && item.score !== undefined && item.score !== ('' as unknown)) {
        const parsed = Number(item.score);
        if (!Number.isInteger(parsed) || parsed < 0 || parsed > hw.maxScore) {
          throw new StaticApiError('Оноо 0-ээс дээд онооны хооронд байх ёстой.', 400);
        }
        score = parsed;
      }
      const idx = db.homeworkSubmissions.findIndex(
        (s) => s.homeworkId === homeworkId && s.studentId === studentId,
      );
      const rec: HomeworkSubmission = {
        id: idx >= 0 ? db.homeworkSubmissions[idx].id : allocId(db),
        homeworkId,
        studentId,
        status: item.status,
        score,
        note: cleanStr(item.note ?? '', 250),
        updatedAt: now,
      };
      if (idx >= 0) db.homeworkSubmissions[idx] = rec;
      else db.homeworkSubmissions.push(rec);
    }
    saveDb(db);
    return {ok: true} as T;
  }

  if (pathname === '/api/teacher/exams' && method === 'POST') {
    const exam: Exam = {
      id: allocId(db),
      topicId: Number(body.topicId),
      title: cleanStr(body.title, 160),
      examDate: cleanStr(body.examDate, 20),
      maxScore: Number(body.maxScore) || 100,
      weight: Number(body.weight) || 1,
    };
    db.exams.push(exam);
    saveDb(db);
    return exam as T;
  }
  const examMatch = pathname.match(/^\/api\/teacher\/exams\/(\d+)$/);
  if (examMatch && method === 'DELETE') {
    const id = Number(examMatch[1]);
    db.exams = db.exams.filter((e) => e.id !== id);
    db.examResults = db.examResults.filter((r) => r.examId !== id);
    saveDb(db);
    return {ok: true} as T;
  }

  if (pathname === '/api/teacher/exam-results' && method === 'PUT') {
    const entries = Array.isArray(body.results)
      ? body.results
      : Array.isArray(body.entries)
        ? body.entries
        : [];
    if (entries.length === 0 || entries.length > 500) {
      throw new StaticApiError('Хадгалах шалгалтын дүн олдсонгүй.', 400);
    }
    const now = new Date().toISOString();
    for (const item of entries as {
      examId: number;
      studentId: number;
      score?: number | null;
      note?: string;
    }[]) {
      const examId = Number(item.examId);
      const studentId = Number(item.studentId);
      const exam = db.exams.find((e) => e.id === examId);
      if (!exam) throw new StaticApiError('Шалгалт олдсонгүй.', 404);
      if (item.score === null || item.score === undefined || item.score === ('' as unknown)) {
        db.examResults = db.examResults.filter(
          (r) => !(r.examId === examId && r.studentId === studentId),
        );
        continue;
      }
      const parsedScore = Number(item.score);
      if (!Number.isInteger(parsedScore) || parsedScore < 0 || parsedScore > exam.maxScore) {
        throw new StaticApiError('Шалгалтын оноо 0-ээс дээд онооны хооронд байх ёстой.', 400);
      }
      const idx = db.examResults.findIndex(
        (r) => r.examId === examId && r.studentId === studentId,
      );
      const rec: ExamResult = {
        id: idx >= 0 ? db.examResults[idx].id : allocId(db),
        examId,
        studentId,
        score: parsedScore,
        note: cleanStr(item.note ?? '', 250),
        updatedAt: now,
      };
      if (idx >= 0) db.examResults[idx] = rec;
      else db.examResults.push(rec);
    }
    saveDb(db);
    return {ok: true} as T;
  }

  if (pathname === '/api/teacher/attendance' && method === 'PUT') {
    const entries = Array.isArray(body.records)
      ? body.records
      : Array.isArray(body.entries)
        ? body.entries
        : [];
    if (entries.length === 0 || entries.length > 500) {
      throw new StaticApiError('Ирцийн мэдээлэл буруу байна.', 400);
    }
    for (const item of entries as {
      studentId: number;
      date: string;
      topicId?: number | null;
      status: AttendanceStatus;
      note?: string;
    }[]) {
      const studentId = Number(item.studentId);
      const date = cleanStr(item.date, 20);
      const idx = db.attendance.findIndex(
        (a) => a.studentId === studentId && a.date === date,
      );
      const rec: AttendanceRecord = {
        id: idx >= 0 ? db.attendance[idx].id : allocId(db),
        studentId,
        date,
        topicId: item.topicId ? Number(item.topicId) : null,
        status: item.status,
        note: cleanStr(item.note ?? '', 250),
      };
      if (idx >= 0) db.attendance[idx] = rec;
      else db.attendance.push(rec);
    }
    saveDb(db);
    return {ok: true} as T;
  }

  if (pathname === '/api/teacher/worksheets' && method === 'POST') {
    const title = cleanStr(body.title, 180);
    if (!title) throw new StaticApiError('Ажлын хуудасны нэрийг оруулна уу.', 400);
    const rawProblems = Array.isArray(body.problems) ? body.problems : [];
    if (rawProblems.length === 0 || rawProblems.length > 40) {
      throw new StaticApiError('Ажлын хуудсанд 1-ээс 40 хүртэлх бодлого оруулна уу.', 400);
    }
    const parsedProblems: Omit<WorksheetProblem, 'id' | 'worksheetId'>[] = [];
    for (let i = 0; i < rawProblems.length; i++) {
      const p = rawProblems[i] as Record<string, unknown>;
      const numeratorExpr = cleanStr(p?.numeratorExpr, 120);
      const denominatorExpr = cleanStr(p?.denominatorExpr, 120);
      const answerNumerator = cleanStr(p?.answerNumerator, 120);
      const answerDenominator = cleanStr(p?.answerDenominator, 120) || '1';
      if (!numeratorExpr || !denominatorExpr || !answerNumerator) {
        throw new StaticApiError(
          `${i + 1}-р бодлогын хүртвэр, хуваарь болон зөв хариуг бөглөнө үү.`,
          400,
        );
      }
      parsedProblems.push({
        orderIndex: i + 1,
        sectionTitle: cleanStr(p?.sectionTitle, 120) || 'Үндсэн бодлогууд',
        promptText: cleanStr(p?.promptText, 240) || 'Бутархайг хураана уу:',
        numeratorExpr,
        denominatorExpr,
        answerNumerator,
        answerDenominator,
        hint: cleanStr(p?.hint, 400),
        solutionSteps: cleanStr(p?.solutionSteps, 500),
        points: Math.min(Math.max(Number(p?.points) || 1, 1), 20),
      });
    }
    const ws: Worksheet = {
      id: allocId(db),
      topicId: body.topicId ? Number(body.topicId) : null,
      title,
      gradeLevel: cleanStr(body.gradeLevel, 40) || '8-р анги',
      className: cleanStr(body.className ?? '', 40),
      description: cleanStr(body.description ?? '', 400),
      theorySummary: cleanStr(body.theorySummary ?? '', 2000),
      createdAt: new Date().toISOString(),
    };
    db.worksheets.push(ws);
    for (const p of parsedProblems) {
      db.worksheetProblems.push({
        id: allocId(db),
        worksheetId: ws.id,
        ...p,
      });
    }
    saveDb(db);
    return {id: ws.id, title: ws.title} as T;
  }

  const wsMatch = pathname.match(/^\/api\/teacher\/worksheets\/(\d+)$/);
  if (wsMatch && method === 'DELETE') {
    const id = Number(wsMatch[1]);
    db.worksheets = db.worksheets.filter((w) => w.id !== id);
    db.worksheetProblems = db.worksheetProblems.filter((p) => p.worksheetId !== id);
    db.worksheetSubmissions = db.worksheetSubmissions.filter((s) => s.worksheetId !== id);
    saveDb(db);
    return {ok: true} as T;
  }

  const wsProbMatch = pathname.match(/^\/api\/teacher\/worksheets\/(\d+)\/problems$/);
  if (wsProbMatch && method === 'POST') {
    const worksheetId = Number(wsProbMatch[1]);
    const existing = db.worksheetProblems.filter((p) => p.worksheetId === worksheetId);
    const problem: WorksheetProblem = {
      id: allocId(db),
      worksheetId,
      orderIndex: Number(body.orderIndex) || existing.length + 1,
      sectionTitle: cleanStr(body.sectionTitle ?? '', 120),
      promptText: cleanStr(body.promptText ?? '', 200),
      numeratorExpr: cleanStr(body.numeratorExpr, 120),
      denominatorExpr: cleanStr(body.denominatorExpr, 120),
      answerNumerator: cleanStr(body.answerNumerator, 120),
      answerDenominator: cleanStr(body.answerDenominator ?? '1', 120) || '1',
      hint: cleanStr(body.hint ?? '', 300),
      solutionSteps: cleanStr(body.solutionSteps ?? '', 500),
      points: Number(body.points) || 1,
    };
    db.worksheetProblems.push(problem);
    saveDb(db);
    return {id: problem.id} as T;
  }

  const probDelMatch = pathname.match(/^\/api\/teacher\/worksheet-problems\/(\d+)$/);
  if (probDelMatch && method === 'DELETE') {
    const id = Number(probDelMatch[1]);
    db.worksheetProblems = db.worksheetProblems.filter((p) => p.id !== id);
    saveDb(db);
    return {ok: true} as T;
  }

  throw new StaticApiError('Хүсэлтийн зам олдсонгүй.', 404);
}
