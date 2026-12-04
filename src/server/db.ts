import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import initSqlJs from 'sql.js';
import type {BindParams, SqlValue} from 'sql.js';

const DATA_DIR = path.resolve(process.cwd(), 'data');
fs.mkdirSync(DATA_DIR, {recursive: true});

const DB_PATH = path.join(DATA_DIR, 'math_tracker.db');
const SQL = await initSqlJs({
  locateFile: (file) => path.resolve(process.cwd(), 'node_modules/sql.js/dist', file),
});

const rawDb = fs.existsSync(DB_PATH)
  ? new SQL.Database(fs.readFileSync(DB_PATH))
  : new SQL.Database();

let txDepth = 0;

function persistDb(): void {
  if (txDepth > 0) return;
  const data = rawDb.export();
  const tmpPath = `${DB_PATH}.tmp`;
  fs.writeFileSync(tmpPath, Buffer.from(data));
  fs.renameSync(tmpPath, DB_PATH);
}

function normalizeParams(args: unknown[]): BindParams {
  if (args.length === 0) return [];
  const flat = args.length === 1 && Array.isArray(args[0]) ? args[0] : args;
  return flat.map((val): SqlValue => {
    if (val === undefined || val === null) return null;
    if (typeof val === 'boolean') return val ? 1 : 0;
    return val as SqlValue;
  });
}

function getLastInsertRowId(): number {
  const stmt = rawDb.prepare('SELECT last_insert_rowid() as id');
  try {
    if (stmt.step()) {
      const row = stmt.getAsObject() as {id?: unknown};
      return Number(row.id ?? 0);
    }
    return 0;
  } finally {
    stmt.free();
  }
}

export const db = {
  pragma(sql: string): unknown {
    const trimmed = sql.trim();
    if (/^journal_mode\b/i.test(trimmed)) return undefined;
    rawDb.run(`PRAGMA ${trimmed};`);
    return undefined;
  },

  function(
    name: string,
    _opts: unknown,
    fn: (...args: unknown[]) => unknown,
  ): void {
    rawDb.create_function(name, fn as (...args: SqlValue[]) => SqlValue);
  },

  exec(sql: string): void {
    rawDb.run(sql);
    persistDb();
  },

  prepare(sql: string) {
    return {
      run(...args: unknown[]): {changes: number; lastInsertRowid: number} {
        const stmt = rawDb.prepare(sql);
        try {
          const params = normalizeParams(args);
          if (Array.isArray(params) && params.length > 0) {
            stmt.bind(params);
          }
          stmt.step();
          const changes = rawDb.getRowsModified();
          const lastInsertRowid = getLastInsertRowId();
          persistDb();
          return {changes, lastInsertRowid};
        } finally {
          stmt.free();
        }
      },

      get(...args: unknown[]): unknown {
        const stmt = rawDb.prepare(sql);
        try {
          const params = normalizeParams(args);
          if (Array.isArray(params) && params.length > 0) {
            stmt.bind(params);
          }
          if (stmt.step()) {
            return stmt.getAsObject();
          }
          return undefined;
        } finally {
          stmt.free();
        }
      },

      all(...args: unknown[]): unknown[] {
        const stmt = rawDb.prepare(sql);
        try {
          const params = normalizeParams(args);
          if (Array.isArray(params) && params.length > 0) {
            stmt.bind(params);
          }
          const rows: unknown[] = [];
          while (stmt.step()) {
            rows.push(stmt.getAsObject());
          }
          return rows;
        } finally {
          stmt.free();
        }
      },
    };
  },

  transaction<T extends (...args: never[]) => unknown>(fn: T): T {
    return ((...args: Parameters<T>): ReturnType<T> => {
      const isOuter = txDepth === 0;
      if (isOuter) {
        rawDb.run('BEGIN TRANSACTION;');
      } else {
        rawDb.run(`SAVEPOINT sp_${txDepth};`);
      }
      txDepth += 1;
      try {
        const result = fn(...args) as ReturnType<T>;
        txDepth -= 1;
        if (isOuter) {
          rawDb.run('COMMIT;');
          persistDb();
        } else {
          rawDb.run(`RELEASE SAVEPOINT sp_${txDepth};`);
        }
        return result;
      } catch (err) {
        txDepth -= 1;
        try {
          if (isOuter) {
            rawDb.run('ROLLBACK;');
          } else {
            rawDb.run(`ROLLBACK TO SAVEPOINT sp_${txDepth};`);
          }
        } catch {
          // ignore rollback error
        }
        throw err;
      }
    }) as T;
  },
};

db.pragma('foreign_keys = ON');
db.function('LOWER', {deterministic: true}, (val: unknown) =>
  typeof val === 'string' ? val.toLowerCase() : val,
);

db.exec(`
  CREATE TABLE IF NOT EXISTS app_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS classes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT UNIQUE NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS students (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    student_code TEXT UNIQUE NOT NULL,
    full_name TEXT NOT NULL,
    class_name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS topics (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    order_index INTEGER NOT NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL,
    quarter TEXT NOT NULL,
    class_name TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS homeworks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    topic_id INTEGER NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    due_date TEXT NOT NULL,
    max_score INTEGER NOT NULL DEFAULT 100
  );

  CREATE TABLE IF NOT EXISTS homework_submissions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    homework_id INTEGER NOT NULL REFERENCES homeworks(id) ON DELETE CASCADE,
    student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    status TEXT NOT NULL CHECK(status IN ('completed','partial','missing','excused')),
    score INTEGER,
    note TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL,
    UNIQUE(homework_id, student_id)
  );

  CREATE TABLE IF NOT EXISTS exams (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    topic_id INTEGER NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    exam_date TEXT NOT NULL,
    max_score INTEGER NOT NULL DEFAULT 100,
    weight REAL NOT NULL DEFAULT 1
  );

  CREATE TABLE IF NOT EXISTS exam_results (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    exam_id INTEGER NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
    student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    score INTEGER NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL,
    UNIQUE(exam_id, student_id)
  );

  CREATE TABLE IF NOT EXISTS attendance (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    date TEXT NOT NULL,
    topic_id INTEGER REFERENCES topics(id) ON DELETE SET NULL,
    status TEXT NOT NULL CHECK(status IN ('present','late','absent','excused')),
    note TEXT NOT NULL DEFAULT '',
    UNIQUE(student_id, date)
  );

  CREATE TABLE IF NOT EXISTS worksheets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    topic_id INTEGER REFERENCES topics(id) ON DELETE SET NULL,
    title TEXT NOT NULL,
    grade_level TEXT NOT NULL DEFAULT '8-р анги',
    class_name TEXT NOT NULL DEFAULT '',
    description TEXT NOT NULL DEFAULT '',
    theory_summary TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS worksheet_problems (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    worksheet_id INTEGER NOT NULL REFERENCES worksheets(id) ON DELETE CASCADE,
    order_index INTEGER NOT NULL,
    section_title TEXT NOT NULL DEFAULT '',
    prompt_text TEXT NOT NULL DEFAULT '',
    numerator_expr TEXT NOT NULL,
    denominator_expr TEXT NOT NULL,
    answer_numerator TEXT NOT NULL,
    answer_denominator TEXT NOT NULL,
    hint TEXT NOT NULL DEFAULT '',
    solution_steps TEXT NOT NULL DEFAULT '',
    points INTEGER NOT NULL DEFAULT 1
  );

  CREATE TABLE IF NOT EXISTS worksheet_submissions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    worksheet_id INTEGER NOT NULL REFERENCES worksheets(id) ON DELETE CASCADE,
    student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    score INTEGER NOT NULL,
    max_score INTEGER NOT NULL,
    answers_json TEXT NOT NULL,
    submitted_at TEXT NOT NULL,
    UNIQUE(worksheet_id, student_id)
  );

  CREATE TABLE IF NOT EXISTS activity_scores (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    topic_id INTEGER REFERENCES topics(id) ON DELETE SET NULL,
    date TEXT NOT NULL,
    points INTEGER NOT NULL DEFAULT 0,
    note TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL
  );
`);

export function getSetting(key: string): string | null {
  const row = db
    .prepare('SELECT value FROM app_settings WHERE key = ?')
    .get(key) as { value: string } | undefined;
  return row ? row.value : null;
}

export function setSetting(key: string, value: string): void {
  db.prepare(
    'INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
  ).run(key, value);
}

function ensureSchemaMigrations(): void {
  const topicCols = db.prepare('PRAGMA table_info(topics)').all() as {name: string}[];
  if (!topicCols.some((c) => c.name === 'class_name')) {
    db.exec("ALTER TABLE topics ADD COLUMN class_name TEXT NOT NULL DEFAULT ''");
  }
  const studentCols = db.prepare('PRAGMA table_info(students)').all() as {name: string}[];
  if (!studentCols.some((c) => c.name === 'team_number')) {
    db.exec('ALTER TABLE students ADD COLUMN team_number INTEGER');
  }
}

export function ensureClassExists(name: string, description = ''): void {
  const clean = name.trim().slice(0, 40);
  if (!clean) return;
  const existing = db
    .prepare('SELECT id FROM classes WHERE LOWER(name) = LOWER(?)')
    .get(clean);
  if (!existing) {
    db.prepare('INSERT INTO classes (name, description, created_at) VALUES (?, ?, ?)').run(
      clean,
      description.trim().slice(0, 200),
      new Date().toISOString(),
    );
  }
}

function initializeDefaults(): void {
  ensureSchemaMigrations();

  if (!getSetting('class_title')) {
    setSetting('class_title', 'Математикийн ангиуд');
  }
  if (!getSetting('teacher_name')) {
    setSetting('teacher_name', 'Математикийн багш');
  }

  // Sync existing students' classes into classes table
  const distinctClasses = db
    .prepare('SELECT DISTINCT class_name FROM students')
    .all() as {class_name: string}[];
  for (const row of distinctClasses) {
    ensureClassExists(row.class_name);
  }
  const classCount = (
    db.prepare('SELECT COUNT(*) as count FROM classes').get() as {count: number}
  ).count;
  if (classCount === 0) {
    ensureClassExists('10А', 'Үндсэн бүлэг');
  }

  // Seed 8th-grade algebraic fraction topic and worksheet once on fresh DB
  if (!getSetting('initial_alg_seeded')) {
    const now = new Date().toISOString();
    let algTopic = db
      .prepare('SELECT id FROM topics WHERE title = ?')
      .get('Алгебрийн бутархайг хураах үйлдэл') as {id: number} | undefined;
    if (!algTopic) {
      const maxOrderRow = db
        .prepare('SELECT COALESCE(MAX(order_index), 0) as maxOrder FROM topics')
        .get() as {maxOrder: number};
      const info = db
        .prepare(
          'INSERT INTO topics (order_index, title, description, quarter, class_name, created_at) VALUES (?, ?, ?, ?, ?, ?)',
        )
        .run(
          maxOrderRow.maxOrder + 1,
          'Алгебрийн бутархайг хураах үйлдэл',
          '8-р анги: Хүртвэр ба хуваарийг ерөнхий үржигдэхүүнд задалж, алгебрийн бутархайг хураах.',
          '2-р улирал',
          '',
          now,
        );
      algTopic = {id: Number(info.lastInsertRowid)};
    }

    const wsCount = (
      db.prepare('SELECT COUNT(*) as count FROM worksheets').get() as {count: number}
    ).count;

    if (wsCount === 0) {
      // Seeded below
      const theorySummary = [
      '1. Алгебрийн бутархайн үндсэн чанар: Хүртвэр ба хуваарийг тэгээс ялгаатай ижил олон гишүүнтээр үржүүлэх буюу хуваахад бутархайн утга өөрчлөгдөхгүй.',
      '2. Нэг гишүүнтүүдийг хураахдаа тоон коэффициентийн хамгийн их ерөнхий хуваагчийг олж, ижил суурьтай зэргүүдийн илтгэгчийг хасна.',
      '3. Олон гишүүнт агуулсан бутархайг хураахын өмнө заавал үржигдэхүүн болгон задална (ерөнхий үржигдэхүүн хаалтнаас гаргах эсвэл a² - b² = (a - b)(a + b), (a ± b)² томьёо ашиглах). Нэмэгдэхүүнийг шууд хурааж болохгүй!',
    ].join('\n');

    const seedWsTx = db.transaction(() => {
      const wsInfo = db
        .prepare(
          'INSERT INTO worksheets (topic_id, title, grade_level, class_name, description, theory_summary, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        )
        .run(
          algTopic!.id,
          '8-р анги: Алгебрийн бутархайг хураах үйлдэл — Ажлын хуудас №1',
          '8-р анги',
          '',
          'Нэг гишүүнтээр хураах, ерөнхий үржигдэхүүн хаалтнаас гаргах болон хураангуй үржүүлэхийн томьёо ашиглан бутархайг хураах 12 бодлоготой цогц дасгал.',
          theorySummary,
          now,
        );
      const wsId = Number(wsInfo.lastInsertRowid);

      const insertProblem = db.prepare(`
        INSERT INTO worksheet_problems (
          worksheet_id, order_index, section_title, prompt_text,
          numerator_expr, denominator_expr, answer_numerator, answer_denominator,
          hint, solution_steps, points
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      const problems: [number, string, string, string, string, string, string, string, string, number][] = [
        [
          1,
          'А хэсэг · Нэг гишүүнтээр хураах',
          'Бутархайг хураана уу:',
          '12x^3',
          '18x',
          '2x^2',
          '3',
          '12 ба 18-ийн ХИЕХ нь 6. Хувьсагчийн хувьд x^3 : x = x^2 болно.',
          '12x^3 / 18x = (6 · 2 · x · x^2) / (6 · 3 · x) = 2x^2 / 3',
          1,
        ],
        [
          2,
          'А хэсэг · Нэг гишүүнтээр хураах',
          'Бутархайг хураана уу:',
          '15a^2b^4',
          '25ab^2',
          '3ab^2',
          '5',
          'Тоон коэффициентийг 5-д хувааж, a болон b-ийн зэргүүдийг хасаарай.',
          '15a^2b^4 / 25ab^2 = (5 · 3 · a · a · b^2 · b^2) / (5 · 5 · a · b^2) = 3ab^2 / 5',
          1,
        ],
        [
          3,
          'А хэсэг · Нэг гишүүнтээр хураах',
          'Тэмдэг болон зэргийг нягталж хураана уу:',
          '-24m^4n^2',
          '36m^2n^5',
          '-2m^2',
          '3n^3',
          '24 ба 36-г 12-т хуваана. n^2 нь хуваарийн n^5-тай хураагдаад хуваарьт n^3 үлдэнэ.',
          '-24m^4n^2 / 36m^2n^5 = -(12 · 2 · m^2 · m^2 · n^2) / (12 · 3 · m^2 · n^2 · n^3) = -2m^2 / 3n^3',
          1,
        ],
        [
          4,
          'А хэсэг · Нэг гишүүнтээр хураах',
          'Бутархайг хураана уу:',
          '14p^3q^2',
          '7p^3q^4',
          '2',
          'q^2',
          'p^3 үржигдэхүүн бүрэн хураагдаж, хуваарьт q^2 үлдэнэ.',
          '14p^3q^2 / 7p^3q^4 = (7 · 2 · p^3 · q^2) / (7 · p^3 · q^2 · q^2) = 2 / q^2',
          1,
        ],
        [
          5,
          'Б хэсэг · Ерөнхий үржигдэхүүн хаалтнаас гаргах',
          'Эхлээд ерөнхий үржигдэхүүн хаалтнаас гаргаад хураана уу:',
          '3x + 6',
          '3x',
          'x + 2',
          'x',
          'Хүртвэрийн 3x + 6 илэрхийллээс 3-ыг хаалтнаас гаргаарай (3x-ийг шууд 3x-тэй хураахгүй!).',
          '(3x + 6) / 3x = 3(x + 2) / (3 · x) = (x + 2) / x',
          2,
        ],
        [
          6,
          'Б хэсэг · Ерөнхий үржигдэхүүн хаалтнаас гаргах',
          'Хүртвэр ба хуваарийг үржигдэхүүнд задалж хураана уу:',
          '4a - 8b',
          '6a - 12b',
          '2',
          '3',
          'Хүртвэрээс 4-ийг, хуваариас 6-г гаргавал хоёуланд нь (a - 2b) үржигдэхүүн үүснэ.',
          '(4a - 8b) / (6a - 12b) = 4(a - 2b) / 6(a - 2b) = 4 / 6 = 2 / 3',
          2,
        ],
        [
          7,
          'Б хэсэг · Ерөнхий үржигдэхүүн хаалтнаас гаргах',
          'Бутархайг хураана уу:',
          'x^2 + 5x',
          'x^2 - 5x',
          'x + 5',
          'x - 5',
          'Хүртвэр болон хуваариас x-ийг хаалтнаас гаргаарай.',
          '(x^2 + 5x) / (x^2 - 5x) = x(x + 5) / x(x - 5) = (x + 5) / (x - 5)',
          2,
        ],
        [
          8,
          'Б хэсэг · Ерөнхий үржигдэхүүн хаалтнаас гаргах',
          'Хялбарчилж бодно уу (хуваарь 1 бол 1 гэж бичнэ):',
          '2y^2 - 6y',
          'y^2 - 3y',
          '2',
          '1',
          'Хүртвэрээс 2y, хуваариас y-ийг гаргахад (y - 3) болон y хураагдана.',
          '(2y^2 - 6y) / (y^2 - 3y) = 2y(y - 3) / y(y - 3) = 2 / 1 = 2',
          2,
        ],
        [
          9,
          'В хэсэг · Хураангуй үржүүлэхийн томьёо ашиглах',
          'Квадратуудын ялгаврын томьёогоор задалж хураана уу:',
          'x^2 - 9',
          'x + 3',
          'x - 3',
          '1',
          'x^2 - 9 = x^2 - 3^2 = (x - 3)(x + 3) томьёог ашиглаарай.',
          '(x^2 - 9) / (x + 3) = (x - 3)(x + 3) / (x + 3) = x - 3',
          3,
        ],
        [
          10,
          'В хэсэг · Хураангуй үржүүлэхийн томьёо ашиглах',
          'Бутархайг хураана уу:',
          'a^2 - 16',
          'a^2 + 4a',
          'a - 4',
          'a',
          'Хүртвэрийг (a - 4)(a + 4), хуваарийг a(a + 4) хэлбэрт оруулаарай.',
          '(a^2 - 16) / (a^2 + 4a) = (a - 4)(a + 4) / a(a + 4) = (a - 4) / a',
          3,
        ],
        [
          11,
          'В хэсэг · Хураангуй үржүүлэхийн томьёо ашиглах',
          'Бүтэн квадратын болон ялгаврын томьёо ашиглан хураана уу:',
          'x^2 + 4x + 4',
          'x^2 - 4',
          'x + 2',
          'x - 2',
          'x^2 + 4x + 4 = (x + 2)^2, харин x^2 - 4 = (x - 2)(x + 2) байна.',
          '(x^2 + 4x + 4) / (x^2 - 4) = (x + 2)^2 / ((x - 2)(x + 2)) = (x + 2) / (x - 2)',
          3,
        ],
        [
          12,
          'В хэсэг · Хураангуй үржүүлэхийн томьёо ашиглах',
          'Олон гишүүнтүүдийг бүрэн задалж хураана уу:',
          '2m^2 - 18',
          'm^2 - 6m + 9',
          '2(m + 3)',
          'm - 3',
          'Хүртвэрээс эхлээд 2-ыг гаргаад m^2 - 9-ийг задална. Хуваарь нь (m - 3)^2 болно.',
          '(2m^2 - 18) / (m^2 - 6m + 9) = 2(m - 3)(m + 3) / (m - 3)^2 = 2(m + 3) / (m - 3)',
          3,
        ],
      ];

      for (const p of problems) {
        insertProblem.run(wsId, ...p);
      }
    });
    seedWsTx();
    }
    setSetting('initial_alg_seeded', '1');
  }
}

initializeDefaults();

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

export function verifyEnvPasscode(input: string, envPasscode: string): boolean {
  const a = crypto.createHash('sha256').update(input, 'utf8').digest();
  const b = crypto.createHash('sha256').update(envPasscode, 'utf8').digest();
  return crypto.timingSafeEqual(a, b);
}

export function getEnvTeacherPasscode(): string {
  return (process.env.TEACHER_PASSCODE ?? '').trim();
}

export function needsTeacherSetup(): boolean {
  if (getEnvTeacherPasscode().length > 0) {
    return false;
  }
  return !getSetting('teacher_password_hash');
}
