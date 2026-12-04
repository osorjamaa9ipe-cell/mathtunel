import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import express from 'express';
import type {NextFunction, Request, Response} from 'express';
import {createServer as createViteServer} from 'vite';
import {
  db,
  ensureClassExists,
  getEnvTeacherPasscode,
  getSetting,
  hashPassword,
  needsTeacherSetup,
  setSetting,
  verifyEnvPasscode,
  verifyPassword,
} from './src/server/db.ts';
import {checkSimplifiedFractionAnswer} from './src/lib/mathEval.ts';
import {calculateTeamStandings, DEFAULT_TEAM_NAMES} from './src/lib/progress.ts';
import type {
  ActivityScore,
  AttendanceStatus,
  AuthUser,
  Homework,
  HomeworkStatus,
  HomeworkSubmission,
  Student,
  WorksheetAnswerEntry,
} from './src/types.ts';

dotenv.config();

const IN_MEMORY_SESSION_SECRET = crypto.randomBytes(32).toString('hex');
function getSessionSecret(): string {
  return (process.env.SESSION_SECRET ?? '').trim() || IN_MEMORY_SESSION_SECRET;
}

const SESSION_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours

interface TokenPayload {
  role: 'teacher' | 'student';
  studentId?: number;
  name: string;
  exp: number;
}

function signToken(payload: TokenPayload): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyToken(token: string): TokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;

  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');

  const sigBuf = Buffer.from(sig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;

  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8'),
    ) as TokenPayload;
    if (!parsed || typeof parsed.exp !== 'number' || parsed.exp < Date.now()) {
      return null;
    }
    if (parsed.role !== 'teacher' && parsed.role !== 'student') {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

interface AuthenticatedRequest extends Request {
  authUser?: AuthUser;
}

function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({error: 'Нэвтрэх эрх шаардлагатай.'});
    return;
  }
  const token = authHeader.slice(7).trim();
  const payload = verifyToken(token);
  if (!payload) {
    res.status(401).json({error: 'Нэвтрэх хугацаа дууссан эсвэл хүчингүй байна.'});
    return;
  }

  if (payload.role === 'student') {
    if (typeof payload.studentId !== 'number') {
      res.status(401).json({error: 'Сурагчийн бүртгэл олдсонгүй.'});
      return;
    }
    const row = db
      .prepare('SELECT id, student_code, full_name, class_name FROM students WHERE id = ?')
      .get(payload.studentId) as
      | {id: number; student_code: string; full_name: string; class_name: string}
      | undefined;
    if (!row) {
      res.status(401).json({error: 'Сурагчийн бүртгэл устгагдсан байна.'});
      return;
    }
    req.authUser = {
      role: 'student',
      studentId: row.id,
      studentCode: row.student_code,
      name: row.full_name,
      className: row.class_name,
    };
    next();
    return;
  }

  req.authUser = {
    role: 'teacher',
    name: getSetting('teacher_name') || 'Математикийн багш',
  };
  next();
}

function requireTeacher(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  requireAuth(req, res, () => {
    if (req.authUser?.role !== 'teacher') {
      res.status(403).json({error: 'Зөвхөн багшийн эрхээр хандах боломжтой.'});
      return;
    }
    next();
  });
}

function requireStudent(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  requireAuth(req, res, () => {
    if (req.authUser?.role !== 'student' || !req.authUser.studentId) {
      res.status(403).json({error: 'Зөвхөн сурагчийн эрхээр хандах боломжтой.'});
      return;
    }
    next();
  });
}

function cleanStr(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

function parsePositiveInt(val: unknown): number | null {
  const num = typeof val === 'number' ? val : Number(val);
  if (!Number.isInteger(num) || num <= 0) return null;
  return num;
}

function parseNonNegInt(val: unknown): number | null {
  const num = typeof val === 'number' ? val : Number(val);
  if (!Number.isInteger(num) || num < 0) return null;
  return num;
}

function isValidDateStr(val: unknown): val is string {
  return typeof val === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(val.trim());
}

const HOMEWORK_STATUSES = new Set<HomeworkStatus>(['completed', 'partial', 'missing', 'excused']);
const ATTENDANCE_STATUSES = new Set<AttendanceStatus>(['present', 'late', 'absent', 'excused']);

function parseTeamNumber(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  const num = typeof val === 'number' ? val : Number(val);
  if (Number.isInteger(num) && num >= 1 && num <= 4) return num;
  return null;
}

function getTeamNames(): Record<number, string> {
  const raw = getSetting('team_names');
  if (!raw) return {...DEFAULT_TEAM_NAMES};
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    return {
      1: cleanStr(parsed['1'], 40) || DEFAULT_TEAM_NAMES[1],
      2: cleanStr(parsed['2'], 40) || DEFAULT_TEAM_NAMES[2],
      3: cleanStr(parsed['3'], 40) || DEFAULT_TEAM_NAMES[3],
      4: cleanStr(parsed['4'], 40) || DEFAULT_TEAM_NAMES[4],
    };
  } catch {
    return {...DEFAULT_TEAM_NAMES};
  }
}

function getTeacherDashboardSnapshot() {
  const classes = db
    .prepare(
      'SELECT id, name, description, created_at as createdAt FROM classes ORDER BY name ASC',
    )
    .all();
  const students = db
    .prepare(
      'SELECT id, student_code as studentCode, full_name as fullName, class_name as className, team_number as teamNumber, created_at as createdAt FROM students ORDER BY class_name ASC, full_name ASC',
    )
    .all();
  const topics = db
    .prepare(
      'SELECT id, order_index as orderIndex, title, description, quarter, class_name as className, created_at as createdAt FROM topics ORDER BY order_index ASC, id ASC',
    )
    .all();
  const homeworks = db
    .prepare(
      'SELECT id, topic_id as topicId, title, due_date as dueDate, max_score as maxScore FROM homeworks ORDER BY due_date ASC, id ASC',
    )
    .all();
  const homeworkSubmissions = db
    .prepare(
      'SELECT id, homework_id as homeworkId, student_id as studentId, status, score, note, updated_at as updatedAt FROM homework_submissions',
    )
    .all();
  const exams = db
    .prepare(
      'SELECT id, topic_id as topicId, title, exam_date as examDate, max_score as maxScore, weight FROM exams ORDER BY exam_date ASC, id ASC',
    )
    .all();
  const examResults = db
    .prepare(
      'SELECT id, exam_id as examId, student_id as studentId, score, note, updated_at as updatedAt FROM exam_results',
    )
    .all();
  const attendance = db
    .prepare(
      'SELECT id, student_id as studentId, date, topic_id as topicId, status, note FROM attendance ORDER BY date DESC, id ASC',
    )
    .all();

  const worksheets = db
    .prepare(
      'SELECT id, topic_id as topicId, title, grade_level as gradeLevel, class_name as className, description, theory_summary as theorySummary, created_at as createdAt FROM worksheets ORDER BY id DESC',
    )
    .all();

  const worksheetProblems = db
    .prepare(
      'SELECT id, worksheet_id as worksheetId, order_index as orderIndex, section_title as sectionTitle, prompt_text as promptText, numerator_expr as numeratorExpr, denominator_expr as denominatorExpr, answer_numerator as answerNumerator, answer_denominator as answerDenominator, hint, solution_steps as solutionSteps, points FROM worksheet_problems ORDER BY worksheet_id ASC, order_index ASC, id ASC',
    )
    .all();

  const rawWsSubs = db
    .prepare(
      'SELECT id, worksheet_id as worksheetId, student_id as studentId, score, max_score as maxScore, answers_json as answersJson, submitted_at as submittedAt FROM worksheet_submissions ORDER BY submitted_at DESC',
    )
    .all() as {
    id: number;
    worksheetId: number;
    studentId: number;
    score: number;
    maxScore: number;
    answersJson: string;
    submittedAt: string;
  }[];

  const worksheetSubmissions = rawWsSubs.map((row) => {
    let answers: WorksheetAnswerEntry[] = [];
    try {
      answers = JSON.parse(row.answersJson) as WorksheetAnswerEntry[];
    } catch {
      answers = [];
    }
    return {
      id: row.id,
      worksheetId: row.worksheetId,
      studentId: row.studentId,
      score: row.score,
      maxScore: row.maxScore,
      answers,
      submittedAt: row.submittedAt,
    };
  });

  const activityScores = db
    .prepare(
      'SELECT id, student_id as studentId, topic_id as topicId, date, points, note, updated_at as updatedAt FROM activity_scores ORDER BY date DESC, id DESC',
    )
    .all();

  return {
    settings: {
      classTitle: getSetting('class_title') || 'Математикийн ангиуд',
      teacherName: getSetting('teacher_name') || 'Математикийн багш',
      isEnvPasscodeManaged: getEnvTeacherPasscode().length > 0,
    },
    classes,
    students,
    topics,
    homeworks,
    homeworkSubmissions,
    exams,
    examResults,
    attendance,
    worksheets,
    worksheetProblems,
    worksheetSubmissions,
    activityScores,
    teamNames: getTeamNames(),
  };
}

const app = express();
app.use(express.json({limit: '1mb'}));

// Auth routes
app.get('/api/auth/status', (_req, res) => {
  res.json({
    needsTeacherSetup: needsTeacherSetup(),
    isEnvPasscodeManaged: getEnvTeacherPasscode().length > 0,
    classTitle: getSetting('class_title') || '10А анги · Математик',
    teacherName: getSetting('teacher_name') || 'Математикийн багш',
  });
});

app.post('/api/auth/setup-teacher', (req, res) => {
  if (getEnvTeacherPasscode().length > 0) {
    res.status(409).json({error: 'Багшийн нууц үг орчны тохиргоогоор түгжигдсэн байна.'});
    return;
  }
  const password = cleanStr(req.body?.password, 128);
  const teacherName = cleanStr(req.body?.teacherName, 80) || 'Математикийн багш';
  const classTitle = cleanStr(req.body?.classTitle, 80) || '10А анги · Математик';

  if (password.length < 6) {
    res.status(400).json({error: 'Нууц үг хамгийн багадаа 6 тэмдэгт байх ёстой.'});
    return;
  }

  const claimTx = db.transaction(() => {
    const existing = db
      .prepare('SELECT value FROM app_settings WHERE key = ?')
      .get('teacher_password_hash') as {value: string} | undefined;
    if (existing) {
      return false;
    }
    const hashed = hashPassword(password);
    db.prepare('INSERT INTO app_settings (key, value) VALUES (?, ?)').run(
      'teacher_password_hash',
      hashed,
    );
    setSetting('teacher_name', teacherName);
    setSetting('class_title', classTitle);
    return true;
  });

  const claimed = claimTx();
  if (!claimed) {
    res.status(409).json({error: 'Багшийн нууц үг аль хэдийн тохируулагдсан байна.'});
    return;
  }

  const token = signToken({
    role: 'teacher',
    name: teacherName,
    exp: Date.now() + SESSION_TTL_MS,
  });

  res.status(201).json({
    token,
    user: {role: 'teacher', name: teacherName},
  });
});

app.post('/api/auth/login', (req, res) => {
  const role = req.body?.role;
  const password = cleanStr(req.body?.password, 128);

  if (!password) {
    res.status(400).json({error: 'Нууц үгээ оруулна уу.'});
    return;
  }

  if (role === 'teacher') {
    const envPass = getEnvTeacherPasscode();
    let valid = false;
    if (envPass.length > 0) {
      valid = verifyEnvPasscode(password, envPass);
    } else {
      const stored = getSetting('teacher_password_hash');
      if (!stored) {
        res.status(400).json({error: 'Эхлээд багшийн анхны нууц үгийг тохируулна уу.'});
        return;
      }
      valid = verifyPassword(password, stored);
    }

    if (!valid) {
      res.status(401).json({error: 'Багшийн нууц үг буруу байна.'});
      return;
    }

    const teacherName = getSetting('teacher_name') || 'Математикийн багш';
    const token = signToken({
      role: 'teacher',
      name: teacherName,
      exp: Date.now() + SESSION_TTL_MS,
    });

    res.json({
      token,
      user: {role: 'teacher', name: teacherName},
    });
    return;
  }

  if (role === 'student') {
    const studentCode = cleanStr(req.body?.studentCode, 40);
    if (!studentCode) {
      res.status(400).json({error: 'Сурагчийн нэвтрэх кодоо оруулна уу.'});
      return;
    }
    const row = db
      .prepare(
        'SELECT id, student_code, full_name, class_name, password_hash FROM students WHERE LOWER(student_code) = LOWER(?)',
      )
      .get(studentCode) as
      | {
          id: number;
          student_code: string;
          full_name: string;
          class_name: string;
          password_hash: string;
        }
      | undefined;

    if (!row || !verifyPassword(password, row.password_hash)) {
      res.status(401).json({error: 'Нэвтрэх код эсвэл нууц үг буруу байна.'});
      return;
    }

    const token = signToken({
      role: 'student',
      studentId: row.id,
      name: row.full_name,
      exp: Date.now() + SESSION_TTL_MS,
    });

    res.json({
      token,
      user: {
        role: 'student',
        studentId: row.id,
        studentCode: row.student_code,
        name: row.full_name,
        className: row.class_name,
      },
    });
    return;
  }

  res.status(400).json({error: 'Нэвтрэх төрөл буруу байна.'});
});

app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
  res.json({user: req.authUser});
});

app.post('/api/auth/change-password', requireAuth, (req: AuthenticatedRequest, res) => {
  const currentPassword = cleanStr(req.body?.currentPassword, 128);
  const newPassword = cleanStr(req.body?.newPassword, 128);

  if (newPassword.length < 4) {
    res.status(400).json({error: 'Шинэ нууц үг хамгийн багадаа 4 тэмдэгт байх ёстой.'});
    return;
  }

  if (req.authUser?.role === 'teacher') {
    if (getEnvTeacherPasscode().length > 0) {
      res.status(409).json({
        error: 'Багшийн нууц үгийг орчны нууц тохиргооноос (TEACHER_PASSCODE) удирдаж байна.',
      });
      return;
    }
    const stored = getSetting('teacher_password_hash');
    if (!stored || !verifyPassword(currentPassword, stored)) {
      res.status(401).json({error: 'Одоогийн нууц үг буруу байна.'});
      return;
    }
    if (newPassword.length < 6) {
      res.status(400).json({error: 'Багшийн нууц үг хамгийн багадаа 6 тэмдэгт байх ёстой.'});
      return;
    }
    setSetting('teacher_password_hash', hashPassword(newPassword));
    res.json({ok: true});
    return;
  }

  const studentId = req.authUser?.studentId;
  if (!studentId) {
    res.status(403).json({error: 'Хандах эрхгүй.'});
    return;
  }
  const row = db
    .prepare('SELECT password_hash FROM students WHERE id = ?')
    .get(studentId) as {password_hash: string} | undefined;
  if (!row || !verifyPassword(currentPassword, row.password_hash)) {
    res.status(401).json({error: 'Одоогийн нууц үг буруу байна.'});
    return;
  }
  db.prepare('UPDATE students SET password_hash = ? WHERE id = ?').run(
    hashPassword(newPassword),
    studentId,
  );
  res.json({ok: true});
});

// Teacher dashboard & management routes
app.get('/api/teacher/dashboard', requireTeacher, (_req, res) => {
  res.json(getTeacherDashboardSnapshot());
});

app.patch('/api/teacher/settings', requireTeacher, (req, res) => {
  const classTitle = cleanStr(req.body?.classTitle, 80);
  const teacherName = cleanStr(req.body?.teacherName, 80);
  if (classTitle) setSetting('class_title', classTitle);
  if (teacherName) setSetting('teacher_name', teacherName);
  res.json({
    classTitle: getSetting('class_title') || '10А анги · Математик',
    teacherName: getSetting('teacher_name') || 'Математикийн багш',
    isEnvPasscodeManaged: getEnvTeacherPasscode().length > 0,
  });
});

app.post('/api/teacher/seed-demo', requireTeacher, (req, res) => {
  const defaultStudentPassword = cleanStr(req.body?.defaultStudentPassword, 128);
  if (defaultStudentPassword.length < 4) {
    res.status(400).json({
      error: 'Жишээ сурагчдын анхны нууц үгийг (4-өөс дээш тэмдэгт) оруулна уу.',
    });
    return;
  }

  const existingStudents = (
    db.prepare('SELECT COUNT(*) as count FROM students').get() as {count: number}
  ).count;
  if (existingStudents > 0) {
    res.status(409).json({
      error: 'Ангид сурагчид бүртгэлтэй байгаа тул жишээ өгөгдөл давхар үүсгэх боломжгүй.',
    });
    return;
  }

  const passwordHash = hashPassword(defaultStudentPassword);
  const now = new Date().toISOString();

  const tx = db.transaction(() => {
    const topics = db
      .prepare('SELECT id, order_index FROM topics ORDER BY order_index ASC')
      .all() as {id: number; order_index: number}[];

    if (topics.length === 0) return;

    const demoStudents = [
      ['10A-01', 'Б. Тэмүүлэн', '10А'],
      ['10A-02', 'Э. Номин', '10А'],
      ['10A-03', 'Д. Бат-Оргил', '10А'],
      ['10A-04', 'С. Анужин', '10А'],
      ['10B-01', 'Г. Хүслэн', '10Б'],
      ['10B-02', 'О. Мөнх-Эрдэнэ', '10Б'],
    ] as const;

    ensureClassExists('10А', 'Гүнзгийрүүлсэн математик');
    ensureClassExists('10Б', 'Ерөнхий математик');

    const insertStudent = db.prepare(
      'INSERT INTO students (student_code, full_name, class_name, password_hash, created_at) VALUES (?, ?, ?, ?, ?)',
    );
    const studentIds: number[] = [];
    for (const [code, name, cls] of demoStudents) {
      const info = insertStudent.run(code, name, cls, passwordHash, now);
      studentIds.push(Number(info.lastInsertRowid));
    }

    // Create homeworks if none exist
    const hwCount = (
      db.prepare('SELECT COUNT(*) as count FROM homeworks').get() as {count: number}
    ).count;
    const hwIds: number[] = [];
    if (hwCount === 0) {
      const insertHw = db.prepare(
        'INSERT INTO homeworks (topic_id, title, due_date, max_score) VALUES (?, ?, ?, ?)',
      );
      const hwDefs: [number, string, string, number][] = [
        [topics[0].id, 'Дасгал 1.1: Шугаман функцийн график', '2026-11-18', 100],
        [topics[0].id, 'Дасгал 1.2: Систем тэгшитгэл бодох', '2026-11-22', 100],
        [topics[1]?.id ?? topics[0].id, 'Дасгал 2.1: Квадрат тэгшитгэлийн язгуур', '2026-11-26', 100],
        [topics[1]?.id ?? topics[0].id, 'Дасгал 2.2: Парабол ба тэнцэтгэл биш', '2026-11-30', 100],
        [topics[2]?.id ?? topics[0].id, 'Дасгал 3.1: Тригонометр утгын хүснэгт', '2026-12-03', 100],
      ];
      for (const [tId, title, due, max] of hwDefs) {
        const info = insertHw.run(tId, title, due, max);
        hwIds.push(Number(info.lastInsertRowid));
      }
    } else {
      const existingHw = db.prepare('SELECT id FROM homeworks').all() as {id: number}[];
      for (const h of existingHw) hwIds.push(h.id);
    }

    const insertSub = db.prepare(
      'INSERT INTO homework_submissions (homework_id, student_id, status, score, note, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
    );
    const statusMatrix: [HomeworkStatus, number | null, string][][] = [
      [
        ['completed', 96, 'Цэвэрхэн, алдаагүй бодсон'],
        ['completed', 92, 'Сайн'],
        ['completed', 95, ''],
        ['completed', 88, 'Графикийн тэмдэглэгээгээ нягтал'],
        ['completed', 94, ''],
      ],
      [
        ['completed', 100, 'Бүх бодлого зөв'],
        ['completed', 98, 'Маш сайн'],
        ['completed', 95, ''],
        ['completed', 96, ''],
        ['completed', 92, ''],
      ],
      [
        ['completed', 84, ''],
        ['partial', 65, '3 бодлого дутуу'],
        ['completed', 80, ''],
        ['missing', 0, 'Дэвтэр хураалгаагүй'],
        ['partial', 70, ''],
      ],
      [
        ['completed', 90, ''],
        ['completed', 88, ''],
        ['partial', 74, 'Тооцооны жижиг алдаа'],
        ['completed', 86, ''],
        ['completed', 91, ''],
      ],
      [
        ['partial', 60, 'Эхний хэсгийг хийсэн'],
        ['missing', 0, 'Даалгавар хийгээгүй'],
        ['excused', null, 'Эмнэлгийн чөлөөтэй'],
        ['partial', 55, 'Давтлага шаардлагатай'],
        ['missing', 0, ''],
      ],
      [
        ['completed', 85, ''],
        ['completed', 82, ''],
        ['completed', 89, ''],
        ['partial', 72, ''],
        ['completed', 84, ''],
      ],
    ];

    studentIds.forEach((sId, sIdx) => {
      hwIds.forEach((hId, hIdx) => {
        const pattern = statusMatrix[sIdx % statusMatrix.length][hIdx % 5];
        insertSub.run(hId, sId, pattern[0], pattern[1], pattern[2], now);
      });
    });

    // Create exams if none exist
    const examCount = (
      db.prepare('SELECT COUNT(*) as count FROM exams').get() as {count: number}
    ).count;
    const examIds: number[] = [];
    if (examCount === 0) {
      const insertExam = db.prepare(
        'INSERT INTO exams (topic_id, title, exam_date, max_score, weight) VALUES (?, ?, ?, ?, ?)',
      );
      const examDefs: [number, string, string, number, number][] = [
        [topics[0].id, 'Сэдвийн сорил №1: Шугаман функц', '2026-11-24', 100, 1],
        [topics[1]?.id ?? topics[0].id, 'Бүлэг сэдвийн шалгалт: Квадрат тэгшитгэл', '2026-12-01', 100, 1.5],
      ];
      for (const [tId, title, date, max, weight] of examDefs) {
        const info = insertExam.run(tId, title, date, max, weight);
        examIds.push(Number(info.lastInsertRowid));
      }
    } else {
      const existingExams = db.prepare('SELECT id FROM exams').all() as {id: number}[];
      for (const e of existingExams) examIds.push(e.id);
    }

    const insertRes = db.prepare(
      'INSERT INTO exam_results (exam_id, student_id, score, note, updated_at) VALUES (?, ?, ?, ?, ?)',
    );
    const examScores = [
      [94, 91],
      [98, 96],
      [78, 72],
      [88, 85],
      [58, 62],
      [84, 87],
    ];
    studentIds.forEach((sId, sIdx) => {
      examIds.forEach((eId, eIdx) => {
        const score = examScores[sIdx % examScores.length][eIdx % 2];
        const note = score >= 90 ? 'Өндөр амжилт' : score < 65 ? 'Сэдвийн нэмэлт давтлага хэрэгтэй' : '';
        insertRes.run(eId, sId, score, note, now);
      });
    });

    // Attendance for recent dates
    const dates = [
      '2026-11-23',
      '2026-11-25',
      '2026-11-27',
      '2026-11-30',
      '2026-12-02',
      '2026-12-04',
    ];
    const insertAtt = db.prepare(
      'INSERT INTO attendance (student_id, date, topic_id, status, note) VALUES (?, ?, ?, ?, ?)',
    );
    const attPattern: AttendanceStatus[][] = [
      ['present', 'present', 'present', 'present', 'late', 'present'],
      ['present', 'present', 'present', 'present', 'present', 'present'],
      ['present', 'late', 'present', 'excused', 'present', 'present'],
      ['present', 'present', 'present', 'present', 'present', 'present'],
      ['absent', 'present', 'late', 'absent', 'present', 'late'],
      ['present', 'present', 'absent', 'present', 'present', 'present'],
    ];

    studentIds.forEach((sId, sIdx) => {
      dates.forEach((d, dIdx) => {
        const st = attPattern[sIdx % attPattern.length][dIdx];
        const tId = dIdx < 2 ? topics[0].id : dIdx < 4 ? (topics[1]?.id ?? topics[0].id) : (topics[2]?.id ?? topics[0].id);
        const note = st === 'late' ? '10 мин хоцорсон' : st === 'excused' ? 'Чөлөө авсан' : '';
        insertAtt.run(sId, d, tId, st, note);
      });
    });
  });

  tx();
  res.status(201).json(getTeacherDashboardSnapshot());
});

// Class CRUD
app.post('/api/teacher/classes', requireTeacher, (req, res) => {
  const name = cleanStr(req.body?.name, 40);
  const description = cleanStr(req.body?.description, 200);
  if (!name) {
    res.status(400).json({error: 'Ангийн нэрийг оруулна уу.'});
    return;
  }
  const existing = db
    .prepare('SELECT id FROM classes WHERE LOWER(name) = LOWER(?)')
    .get(name);
  if (existing) {
    res.status(409).json({error: 'Энэ нэртэй анги аль хэдийн бүртгэгдсэн байна.'});
    return;
  }
  const now = new Date().toISOString();
  const info = db
    .prepare('INSERT INTO classes (name, description, created_at) VALUES (?, ?, ?)')
    .run(name, description, now);
  res.status(201).json({
    id: Number(info.lastInsertRowid),
    name,
    description,
    createdAt: now,
  });
});

app.patch('/api/teacher/classes/:id', requireTeacher, (req, res) => {
  const id = parsePositiveInt(req.params.id);
  const name = cleanStr(req.body?.name, 40);
  const description = cleanStr(req.body?.description, 200);
  if (!id || !name) {
    res.status(400).json({error: 'Ангийн мэдээллийг зөв оруулна уу.'});
    return;
  }
  const current = db
    .prepare('SELECT name FROM classes WHERE id = ?')
    .get(id) as {name: string} | undefined;
  if (!current) {
    res.status(404).json({error: 'Анги олдсонгүй.'});
    return;
  }
  const conflict = db
    .prepare('SELECT id FROM classes WHERE LOWER(name) = LOWER(?) AND id != ?')
    .get(name, id);
  if (conflict) {
    res.status(409).json({error: 'Энэ нэртэй өөр анги бүртгэлтэй байна.'});
    return;
  }

  const tx = db.transaction(() => {
    db.prepare('UPDATE classes SET name = ?, description = ? WHERE id = ?').run(
      name,
      description,
      id,
    );
    if (current.name !== name) {
      db.prepare('UPDATE students SET class_name = ? WHERE class_name = ?').run(
        name,
        current.name,
      );
      db.prepare('UPDATE topics SET class_name = ? WHERE class_name = ?').run(
        name,
        current.name,
      );
      db.prepare('UPDATE worksheets SET class_name = ? WHERE class_name = ?').run(
        name,
        current.name,
      );
    }
  });
  tx();
  res.json({ok: true});
});

app.delete('/api/teacher/classes/:id', requireTeacher, (req, res) => {
  const id = parsePositiveInt(req.params.id);
  if (!id) {
    res.status(400).json({error: 'Ангийн ID буруу байна.'});
    return;
  }
  const cls = db
    .prepare('SELECT name FROM classes WHERE id = ?')
    .get(id) as {name: string} | undefined;
  if (!cls) {
    res.status(404).json({error: 'Анги олдсонгүй.'});
    return;
  }
  const stCount = (
    db
      .prepare('SELECT COUNT(*) as count FROM students WHERE class_name = ?')
      .get(cls.name) as {count: number}
  ).count;
  if (stCount > 0) {
    res.status(409).json({
      error: `${cls.name} ангид ${stCount} сурагч бүртгэлтэй байна. Эхлээд сурагчдыг шилжүүлэх эсвэл устгана уу.`,
    });
    return;
  }
  db.prepare('DELETE FROM classes WHERE id = ?').run(id);
  res.json({ok: true});
});

// Student CRUD
app.post('/api/teacher/students', requireTeacher, (req, res) => {
  const studentCode = cleanStr(req.body?.studentCode, 40);
  const fullName = cleanStr(req.body?.fullName, 100);
  const className = cleanStr(req.body?.className, 40) || '10А';
  const password = cleanStr(req.body?.password, 128);
  const teamNumber = parseTeamNumber(req.body?.teamNumber);

  if (!studentCode || !fullName) {
    res.status(400).json({error: 'Сурагчийн код болон овог нэрийг бөглөнө үү.'});
    return;
  }
  if (password.length < 4) {
    res.status(400).json({error: 'Сурагчийн нууц үг хамгийн багадаа 4 тэмдэгт байх ёстой.'});
    return;
  }

  const existing = db
    .prepare('SELECT id FROM students WHERE LOWER(student_code) = LOWER(?)')
    .get(studentCode);
  if (existing) {
    res.status(409).json({error: 'Энэ нэвтрэх кодтой сурагч бүртгэлтэй байна.'});
    return;
  }

  const now = new Date().toISOString();
  ensureClassExists(className);
  const info = db
    .prepare(
      'INSERT INTO students (student_code, full_name, class_name, team_number, password_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    )
    .run(studentCode, fullName, className, teamNumber, hashPassword(password), now);

  res.status(201).json({
    id: Number(info.lastInsertRowid),
    studentCode,
    fullName,
    className,
    teamNumber,
    createdAt: now,
  });
});

app.post('/api/teacher/students/bulk', requireTeacher, (req, res) => {
  const className = cleanStr(req.body?.className, 40);
  const defaultPassword = cleanStr(req.body?.defaultPassword, 128);
  const items = Array.isArray(req.body?.students) ? req.body.students : [];

  if (!className) {
    res.status(400).json({error: 'Ангийн нэрийг сонгох эсвэл оруулна уу.'});
    return;
  }
  if (items.length === 0 || items.length > 100) {
    res.status(400).json({error: 'Нэмэх сурагчдын жагсаалт 1-ээс 100 хүртэл байна.'});
    return;
  }

  const normalized: {studentCode: string; fullName: string; password: string}[] = [];
  const seenCodes = new Set<string>();

  for (const raw of items) {
    const studentCode = cleanStr(raw?.studentCode, 40);
    const fullName = cleanStr(raw?.fullName, 100);
    const password = cleanStr(raw?.password ?? defaultPassword, 128);

    if (!studentCode || !fullName) {
      res.status(400).json({error: 'Сурагч бүрийн нэвтрэх код болон овог нэр бүрэн байх ёстой.'});
      return;
    }
    if (password.length < 4) {
      res.status(400).json({error: 'Сурагчийн нууц үг хамгийн багадаа 4 тэмдэгт байх ёстой.'});
      return;
    }
    const lower = studentCode.toLowerCase();
    if (seenCodes.has(lower)) {
      res.status(400).json({error: `Жагсаалтад "${studentCode}" код давхардсан байна.`});
      return;
    }
    seenCodes.add(lower);
    normalized.push({studentCode, fullName, password});
  }

  const checkExisting = db.prepare(
    'SELECT id FROM students WHERE LOWER(student_code) = LOWER(?)',
  );
  for (const item of normalized) {
    if (checkExisting.get(item.studentCode)) {
      res.status(409).json({
        error: `"${item.studentCode}" нэвтрэх кодтой сурагч аль хэдийн бүртгэгдсэн байна.`,
      });
      return;
    }
  }

  const now = new Date().toISOString();
  const insert = db.prepare(
    'INSERT INTO students (student_code, full_name, class_name, password_hash, created_at) VALUES (?, ?, ?, ?, ?)',
  );

  const tx = db.transaction(() => {
    ensureClassExists(className);
    for (const item of normalized) {
      insert.run(
        item.studentCode,
        item.fullName,
        className,
        hashPassword(item.password),
        now,
      );
    }
  });
  tx();

  res.status(201).json({count: normalized.length, className});
});

app.patch('/api/teacher/students/:id', requireTeacher, (req, res) => {
  const id = parsePositiveInt(req.params.id);
  if (!id) {
    res.status(400).json({error: 'Сурагчийн ID буруу байна.'});
    return;
  }
  const studentCode = cleanStr(req.body?.studentCode, 40);
  const fullName = cleanStr(req.body?.fullName, 100);
  const className = cleanStr(req.body?.className, 40);
  const hasTeamField = Object.prototype.hasOwnProperty.call(req.body ?? {}, 'teamNumber');
  const teamNumber = parseTeamNumber(req.body?.teamNumber);

  if (!studentCode || !fullName || !className) {
    res.status(400).json({error: 'Бүх талбарыг бүрэн бөглөнө үү.'});
    return;
  }

  const conflict = db
    .prepare('SELECT id FROM students WHERE LOWER(student_code) = LOWER(?) AND id != ?')
    .get(studentCode, id);
  if (conflict) {
    res.status(409).json({error: 'Энэ нэвтрэх код өөр сурагч дээр бүртгэлтэй байна.'});
    return;
  }

  ensureClassExists(className);
  const info = hasTeamField
    ? db
        .prepare(
          'UPDATE students SET student_code = ?, full_name = ?, class_name = ?, team_number = ? WHERE id = ?',
        )
        .run(studentCode, fullName, className, teamNumber, id)
    : db
        .prepare('UPDATE students SET student_code = ?, full_name = ?, class_name = ? WHERE id = ?')
        .run(studentCode, fullName, className, id);
  if (info.changes === 0) {
    res.status(404).json({error: 'Сурагч олдсонгүй.'});
    return;
  }
  res.json({ok: true});
});

// Team Assignments & Names
app.put('/api/teacher/student-teams', requireTeacher, (req, res) => {
  const assignments = Array.isArray(req.body?.assignments) ? req.body.assignments : [];
  if (assignments.length === 0 || assignments.length > 300) {
    res.status(400).json({error: 'Багийн хуваарилалтын мэдээлэл буруу байна.'});
    return;
  }

  const updateStmt = db.prepare('UPDATE students SET team_number = ? WHERE id = ?');
  const tx = db.transaction(() => {
    for (const item of assignments) {
      const studentId = parsePositiveInt(item?.studentId);
      if (!studentId) throw new Error('VALIDATION_ERROR');
      const rawTeam = item?.teamNumber;
      const teamNumber =
        rawTeam === null || rawTeam === undefined || rawTeam === ''
          ? null
          : parseTeamNumber(rawTeam);
      if (rawTeam !== null && rawTeam !== undefined && rawTeam !== '' && teamNumber === null) {
        throw new Error('VALIDATION_ERROR');
      }
      updateStmt.run(teamNumber, studentId);
    }
  });

  try {
    tx();
    res.json({ok: true});
  } catch {
    res.status(400).json({error: 'Багийн дугаар 1-ээс 4 хооронд байх ёстой.'});
  }
});

app.put('/api/teacher/team-names', requireTeacher, (req, res) => {
  const raw = req.body?.teamNames;
  if (!raw || typeof raw !== 'object') {
    res.status(400).json({error: 'Багийн нэрсийн мэдээлэл буруу байна.'});
    return;
  }
  const next: Record<number, string> = {
    1: cleanStr((raw as Record<string, unknown>)['1'], 40) || DEFAULT_TEAM_NAMES[1],
    2: cleanStr((raw as Record<string, unknown>)['2'], 40) || DEFAULT_TEAM_NAMES[2],
    3: cleanStr((raw as Record<string, unknown>)['3'], 40) || DEFAULT_TEAM_NAMES[3],
    4: cleanStr((raw as Record<string, unknown>)['4'], 40) || DEFAULT_TEAM_NAMES[4],
  };
  setSetting('team_names', JSON.stringify(next));
  res.json({teamNames: next});
});

// Activity / Participation Scores
app.post('/api/teacher/activity-scores', requireTeacher, (req, res) => {
  const entries = Array.isArray(req.body?.entries) ? req.body.entries : [];
  if (entries.length === 0 || entries.length > 200) {
    res.status(400).json({error: 'Идэвхийн онооны мэдээлэл хоосон эсвэл хэт их байна.'});
    return;
  }

  const now = new Date().toISOString();
  const insertStmt = db.prepare(
    'INSERT INTO activity_scores (student_id, topic_id, date, points, note, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
  );

  const tx = db.transaction(() => {
    for (const item of entries) {
      const studentId = parsePositiveInt(item?.studentId);
      const pointsRaw = typeof item?.points === 'number' ? item.points : Number(item?.points);
      const date = cleanStr(item?.date, 20);
      const topicId = item?.topicId ? parsePositiveInt(item.topicId) : null;
      const note = cleanStr(item?.note ?? '', 250);

      if (
        !studentId ||
        !Number.isInteger(pointsRaw) ||
        pointsRaw < -100 ||
        pointsRaw > 1000 ||
        pointsRaw === 0 ||
        !isValidDateStr(date)
      ) {
        throw new Error('VALIDATION_ERROR');
      }

      const stExists = db.prepare('SELECT id FROM students WHERE id = ?').get(studentId);
      if (!stExists) throw new Error('NOT_FOUND');
      if (topicId !== null) {
        const tExists = db.prepare('SELECT id FROM topics WHERE id = ?').get(topicId);
        if (!tExists) throw new Error('NOT_FOUND');
      }

      insertStmt.run(studentId, topicId, date, pointsRaw, note, now);
    }
  });

  try {
    tx();
    res.status(201).json({ok: true});
  } catch {
    res.status(400).json({error: 'Идэвхийн онооны утга эсвэл огноо буруу байна.'});
  }
});

app.delete('/api/teacher/activity-scores/:id', requireTeacher, (req, res) => {
  const id = parsePositiveInt(req.params.id);
  if (!id) {
    res.status(400).json({error: 'Идэвхийн онооны ID буруу байна.'});
    return;
  }
  const info = db.prepare('DELETE FROM activity_scores WHERE id = ?').run(id);
  if (info.changes === 0) {
    res.status(404).json({error: 'Бичлэг олдсонгүй.'});
    return;
  }
  res.json({ok: true});
});

app.patch('/api/teacher/students/:id/password', requireTeacher, (req, res) => {
  const id = parsePositiveInt(req.params.id);
  const password = cleanStr(req.body?.password, 128);
  if (!id) {
    res.status(400).json({error: 'Сурагчийн ID буруу байна.'});
    return;
  }
  if (password.length < 4) {
    res.status(400).json({error: 'Нууц үг хамгийн багадаа 4 тэмдэгт байх ёстой.'});
    return;
  }
  const info = db
    .prepare('UPDATE students SET password_hash = ? WHERE id = ?')
    .run(hashPassword(password), id);
  if (info.changes === 0) {
    res.status(404).json({error: 'Сурагч олдсонгүй.'});
    return;
  }
  res.json({ok: true});
});

app.delete('/api/teacher/students/:id', requireTeacher, (req, res) => {
  const id = parsePositiveInt(req.params.id);
  if (!id) {
    res.status(400).json({error: 'Сурагчийн ID буруу байна.'});
    return;
  }
  const info = db.prepare('DELETE FROM students WHERE id = ?').run(id);
  if (info.changes === 0) {
    res.status(404).json({error: 'Сурагч олдсонгүй.'});
    return;
  }
  res.json({ok: true});
});

app.post('/api/teacher/preview-student/:id', requireTeacher, (req, res) => {
  const id = parsePositiveInt(req.params.id);
  if (!id) {
    res.status(400).json({error: 'Сурагчийн ID буруу байна.'});
    return;
  }
  const row = db
    .prepare('SELECT id, student_code, full_name, class_name FROM students WHERE id = ?')
    .get(id) as
    | {id: number; student_code: string; full_name: string; class_name: string}
    | undefined;
  if (!row) {
    res.status(404).json({error: 'Сурагч олдсонгүй.'});
    return;
  }
  const token = signToken({
    role: 'student',
    studentId: row.id,
    name: row.full_name,
    exp: Date.now() + SESSION_TTL_MS,
  });
  res.json({
    token,
    user: {
      role: 'student',
      studentId: row.id,
      studentCode: row.student_code,
      name: row.full_name,
      className: row.class_name,
    },
  });
});

// Topic CRUD
app.post('/api/teacher/topics', requireTeacher, (req, res) => {
  const title = cleanStr(req.body?.title, 140);
  const description = cleanStr(req.body?.description, 400);
  const quarter = cleanStr(req.body?.quarter, 40) || '1-р улирал';
  const className = cleanStr(req.body?.className, 40);
  const orderIndex = parsePositiveInt(req.body?.orderIndex) ?? 99;

  if (!title) {
    res.status(400).json({error: 'Сэдвийн нэрийг оруулна уу.'});
    return;
  }
  const now = new Date().toISOString();
  const info = db
    .prepare(
      'INSERT INTO topics (order_index, title, description, quarter, class_name, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    )
    .run(orderIndex, title, description, quarter, className, now);

  res.status(201).json({
    id: Number(info.lastInsertRowid),
    orderIndex,
    title,
    description,
    quarter,
    className,
    createdAt: now,
  });
});

app.patch('/api/teacher/topics/:id', requireTeacher, (req, res) => {
  const id = parsePositiveInt(req.params.id);
  const title = cleanStr(req.body?.title, 140);
  const description = cleanStr(req.body?.description, 400);
  const quarter = cleanStr(req.body?.quarter, 40) || '1-р улирал';
  const className = cleanStr(req.body?.className, 40);
  const orderIndex = parsePositiveInt(req.body?.orderIndex) ?? 1;
  if (!id || !title) {
    res.status(400).json({error: 'Сэдвийн мэдээлэл дутуу байна.'});
    return;
  }
  const info = db
    .prepare(
      'UPDATE topics SET order_index = ?, title = ?, description = ?, quarter = ?, class_name = ? WHERE id = ?',
    )
    .run(orderIndex, title, description, quarter, className, id);
  if (info.changes === 0) {
    res.status(404).json({error: 'Сэдэв олдсонгүй.'});
    return;
  }
  res.json({ok: true});
});

app.delete('/api/teacher/topics/:id', requireTeacher, (req, res) => {
  const id = parsePositiveInt(req.params.id);
  if (!id) {
    res.status(400).json({error: 'Сэдвийн ID буруу байна.'});
    return;
  }
  const info = db.prepare('DELETE FROM topics WHERE id = ?').run(id);
  if (info.changes === 0) {
    res.status(404).json({error: 'Сэдэв олдсонгүй.'});
    return;
  }
  res.json({ok: true});
});

// Homework CRUD & Submissions
app.post('/api/teacher/homeworks', requireTeacher, (req, res) => {
  const topicId = parsePositiveInt(req.body?.topicId);
  const title = cleanStr(req.body?.title, 160);
  const dueDate = cleanStr(req.body?.dueDate, 20);
  const maxScore = parsePositiveInt(req.body?.maxScore) ?? 100;

  if (!topicId || !title || !isValidDateStr(dueDate)) {
    res.status(400).json({error: 'Сэдэв, даалгаврын нэр болон хугацааг зөв оруулна уу.'});
    return;
  }
  if (maxScore > 1000) {
    res.status(400).json({error: 'Дээд оноо 1000-аас хэтрэхгүй.'});
    return;
  }

  const topicExists = db.prepare('SELECT id FROM topics WHERE id = ?').get(topicId);
  if (!topicExists) {
    res.status(404).json({error: 'Сонгосон сэдэв олдсонгүй.'});
    return;
  }

  const info = db
    .prepare('INSERT INTO homeworks (topic_id, title, due_date, max_score) VALUES (?, ?, ?, ?)')
    .run(topicId, title, dueDate, maxScore);

  res.status(201).json({
    id: Number(info.lastInsertRowid),
    topicId,
    title,
    dueDate,
    maxScore,
  });
});

app.delete('/api/teacher/homeworks/:id', requireTeacher, (req, res) => {
  const id = parsePositiveInt(req.params.id);
  if (!id) {
    res.status(400).json({error: 'Даалгаврын ID буруу байна.'});
    return;
  }
  const info = db.prepare('DELETE FROM homeworks WHERE id = ?').run(id);
  if (info.changes === 0) {
    res.status(404).json({error: 'Даалгавар олдсонгүй.'});
    return;
  }
  res.json({ok: true});
});

app.put('/api/teacher/homework-submissions', requireTeacher, (req, res) => {
  const items = Array.isArray(req.body?.submissions) ? req.body.submissions : [];
  if (items.length === 0 || items.length > 500) {
    res.status(400).json({error: 'Хадгалах мэдээлэл хоосон эсвэл хэт их байна.'});
    return;
  }

  const now = new Date().toISOString();
  const upsert = db.prepare(`
    INSERT INTO homework_submissions (homework_id, student_id, status, score, note, updated_at)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(homework_id, student_id) DO UPDATE SET
      status = excluded.status,
      score = excluded.score,
      note = excluded.note,
      updated_at = excluded.updated_at
  `);

  const tx = db.transaction(() => {
    for (const item of items) {
      const homeworkId = parsePositiveInt(item?.homeworkId);
      const studentId = parsePositiveInt(item?.studentId);
      const status = item?.status as HomeworkStatus;
      const note = cleanStr(item?.note ?? '', 250);
      if (!homeworkId || !studentId || !HOMEWORK_STATUSES.has(status)) {
        throw new Error('VALIDATION_ERROR');
      }

      const hwRow = db
        .prepare('SELECT max_score FROM homeworks WHERE id = ?')
        .get(homeworkId) as {max_score: number} | undefined;
      const stRow = db.prepare('SELECT id FROM students WHERE id = ?').get(studentId);
      if (!hwRow || !stRow) {
        throw new Error('NOT_FOUND');
      }

      let score: number | null = null;
      if (item?.score !== null && item?.score !== undefined && item?.score !== '') {
        const parsed = parseNonNegInt(item.score);
        if (parsed === null || parsed > hwRow.max_score) {
          throw new Error('SCORE_RANGE_ERROR');
        }
        score = parsed;
      }
      upsert.run(homeworkId, studentId, status, score, note, now);
    }
  });

  try {
    tx();
    res.json({ok: true});
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (msg === 'SCORE_RANGE_ERROR') {
      res.status(400).json({error: 'Оноо 0-ээс дээд онооны хооронд байх ёстой.'});
      return;
    }
    res.status(400).json({error: 'Гэрийн даалгаврын мэдээлэл буруу байна.'});
  }
});

// Exams CRUD & Results
app.post('/api/teacher/exams', requireTeacher, (req, res) => {
  const topicId = parsePositiveInt(req.body?.topicId);
  const title = cleanStr(req.body?.title, 160);
  const examDate = cleanStr(req.body?.examDate, 20);
  const maxScore = parsePositiveInt(req.body?.maxScore) ?? 100;
  const rawWeight = Number(req.body?.weight ?? 1);
  const weight = Number.isFinite(rawWeight) && rawWeight > 0 && rawWeight <= 10 ? rawWeight : 1;

  if (!topicId || !title || !isValidDateStr(examDate)) {
    res.status(400).json({error: 'Сэдэв, шалгалтын нэр болон огноог зөв оруулна уу.'});
    return;
  }
  if (maxScore > 1000) {
    res.status(400).json({error: 'Дээд оноо 1000-аас хэтрэхгүй.'});
    return;
  }

  const topicExists = db.prepare('SELECT id FROM topics WHERE id = ?').get(topicId);
  if (!topicExists) {
    res.status(404).json({error: 'Сонгосон сэдэв олдсонгүй.'});
    return;
  }

  const info = db
    .prepare(
      'INSERT INTO exams (topic_id, title, exam_date, max_score, weight) VALUES (?, ?, ?, ?, ?)',
    )
    .run(topicId, title, examDate, maxScore, weight);

  res.status(201).json({
    id: Number(info.lastInsertRowid),
    topicId,
    title,
    examDate,
    maxScore,
    weight,
  });
});

app.delete('/api/teacher/exams/:id', requireTeacher, (req, res) => {
  const id = parsePositiveInt(req.params.id);
  if (!id) {
    res.status(400).json({error: 'Шалгалтын ID буруу байна.'});
    return;
  }
  const info = db.prepare('DELETE FROM exams WHERE id = ?').run(id);
  if (info.changes === 0) {
    res.status(404).json({error: 'Шалгалт олдсонгүй.'});
    return;
  }
  res.json({ok: true});
});

app.put('/api/teacher/exam-results', requireTeacher, (req, res) => {
  const items = Array.isArray(req.body?.results) ? req.body.results : [];
  if (items.length === 0 || items.length > 500) {
    res.status(400).json({error: 'Хадгалах шалгалтын дүн олдсонгүй.'});
    return;
  }

  const now = new Date().toISOString();
  const upsert = db.prepare(`
    INSERT INTO exam_results (exam_id, student_id, score, note, updated_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(exam_id, student_id) DO UPDATE SET
      score = excluded.score,
      note = excluded.note,
      updated_at = excluded.updated_at
  `);
  const remove = db.prepare('DELETE FROM exam_results WHERE exam_id = ? AND student_id = ?');

  const tx = db.transaction(() => {
    for (const item of items) {
      const examId = parsePositiveInt(item?.examId);
      const studentId = parsePositiveInt(item?.studentId);
      const note = cleanStr(item?.note ?? '', 250);
      if (!examId || !studentId) {
        throw new Error('VALIDATION_ERROR');
      }

      const examRow = db
        .prepare('SELECT max_score FROM exams WHERE id = ?')
        .get(examId) as {max_score: number} | undefined;
      const stRow = db.prepare('SELECT id FROM students WHERE id = ?').get(studentId);
      if (!examRow || !stRow) {
        throw new Error('NOT_FOUND');
      }

      if (item?.score === null || item?.score === undefined || item?.score === '') {
        remove.run(examId, studentId);
        continue;
      }

      const parsedScore = parseNonNegInt(item.score);
      if (parsedScore === null || parsedScore > examRow.max_score) {
        throw new Error('SCORE_RANGE_ERROR');
      }
      upsert.run(examId, studentId, parsedScore, note, now);
    }
  });

  try {
    tx();
    res.json({ok: true});
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (msg === 'SCORE_RANGE_ERROR') {
      res.status(400).json({error: 'Шалгалтын оноо 0-ээс дээд онооны хооронд байх ёстой.'});
      return;
    }
    res.status(400).json({error: 'Шалгалтын дүнгийн мэдээлэл буруу байна.'});
  }
});

// Attendance
app.put('/api/teacher/attendance', requireTeacher, (req, res) => {
  const items = Array.isArray(req.body?.records) ? req.body.records : [];
  if (items.length === 0 || items.length > 500) {
    res.status(400).json({error: 'Ирцийн мэдээлэл буруу байна.'});
    return;
  }

  const upsert = db.prepare(`
    INSERT INTO attendance (student_id, date, topic_id, status, note)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(student_id, date) DO UPDATE SET
      topic_id = excluded.topic_id,
      status = excluded.status,
      note = excluded.note
  `);

  const tx = db.transaction(() => {
    for (const item of items) {
      const studentId = parsePositiveInt(item?.studentId);
      const date = cleanStr(item?.date, 20);
      const status = item?.status as AttendanceStatus;
      const note = cleanStr(item?.note ?? '', 250);
      const topicId = item?.topicId ? parsePositiveInt(item.topicId) : null;

      if (!studentId || !isValidDateStr(date) || !ATTENDANCE_STATUSES.has(status)) {
        throw new Error('VALIDATION_ERROR');
      }
      const stRow = db.prepare('SELECT id FROM students WHERE id = ?').get(studentId);
      if (!stRow) throw new Error('NOT_FOUND');

      if (topicId !== null) {
        const tRow = db.prepare('SELECT id FROM topics WHERE id = ?').get(topicId);
        if (!tRow) throw new Error('NOT_FOUND');
      }

      upsert.run(studentId, date, topicId, status, note);
    }
  });

  try {
    tx();
    res.json({ok: true});
  } catch {
    res.status(400).json({error: 'Ирцийн өгөгдөл хадгалахад алдаа гарлаа.'});
  }
});

// Student scoped progress endpoint
app.get('/api/student/progress', requireStudent, (req: AuthenticatedRequest, res) => {
  const studentId = req.authUser!.studentId!;
  const student = db
    .prepare(
      'SELECT id, student_code as studentCode, full_name as fullName, class_name as className, team_number as teamNumber, created_at as createdAt FROM students WHERE id = ?',
    )
    .get(studentId) as Student | undefined;
  if (!student) {
    res.status(404).json({error: 'Сурагчийн мэдээлэл олдсонгүй.'});
    return;
  }

  const topics = db
    .prepare(
      "SELECT id, order_index as orderIndex, title, description, quarter, class_name as className, created_at as createdAt FROM topics WHERE class_name = '' OR class_name = ? ORDER BY order_index ASC, id ASC",
    )
    .all(student.className) as {id: number}[];
  const allowedTopicIds = new Set(topics.map((t) => t.id));

  const homeworks = (
    db
      .prepare(
        'SELECT id, topic_id as topicId, title, due_date as dueDate, max_score as maxScore FROM homeworks ORDER BY due_date ASC, id ASC',
      )
      .all() as {id: number; topicId: number; title: string; dueDate: string; maxScore: number}[]
  ).filter((hw) => allowedTopicIds.has(hw.topicId));

  const mySubs = db
    .prepare(
      'SELECT id, homework_id as homeworkId, student_id as studentId, status, score, note, updated_at as updatedAt FROM homework_submissions WHERE student_id = ?',
    )
    .all(studentId) as {
    id: number;
    homeworkId: number;
    studentId: number;
    status: HomeworkStatus;
    score: number | null;
    note: string;
    updatedAt: string;
  }[];

  const subByHw = new Map(mySubs.map((s) => [s.homeworkId, s]));

  const exams = (
    db
      .prepare(
        'SELECT id, topic_id as topicId, title, exam_date as examDate, max_score as maxScore, weight FROM exams ORDER BY exam_date ASC, id ASC',
      )
      .all() as {
      id: number;
      topicId: number;
      title: string;
      examDate: string;
      maxScore: number;
      weight: number;
    }[]
  ).filter((ex) => allowedTopicIds.has(ex.topicId));

  const myResults = db
    .prepare(
      'SELECT id, exam_id as examId, student_id as studentId, score, note, updated_at as updatedAt FROM exam_results WHERE student_id = ?',
    )
    .all(studentId) as {
    id: number;
    examId: number;
    studentId: number;
    score: number;
    note: string;
    updatedAt: string;
  }[];
  const resByExam = new Map(myResults.map((r) => [r.examId, r]));

  const examAvgRows = db
    .prepare(
      'SELECT exam_id as examId, AVG(score) as avgScore FROM exam_results GROUP BY exam_id',
    )
    .all() as {examId: number; avgScore: number}[];
  const avgByExam = new Map(examAvgRows.map((r) => [r.examId, r.avgScore]));

  const attendance = db
    .prepare(
      'SELECT id, student_id as studentId, date, topic_id as topicId, status, note FROM attendance WHERE student_id = ? ORDER BY date DESC, id ASC',
    )
    .all(studentId);

  const rawWorksheets = db
    .prepare(
      "SELECT id, topic_id as topicId, title, grade_level as gradeLevel, class_name as className, description, theory_summary as theorySummary, created_at as createdAt FROM worksheets WHERE class_name = '' OR class_name = ? ORDER BY id DESC",
    )
    .all(student.className) as {
    id: number;
    topicId: number | null;
    title: string;
    gradeLevel: string;
    className: string;
    description: string;
    theorySummary: string;
    createdAt: string;
  }[];

  const allProblems = db
    .prepare(
      'SELECT id, worksheet_id as worksheetId, order_index as orderIndex, section_title as sectionTitle, prompt_text as promptText, numerator_expr as numeratorExpr, denominator_expr as denominatorExpr, answer_numerator as answerNumerator, answer_denominator as answerDenominator, hint, solution_steps as solutionSteps, points FROM worksheet_problems ORDER BY order_index ASC, id ASC',
    )
    .all() as {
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
  }[];

  const myWsSubs = db
    .prepare(
      'SELECT id, worksheet_id as worksheetId, student_id as studentId, score, max_score as maxScore, answers_json as answersJson, submitted_at as submittedAt FROM worksheet_submissions WHERE student_id = ?',
    )
    .all(studentId) as {
    id: number;
    worksheetId: number;
    studentId: number;
    score: number;
    maxScore: number;
    answersJson: string;
    submittedAt: string;
  }[];

  const wsSubMap = new Map(
    myWsSubs.map((s) => {
      let parsed: WorksheetAnswerEntry[] = [];
      try {
        parsed = JSON.parse(s.answersJson) as WorksheetAnswerEntry[];
      } catch {
        parsed = [];
      }
      return [
        s.worksheetId,
        {
          id: s.id,
          worksheetId: s.worksheetId,
          studentId: s.studentId,
          score: s.score,
          maxScore: s.maxScore,
          answers: parsed,
          submittedAt: s.submittedAt,
        },
      ];
    }),
  );

  const worksheets = rawWorksheets.map((ws) => {
    const sub = wsSubMap.get(ws.id) ?? null;
    const problems = allProblems
      .filter((p) => p.worksheetId === ws.id)
      .map((p) => ({
        id: p.id,
        worksheetId: p.worksheetId,
        orderIndex: p.orderIndex,
        sectionTitle: p.sectionTitle,
        promptText: p.promptText,
        numeratorExpr: p.numeratorExpr,
        denominatorExpr: p.denominatorExpr,
        hint: p.hint,
        points: p.points,
        ...(sub
          ? {
              answerNumerator: p.answerNumerator,
              answerDenominator: p.answerDenominator,
              solutionSteps: p.solutionSteps,
            }
          : {}),
      }));
    return {
      ...ws,
      problems,
      submission: sub,
    };
  });

  const myActivityScores = db
    .prepare(
      'SELECT id, student_id as studentId, topic_id as topicId, date, points, note, updated_at as updatedAt FROM activity_scores WHERE student_id = ? ORDER BY date DESC, id DESC',
    )
    .all(studentId) as ActivityScore[];

  const classStudents = db
    .prepare(
      'SELECT id, student_code as studentCode, full_name as fullName, class_name as className, team_number as teamNumber, created_at as createdAt FROM students WHERE class_name = ?',
    )
    .all(student.className) as Student[];

  const classStudentIds = classStudents.map((s) => s.id);
  const classActivityScores =
    classStudentIds.length > 0
      ? (db
          .prepare(
            `SELECT id, student_id as studentId, topic_id as topicId, date, points, note, updated_at as updatedAt FROM activity_scores WHERE student_id IN (${classStudentIds.map(() => '?').join(',')})`,
          )
          .all(...classStudentIds) as ActivityScore[])
      : [];

  const classHomeworkSubs =
    classStudentIds.length > 0
      ? (db
          .prepare(
            `SELECT id, homework_id as homeworkId, student_id as studentId, status, score, note, updated_at as updatedAt FROM homework_submissions WHERE student_id IN (${classStudentIds.map(() => '?').join(',')})`,
          )
          .all(...classStudentIds) as HomeworkSubmission[])
      : [];

  const teamNames = getTeamNames();
  const classTeamStandings = calculateTeamStandings(
    classStudents,
    homeworks as Homework[],
    classHomeworkSubs,
    classActivityScores,
    teamNames,
  );

  res.json({
    settings: {
      classTitle: getSetting('class_title') || '10А анги · Математик',
      teacherName: getSetting('teacher_name') || 'Математикийн багш',
    },
    student,
    topics,
    homeworks: homeworks.map((hw) => ({
      ...hw,
      submission: subByHw.get(hw.id) ?? null,
    })),
    exams: exams.map((ex) => {
      const avg = avgByExam.get(ex.id);
      return {
        ...ex,
        result: resByExam.get(ex.id) ?? null,
        classAveragePercent:
          typeof avg === 'number' && ex.maxScore > 0
            ? Math.round((avg / ex.maxScore) * 100)
            : null,
      };
    }),
    attendance,
    worksheets,
    activityScores: myActivityScores,
    teamNames,
    classTeamStandings,
  });
});

// Teacher Worksheet CRUD
app.post('/api/teacher/worksheets', requireTeacher, (req, res) => {
  const title = cleanStr(req.body?.title, 180);
  const gradeLevel = cleanStr(req.body?.gradeLevel, 40) || '8-р анги';
  const className = cleanStr(req.body?.className, 40);
  const description = cleanStr(req.body?.description, 400);
  const theorySummary = cleanStr(req.body?.theorySummary, 2000);
  const topicId = req.body?.topicId ? parsePositiveInt(req.body.topicId) : null;
  const rawProblems = Array.isArray(req.body?.problems) ? req.body.problems : [];

  if (!title) {
    res.status(400).json({error: 'Ажлын хуудасны нэрийг оруулна уу.'});
    return;
  }
  if (rawProblems.length === 0 || rawProblems.length > 40) {
    res.status(400).json({error: 'Ажлын хуудсанд 1-ээс 40 хүртэлх бодлого оруулна уу.'});
    return;
  }

  if (topicId !== null) {
    const topicExists = db.prepare('SELECT id FROM topics WHERE id = ?').get(topicId);
    if (!topicExists) {
      res.status(404).json({error: 'Сонгосон сэдэв олдсонгүй.'});
      return;
    }
  }

  const parsedProblems: {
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
  }[] = [];

  for (let i = 0; i < rawProblems.length; i++) {
    const p = rawProblems[i];
    const numeratorExpr = cleanStr(p?.numeratorExpr, 120);
    const denominatorExpr = cleanStr(p?.denominatorExpr, 120);
    const answerNumerator = cleanStr(p?.answerNumerator, 120);
    const answerDenominator = cleanStr(p?.answerDenominator, 120) || '1';
    const sectionTitle = cleanStr(p?.sectionTitle, 120) || 'Үндсэн бодлогууд';
    const promptText = cleanStr(p?.promptText, 240) || 'Бутархайг хураана уу:';
    const hint = cleanStr(p?.hint, 400);
    const solutionSteps = cleanStr(p?.solutionSteps, 500);
    const points = parsePositiveInt(p?.points) ?? 1;

    if (!numeratorExpr || !denominatorExpr || !answerNumerator) {
      res.status(400).json({
        error: `${i + 1}-р бодлогын хүртвэр, хуваарь болон зөв хариуг бөглөнө үү.`,
      });
      return;
    }

    parsedProblems.push({
      orderIndex: i + 1,
      sectionTitle,
      promptText,
      numeratorExpr,
      denominatorExpr,
      answerNumerator,
      answerDenominator,
      hint,
      solutionSteps,
      points: Math.min(points, 20),
    });
  }

  const now = new Date().toISOString();
  const tx = db.transaction(() => {
    const wsInfo = db
      .prepare(
        'INSERT INTO worksheets (topic_id, title, grade_level, class_name, description, theory_summary, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      )
      .run(topicId, title, gradeLevel, className, description, theorySummary, now);
    const worksheetId = Number(wsInfo.lastInsertRowid);

    const insertProb = db.prepare(`
      INSERT INTO worksheet_problems (
        worksheet_id, order_index, section_title, prompt_text,
        numerator_expr, denominator_expr, answer_numerator, answer_denominator,
        hint, solution_steps, points
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (const p of parsedProblems) {
      insertProb.run(
        worksheetId,
        p.orderIndex,
        p.sectionTitle,
        p.promptText,
        p.numeratorExpr,
        p.denominatorExpr,
        p.answerNumerator,
        p.answerDenominator,
        p.hint,
        p.solutionSteps,
        p.points,
      );
    }

    return worksheetId;
  });

  const id = tx();
  res.status(201).json({id, title});
});

app.delete('/api/teacher/worksheets/:id', requireTeacher, (req, res) => {
  const id = parsePositiveInt(req.params.id);
  if (!id) {
    res.status(400).json({error: 'Ажлын хуудасны ID буруу байна.'});
    return;
  }
  const info = db.prepare('DELETE FROM worksheets WHERE id = ?').run(id);
  if (info.changes === 0) {
    res.status(404).json({error: 'Ажлын хуудас олдсонгүй.'});
    return;
  }
  res.json({ok: true});
});

app.post('/api/teacher/worksheets/:id/problems', requireTeacher, (req, res) => {
  const worksheetId = parsePositiveInt(req.params.id);
  if (!worksheetId) {
    res.status(400).json({error: 'Ажлын хуудасны ID буруу байна.'});
    return;
  }
  const wsExists = db.prepare('SELECT id FROM worksheets WHERE id = ?').get(worksheetId);
  if (!wsExists) {
    res.status(404).json({error: 'Ажлын хуудас олдсонгүй.'});
    return;
  }

  const numeratorExpr = cleanStr(req.body?.numeratorExpr, 120);
  const denominatorExpr = cleanStr(req.body?.denominatorExpr, 120);
  const answerNumerator = cleanStr(req.body?.answerNumerator, 120);
  const answerDenominator = cleanStr(req.body?.answerDenominator, 120) || '1';
  const sectionTitle = cleanStr(req.body?.sectionTitle, 120) || 'Нэмэлт бодлого';
  const promptText = cleanStr(req.body?.promptText, 240) || 'Бутархайг хураана уу:';
  const hint = cleanStr(req.body?.hint, 400);
  const solutionSteps = cleanStr(req.body?.solutionSteps, 500);
  const points = Math.min(parsePositiveInt(req.body?.points) ?? 1, 20);

  if (!numeratorExpr || !denominatorExpr || !answerNumerator) {
    res.status(400).json({error: 'Бодлогын хүртвэр, хуваарь болон зөв хариуг бөглөнө үү.'});
    return;
  }

  const maxOrder = (
    db
      .prepare('SELECT COALESCE(MAX(order_index), 0) as maxOrder FROM worksheet_problems WHERE worksheet_id = ?')
      .get(worksheetId) as {maxOrder: number}
  ).maxOrder;

  const info = db
    .prepare(`
      INSERT INTO worksheet_problems (
        worksheet_id, order_index, section_title, prompt_text,
        numerator_expr, denominator_expr, answer_numerator, answer_denominator,
        hint, solution_steps, points
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
      worksheetId,
      maxOrder + 1,
      sectionTitle,
      promptText,
      numeratorExpr,
      denominatorExpr,
      answerNumerator,
      answerDenominator,
      hint,
      solutionSteps,
      points,
    );

  res.status(201).json({id: Number(info.lastInsertRowid)});
});

app.delete('/api/teacher/worksheet-problems/:id', requireTeacher, (req, res) => {
  const id = parsePositiveInt(req.params.id);
  if (!id) {
    res.status(400).json({error: 'Бодлогын ID буруу байна.'});
    return;
  }
  const info = db.prepare('DELETE FROM worksheet_problems WHERE id = ?').run(id);
  if (info.changes === 0) {
    res.status(404).json({error: 'Бодлого олдсонгүй.'});
    return;
  }
  res.json({ok: true});
});

// Student Worksheet Submission
app.post('/api/student/worksheets/:id/submit', requireStudent, (req: AuthenticatedRequest, res) => {
  const studentId = req.authUser!.studentId!;
  const studentClass = req.authUser!.className ?? '';
  const worksheetId = parsePositiveInt(req.params.id);
  if (!worksheetId) {
    res.status(400).json({error: 'Ажлын хуудасны ID буруу байна.'});
    return;
  }

  const ws = db
    .prepare('SELECT id, class_name as className FROM worksheets WHERE id = ?')
    .get(worksheetId) as {id: number; className: string} | undefined;
  if (!ws || (ws.className !== '' && ws.className !== studentClass)) {
    res.status(404).json({error: 'Танд оноогдсон ажлын хуудас олдсонгүй.'});
    return;
  }

  const problems = db
    .prepare(
      'SELECT id, answer_numerator as answerNumerator, answer_denominator as answerDenominator, points, solution_steps as solutionSteps FROM worksheet_problems WHERE worksheet_id = ? ORDER BY order_index ASC, id ASC',
    )
    .all(worksheetId) as {
    id: number;
    answerNumerator: string;
    answerDenominator: string;
    points: number;
    solutionSteps: string;
  }[];

  if (problems.length === 0) {
    res.status(400).json({error: 'Энэ ажлын хуудас бодлогогүй байна.'});
    return;
  }

  const rawAnswers = Array.isArray(req.body?.answers) ? req.body.answers : [];
  const submittedByProblem = new Map<number, {numerator: string; denominator: string}>();
  for (const item of rawAnswers) {
    const pid = parsePositiveInt(item?.problemId);
    if (!pid) continue;
    submittedByProblem.set(pid, {
      numerator: cleanStr(item?.studentNumerator ?? '', 120),
      denominator: cleanStr(item?.studentDenominator ?? '', 120) || '1',
    });
  }

  let totalScore = 0;
  let maxScore = 0;
  const gradedAnswers: WorksheetAnswerEntry[] = [];

  for (const prob of problems) {
    maxScore += prob.points;
    const ans = submittedByProblem.get(prob.id) ?? {numerator: '', denominator: '1'};
    const check = checkSimplifiedFractionAnswer(
      ans.numerator,
      ans.denominator,
      prob.answerNumerator,
      prob.answerDenominator,
    );
    const earnedPoints = check.isCorrect ? prob.points : 0;
    totalScore += earnedPoints;
    gradedAnswers.push({
      problemId: prob.id,
      studentNumerator: ans.numerator,
      studentDenominator: ans.numerator ? ans.denominator : '',
      isCorrect: check.isCorrect,
      earnedPoints,
      feedback: check.feedback,
    });
  }

  const now = new Date().toISOString();
  const answersJson = JSON.stringify(gradedAnswers);

  db.prepare(`
    INSERT INTO worksheet_submissions (worksheet_id, student_id, score, max_score, answers_json, submitted_at)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(worksheet_id, student_id) DO UPDATE SET
      score = excluded.score,
      max_score = excluded.max_score,
      answers_json = excluded.answers_json,
      submitted_at = excluded.submitted_at
  `).run(worksheetId, studentId, totalScore, maxScore, answersJson, now);

  const saved = db
    .prepare(
      'SELECT id, worksheet_id as worksheetId, student_id as studentId, score, max_score as maxScore, submitted_at as submittedAt FROM worksheet_submissions WHERE worksheet_id = ? AND student_id = ?',
    )
    .get(worksheetId, studentId) as {
    id: number;
    worksheetId: number;
    studentId: number;
    score: number;
    maxScore: number;
    submittedAt: string;
  };

  res.json({
    submission: {
      ...saved,
      answers: gradedAnswers,
    },
    solutions: problems.map((p) => ({
      problemId: p.id,
      answerNumerator: p.answerNumerator,
      answerDenominator: p.answerDenominator,
      solutionSteps: p.solutionSteps,
    })),
  });
});

app.use('/api', (_req, res) => {
  res.status(404).json({error: 'Хүсэлтийн зам олдсонгүй.'});
});

async function startServer() {
  const PORT = Number(process.env.PORT) || 3000;
  const isProd = process.env.NODE_ENV === 'production' && fs.existsSync(path.resolve('dist'));

  if (!isProd) {
    const vite = await createViteServer({
      server: {middlewareMode: true},
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve('dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
