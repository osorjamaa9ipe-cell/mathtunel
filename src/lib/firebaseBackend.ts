import {
  EmailAuthProvider,
  createUserWithEmailAndPassword,
  reauthenticateWithCredential,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updatePassword,
} from 'firebase/auth';
import type {User} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  OperationType,
  auth,
  db,
  getSecondaryAuth,
  googleProvider,
  handleFirestoreError,
} from './firebase';
import {checkSimplifiedFractionAnswer} from './mathEval';
import {calculateTeamStandings, DEFAULT_TEAM_NAMES} from './progress';
import type {
  ActivityScore,
  AttendanceRecord,
  AttendanceStatus,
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

export const BOOTSTRAP_TEACHER_EMAIL = 'osorjamaa9ipe@moes.edu.mn';

export class FirebaseApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

let idSeq = 0;
function allocNumericId(): number {
  idSeq = (idSeq + 1) % 100;
  return Date.now() * 100 + idSeq;
}

function cleanStr(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

function tsToIso(val: unknown): string {
  if (val && typeof (val as {toDate?: () => Date}).toDate === 'function') {
    return (val as {toDate: () => Date}).toDate().toISOString();
  }
  if (typeof val === 'string' && val) return val;
  return new Date().toISOString();
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function sha256Hex(input: string): Promise<string> {
  const buf = new TextEncoder().encode(input);
  const hash = await crypto.subtle.digest('SHA-256', buf);
  return toHex(new Uint8Array(hash));
}

async function hashPassword(password: string): Promise<string> {
  const saltBytes = new Uint8Array(12);
  crypto.getRandomValues(saltBytes);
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

async function encodeInviteKey(studentCode: string): Promise<string> {
  const digest = await sha256Hex(`invite:${studentCode.trim().toLowerCase()}`);
  return `inv_${digest.slice(0, 32)}`;
}

async function encodeClassKey(className: string): Promise<string> {
  const digest = await sha256Hex(`class:${className.trim().toLowerCase()}`);
  return `cls_${digest.slice(0, 32)}`;
}

async function encodeTeacherAuthEmail(usernameOrEmail: string): Promise<string> {
  const clean = cleanStr(usernameOrEmail, 160).toLowerCase();
  if (clean.includes('@')) return clean;
  const digest = await sha256Hex(`t:${clean}`);
  return `teacher_${digest.slice(0, 24)}@math-portal.mn`;
}

async function encodeStudentAuthEmail(studentCodeOrEmail: string): Promise<string> {
  const clean = cleanStr(studentCodeOrEmail, 160).toLowerCase();
  if (clean.includes('@')) return clean;
  const digest = await sha256Hex(`s:${clean}`);
  return `student_${digest.slice(0, 24)}@math-portal.mn`;
}

function toFirebasePassword(rawPwd: string): string {
  return rawPwd.length >= 6 ? rawPwd : `mp_${rawPwd}_ok`;
}

function formatAuthError(err: unknown, fallback: string): FirebaseApiError {
  if (err instanceof FirebaseApiError) return err;
  const code = (err as {code?: string})?.code ?? '';
  if (code === 'auth/operation-not-allowed') {
    return new FirebaseApiError(
      'Firebase Console дээр Email/Password нэвтрэлт идэвхжээгүй байна. Authentication -> Sign-in method хэсгээс Email/Password-ийг идэвхжүүлнэ үү.',
      400,
    );
  }
  if (
    code === 'auth/invalid-credential' ||
    code === 'auth/wrong-password' ||
    code === 'auth/user-not-found'
  ) {
    return new FirebaseApiError('Нэвтрэх нэр эсвэл нууц үг буруу байна.', 401);
  }
  if (code === 'auth/email-already-in-use') {
    return new FirebaseApiError('Энэ нэвтрэх нэр аль хэдийн бүртгэгдсэн байна.', 409);
  }
  if (code === 'auth/too-many-requests') {
    return new FirebaseApiError(
      'Хэт олон удаа оролдлоо. Түр хүлээгээд дахин оролдоно уу.',
      429,
    );
  }
  if (code === 'auth/weak-password') {
    return new FirebaseApiError('Нууц үг хамгийн багадаа 4 тэмдэгт байх ёстой.', 400);
  }
  return new FirebaseApiError(err instanceof Error ? err.message : fallback, 400);
}

async function provisionOrRecoverAuthAccount(
  authEmail: string,
  rawPassword: string,
  conflictMessage = 'Энэ нэвтрэх нэр өмнө нь бүртгэгдсэн байна. Өөр нэвтрэх нэр эсвэл код ашиглана уу.',
): Promise<string> {
  const secondaryAuth = getSecondaryAuth();
  const fbPwd = toFirebasePassword(rawPassword);
  try {
    const cred = await createUserWithEmailAndPassword(secondaryAuth, authEmail, fbPwd);
    return cred.user.uid;
  } catch (err) {
    const code = (err as {code?: string})?.code ?? '';
    if (code === 'auth/email-already-in-use') {
      try {
        const signInCred = await signInWithEmailAndPassword(secondaryAuth, authEmail, fbPwd);
        return signInCred.user.uid;
      } catch {
        throw new FirebaseApiError(conflictMessage, 409);
      }
    }
    throw formatAuthError(err, 'Хэрэглэгчийн бүртгэл үүсгэхэд алдаа гарлаа.');
  } finally {
    await signOut(secondaryAuth).catch(() => {});
  }
}

function isQuotaOrPermissionError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes('Missing or insufficient permissions') ||
    msg.includes('PERMISSION_DENIED') ||
    msg.includes('Quota exceeded')
  );
}

function requireSignedInAuthUser(): User {
  const user = auth.currentUser;
  if (!user) {
    throw new FirebaseApiError('Системд нэвтэрнэ үү.', 401);
  }
  return user;
}

export async function signInWithGooglePopup(): Promise<User> {
  const result = await signInWithPopup(auth, googleProvider);
  if (!result.user.emailVerified) {
    await signOut(auth);
    throw new FirebaseApiError('Таны Google имэйл хаяг баталгаажаагүй байна.', 403);
  }
  return result.user;
}

export async function signOutFirebase(): Promise<void> {
  await signOut(auth);
}

export async function checkIsTeacherUser(user: User): Promise<boolean> {
  if (user.emailVerified && (user.email ?? '').toLowerCase() === BOOTSTRAP_TEACHER_EMAIL) {
    return true;
  }
  try {
    const adminSnap = await getDoc(doc(db, 'admins', user.uid));
    return adminSnap.exists();
  } catch (err) {
    if (isQuotaOrPermissionError(err)) {
      return false;
    }
    throw err;
  }
}

async function buildStarterSeedBatch(
  batch: ReturnType<typeof writeBatch>,
  userUid: string,
  options: {
    teacherName: string;
    classTitle: string;
    email: string;
    teacherUsername?: string;
    includeAdminDoc?: boolean;
  },
): Promise<void> {
  if (options.includeAdminDoc) {
    batch.set(doc(db, 'admins', userUid), {
      uid: userUid,
      email: options.email,
      createdAt: serverTimestamp(),
    });
  }

  batch.set(doc(db, 'app_config', 'main'), {
    classTitle: options.classTitle,
    teacherName: options.teacherName,
    ...(options.teacherUsername ? {teacherUsername: options.teacherUsername} : {}),
    teamNames: {...DEFAULT_TEAM_NAMES},
    teacherUid: userUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'users', userUid), {
    uid: userUid,
    email: options.email,
    role: 'teacher',
    fullName: options.teacherName,
    className: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  const classId = 1;
  batch.set(doc(db, 'classes', String(classId)), {
    id: classId,
    name: '8Б',
    description: 'Үндсэн бүлэг',
    teacherUid: userUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

      const topicId = 1;
      batch.set(doc(db, 'topics', String(topicId)), {
        id: topicId,
        orderIndex: 1,
        title: 'Алгебрийн бутархайг хураах үйлдэл',
        description:
          '8-р анги: Хүртвэр ба хуваарийг ерөнхий үржигдэхүүнд задалж, алгебрийн бутархайг хураах.',
        quarter: '2-р улирал',
        className: '',
        isPublished: true,
        teacherUid: userUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const theorySummary = [
        '1. Алгебрийн бутархайн үндсэн чанар: Хүртвэр ба хуваарийг тэгээс ялгаатай ижил олон гишүүнтээр үржүүлэх буюу хуваахад бутархайн утга өөрчлөгдөхгүй.',
        '2. Нэг гишүүнтүүдийг хураахдаа тоон коэффициентийн хамгийн их ерөнхий хуваагчийг олж, ижил суурьтай зэргүүдийн илтгэгчийг хасна.',
        '3. Олон гишүүнт агуулсан бутархайг хураахын өмнө заавал үржигдэхүүн болгон задална (ерөнхий үржигдэхүүн хаалтнаас гаргах эсвэл a² - b² = (a - b)(a + b), (a ± b)² томьёо ашиглах). Нэмэгдэхүүнийг шууд хурааж болохгүй!',
      ].join('\n');

      const wsId = 1;
      batch.set(doc(db, 'worksheets', String(wsId)), {
        id: wsId,
        topicId,
        title: '8-р анги: Алгебрийн бутархайг хураах үйлдэл — Ажлын хуудас №1',
        gradeLevel: '8-р анги',
        className: '',
        description:
          'Нэг гишүүнтээр хураах, ерөнхий үржигдэхүүн хаалтнаас гаргах болон хураангуй үржүүлэхийн томьёо ашиглан бутархайг хураах 12 бодлоготой цогц дасгал.',
        theorySummary,
        isPublished: true,
        teacherUid: userUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const rawProblems: [number, string, string, string, string, string, string, string, string, number][] = [
        [1, 'А хэсэг · Нэг гишүүнтээр хураах', 'Бутархайг хураана уу:', '12x^3', '18x', '2x^2', '3', '12 ба 18-ийн ХИЕХ нь 6. Хувьсагчийн хувьд x^3 : x = x^2 болно.', '12x^3 / 18x = (6 · 2 · x · x^2) / (6 · 3 · x) = 2x^2 / 3', 1],
        [2, 'А хэсэг · Нэг гишүүнтээр хураах', 'Бутархайг хураана уу:', '15a^2b^4', '25ab^2', '3ab^2', '5', 'Тоон коэффициентийг 5-д хувааж, a болон b-ийн зэргүүдийг хасаарай.', '15a^2b^4 / 25ab^2 = 3ab^2 / 5', 1],
        [3, 'А хэсэг · Нэг гишүүнтээр хураах', 'Тэмдэг болон зэргийг нягталж хураана уу:', '-24m^4n^2', '36m^2n^5', '-2m^2', '3n^3', '24 ба 36-г 12-т хуваана. n^2 нь хуваарийн n^5-тай хураагдаад хуваарьт n^3 үлдэнэ.', '-24m^4n^2 / 36m^2n^5 = -2m^2 / 3n^3', 1],
        [4, 'А хэсэг · Нэг гишүүнтээр хураах', 'Бутархайг хураана уу:', '14p^3q^2', '7p^3q^4', '2', 'q^2', 'p^3 үржигдэхүүн бүрэн хураагдаж, хуваарьт q^2 үлдэнэ.', '14p^3q^2 / 7p^3q^4 = 2 / q^2', 1],
        [5, 'Б хэсэг · Ерөнхий үржигдэхүүн хаалтнаас гаргах', 'Эхлээд ерөнхий үржигдэхүүн хаалтнаас гаргаад хураана уу:', '3x + 6', '3x', 'x + 2', 'x', 'Хүртвэрийн 3x + 6 илэрхийллээс 3-ыг хаалтнаас гаргаарай.', '(3x + 6) / 3x = 3(x + 2) / (3 · x) = (x + 2) / x', 2],
        [6, 'Б хэсэг · Ерөнхий үржигдэхүүн хаалтнаас гаргах', 'Хүртвэр ба хуваарийг үржигдэхүүнд задалж хураана уу:', '4a - 8b', '6a - 12b', '2', '3', 'Хүртвэрээс 4-ийг, хуваариас 6-г гаргавал хоёуланд нь (a - 2b) үржигдэхүүн үүснэ.', '(4a - 8b) / (6a - 12b) = 4(a - 2b) / 6(a - 2b) = 2 / 3', 2],
        [7, 'Б хэсэг · Ерөнхий үржигдэхүүн хаалтнаас гаргах', 'Бутархайг хураана уу:', 'x^2 + 5x', 'x^2 - 5x', 'x + 5', 'x - 5', 'Хүртвэр болон хуваариас x-ийг хаалтнаас гаргаарай.', '(x^2 + 5x) / (x^2 - 5x) = (x + 5) / (x - 5)', 2],
        [8, 'Б хэсэг · Ерөнхий үржигдэхүүн хаалтнаас гаргах', 'Хялбарчилж бодно уу (хуваарь 1 бол 1 гэж бичнэ):', '2y^2 - 6y', 'y^2 - 3y', '2', '1', 'Хүртвэрээс 2y, хуваариас y-ийг гаргахахад (y - 3) болон y хураагдана.', '(2y^2 - 6y) / (y^2 - 3y) = 2', 2],
        [9, 'В хэсэг · Хураангуй үржүүлэхийн томьёо ашиглах', 'Квадратуудын ялгаврын томьёогоор задалж хураана уу:', 'x^2 - 9', 'x + 3', 'x - 3', '1', 'x^2 - 9 = (x - 3)(x + 3) томьёог ашиглаарай.', '(x^2 - 9) / (x + 3) = x - 3', 3],
        [10, 'В хэсэг · Хураангуй үржүүлэхийн томьёо ашиглах', 'Бутархайг хураана уу:', 'a^2 - 16', 'a^2 + 4a', 'a - 4', 'a', 'Хүртвэрийг (a - 4)(a + 4), хуваарийг a(a + 4) хэлбэрт оруулаарай.', '(a^2 - 16) / (a^2 + 4a) = (a - 4) / a', 3],
        [11, 'В хэсэг · Хураангуй үржүүлэхийн томьёо ашиглах', 'Бүтэн квадратын болон ялгаврын томьёо ашиглан хураана уу:', 'x^2 + 4x + 4', 'x^2 - 4', 'x + 2', 'x - 2', 'x^2 + 4x + 4 = (x + 2)^2, харин x^2 - 4 = (x - 2)(x + 2) байна.', '(x^2 + 4x + 4) / (x^2 - 4) = (x + 2) / (x - 2)', 3],
        [12, 'В хэсэг · Хураангуй үржүүлэхийн томьёо ашиглах', 'Олон гишүүнтүүдийг бүрэн задалж хураана уу:', '2m^2 - 18', 'm^2 - 6m + 9', '2(m + 3)', 'm - 3', 'Хүртвэрээс 2-ыг гаргаад m^2 - 9-ийг задална. Хуваарь нь (m - 3)^2 болно.', '(2m^2 - 18) / (m^2 - 6m + 9) = 2(m + 3) / (m - 3)', 3],
      ];

      rawProblems.forEach((p, idx) => {
        const pid = idx + 1;
        batch.set(doc(db, 'worksheet_problems', String(pid)), {
          id: pid,
          worksheetId: wsId,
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
          isPublished: true,
          teacherUid: userUid,
        });
      });

      const standingKey = await encodeClassKey('8Б');
      batch.set(doc(db, 'team_standings', standingKey), {
        className: '8Б',
        standings: calculateTeamStandings([], [], [], [], DEFAULT_TEAM_NAMES),
        teacherUid: userUid,
        updatedAt: serverTimestamp(),
      });
}

async function ensureTeacherInitialized(user: User): Promise<void> {
  const configRef = doc(db, 'app_config', 'main');
  let configSnap;
  try {
    configSnap = await getDoc(configRef);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, 'app_config/main');
  }

  const teacherName = cleanStr(user.displayName || 'Математикийн багш', 80) || 'Математикийн багш';
  const email = cleanStr(user.email || BOOTSTRAP_TEACHER_EMAIL, 160);

  if (!configSnap.exists()) {
    try {
      const batch = writeBatch(db);
      await buildStarterSeedBatch(batch, user.uid, {
        teacherName,
        classTitle: 'Математикийн ангиуд',
        email,
      });
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'app_config/main');
    }
  }
}

export async function loginTeacherWithPassword(
  username: string,
  password: string,
): Promise<AuthUser> {
  const cleanUser = cleanStr(username, 160);
  const cleanPwd = cleanStr(password, 128);
  if (!cleanUser || !cleanPwd) {
    throw new FirebaseApiError('Багшийн нэвтрэх нэр болон нууц үгээ оруулна уу.', 400);
  }
  const authEmail = await encodeTeacherAuthEmail(cleanUser);
  let cred;
  try {
    cred = await signInWithEmailAndPassword(auth, authEmail, toFirebasePassword(cleanPwd));
  } catch (err) {
    throw formatAuthError(err, 'Багшийн нэвтрэх нэр эсвэл нууц үг буруу байна.');
  }
  const resolved = await resolveFirebaseSession(cred.user);
  if (!resolved || resolved.role !== 'teacher') {
    await signOut(auth).catch(() => {});
    throw new FirebaseApiError('Энэ бүртгэл багшийн эрхгүй байна.', 403);
  }
  return resolved;
}

export async function setupInitialTeacherWithPassword(params: {
  teacherName: string;
  classTitle: string;
  username: string;
  password: string;
}): Promise<AuthUser> {
  const teacherName = cleanStr(params.teacherName, 80) || 'Математикийн багш';
  const classTitle = cleanStr(params.classTitle, 80) || 'Математикийн ангиуд';
  const username = cleanStr(params.username, 60);
  const password = cleanStr(params.password, 128);

  if (!username) {
    throw new FirebaseApiError('Багшийн нэвтрэх нэрээ оруулна уу.', 400);
  }
  if (password.length < 6) {
    throw new FirebaseApiError('Багшийн нууц үг хамгийн багадаа 6 тэмдэгт байх ёстой.', 400);
  }

  const authEmail = await encodeTeacherAuthEmail(username);
  let cred;
  try {
    cred = await createUserWithEmailAndPassword(auth, authEmail, toFirebasePassword(password));
  } catch (err) {
    throw formatAuthError(err, 'Багшийн бүртгэл үүсгэхэд алдаа гарлаа.');
  }

  try {
    const batch = writeBatch(db);
    await buildStarterSeedBatch(batch, cred.user.uid, {
      teacherName,
      classTitle,
      email: authEmail,
      teacherUsername: username,
      includeAdminDoc: true,
    });
    await batch.commit();
    return {role: 'teacher', name: teacherName};
  } catch (err) {
    try {
      await cred.user.delete();
    } catch {
      await signOut(auth).catch(() => {});
    }
    if (isQuotaOrPermissionError(err)) {
      throw new FirebaseApiError(
        'Багшийн анхны бүртгэл аль хэдийн үүссэн байна. Өмнөх нэвтрэх нэр эсвэл Google хаягаараа нэвтэрнэ үү.',
        409,
      );
    }
    throw formatAuthError(err, 'Багшийн бүртгэл тохируулахад алдаа гарлаа.');
  }
}

export async function loginStudentWithPassword(
  studentCode: string,
  password: string,
): Promise<AuthUser> {
  const cleanCode = cleanStr(studentCode, 160);
  const cleanPwd = cleanStr(password, 128);
  if (!cleanCode || !cleanPwd) {
    throw new FirebaseApiError('Сурагчийн нэвтрэх нэр/код болон нууц үгээ оруулна уу.', 400);
  }
  const authEmail = await encodeStudentAuthEmail(cleanCode);
  let cred;
  try {
    cred = await signInWithEmailAndPassword(auth, authEmail, toFirebasePassword(cleanPwd));
  } catch (err) {
    throw formatAuthError(err, 'Нэвтрэх нэр эсвэл нууц үг буруу байна.');
  }
  const resolved = await resolveFirebaseSession(cred.user);
  if (!resolved || resolved.role !== 'student') {
    await signOut(auth).catch(() => {});
    throw new FirebaseApiError('Сурагчийн бүртгэл олдсонгүй.', 401);
  }
  return resolved;
}

export async function resolveFirebaseSession(user: User): Promise<AuthUser | null> {
  const isTeacher = await checkIsTeacherUser(user);
  if (isTeacher) {
    await ensureTeacherInitialized(user);
    const configSnap = await getDoc(doc(db, 'app_config', 'main'));
    const teacherName =
      (configSnap.data()?.teacherName as string | undefined) ||
      user.displayName ||
      'Математикийн багш';
    return {role: 'teacher', name: teacherName};
  }

  let linkedStudentSnap;
  try {
    linkedStudentSnap = await getDocs(
      query(collection(db, 'students'), where('linkedUid', '==', user.uid)),
    );
  } catch (err) {
    if (isQuotaOrPermissionError(err)) {
      return null;
    }
    handleFirestoreError(err, OperationType.LIST, 'students');
  }

  if (!linkedStudentSnap.empty) {
    const st = linkedStudentSnap.docs[0].data() as {
      id: number;
      studentCode: string;
      fullName: string;
      className: string;
    };
    return {
      role: 'student',
      studentId: st.id,
      studentCode: st.studentCode,
      name: st.fullName,
      className: st.className,
    };
  }

  return null;
}

export async function claimStudentCode(studentCode: string, password: string): Promise<AuthUser> {
  const user = requireSignedInAuthUser();
  const cleanCode = cleanStr(studentCode, 40);
  const cleanPwd = cleanStr(password, 128);
  if (!cleanCode || !cleanPwd) {
    throw new FirebaseApiError('Сурагчийн нэвтрэх код болон нууц үгээ оруулна уу.', 400);
  }

  const inviteKey = await encodeInviteKey(cleanCode);
  let inviteSnap;
  try {
    inviteSnap = await getDoc(doc(db, 'student_invites', inviteKey));
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `student_invites/${inviteKey}`);
  }

  if (!inviteSnap.exists()) {
    throw new FirebaseApiError('Нэвтрэх код эсвэл нууц үг буруу байна.', 401);
  }

  const invite = inviteSnap.data() as {
    studentId: number;
    studentCode: string;
    studentCodeLower: string;
    inviteKey: string;
    fullName: string;
    className: string;
    passwordHash: string;
    linkedUid: string;
  };

  const pwdValid = await verifyPassword(cleanPwd, invite.passwordHash);
  if (!pwdValid) {
    throw new FirebaseApiError('Нэвтрэх код эсвэл нууц үг буруу байна.', 401);
  }

  if (invite.linkedUid && invite.linkedUid !== user.uid) {
    throw new FirebaseApiError(
      'Энэ сурагчийн код өөр Google хаягтай холбогдсон байна. Багшид хандана уу.',
      409,
    );
  }

  if (!invite.linkedUid) {
    try {
      const batch = writeBatch(db);
      batch.set(doc(db, 'users', user.uid), {
        uid: user.uid,
        email: cleanStr(user.email || '', 160),
        role: 'student',
        studentId: invite.studentId,
        studentCode: invite.studentCode,
        studentCodeLower: invite.studentCodeLower,
        inviteKey: invite.inviteKey,
        fullName: invite.fullName,
        className: invite.className,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'student_invites', inviteKey), {
        linkedUid: user.uid,
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'students', String(invite.studentId)), {
        linkedUid: user.uid,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `student_invites/${inviteKey}`);
    }
  }

  return {
    role: 'student',
    studentId: invite.studentId,
    studentCode: invite.studentCode,
    name: invite.fullName,
    className: invite.className,
  };
}

// --- Shared Helpers for Snapshot & Sync ---

async function readAppConfig(): Promise<{
  classTitle: string;
  teacherName: string;
  teacherUsername: string;
  teamNames: Record<number, string>;
}> {
  let snap;
  try {
    snap = await getDoc(doc(db, 'app_config', 'main'));
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, 'app_config/main');
  }
  const data = snap.data() as
    | {
        classTitle?: string;
        teacherName?: string;
        teacherUsername?: string;
        teamNames?: Record<string, string>;
      }
    | undefined;
  const rawNames = data?.teamNames ?? {};
  return {
    classTitle: data?.classTitle || 'Математикийн ангиуд',
    teacherName: data?.teacherName || 'Математикийн багш',
    teacherUsername: cleanStr(data?.teacherUsername ?? '', 60),
    teamNames: {
      1: cleanStr(rawNames['1'], 40) || DEFAULT_TEAM_NAMES[1],
      2: cleanStr(rawNames['2'], 40) || DEFAULT_TEAM_NAMES[2],
      3: cleanStr(rawNames['3'], 40) || DEFAULT_TEAM_NAMES[3],
      4: cleanStr(rawNames['4'], 40) || DEFAULT_TEAM_NAMES[4],
    },
  };
}

async function fetchTeacherSnapshot(): Promise<TeacherDashboardData> {
  try {
    const [
      config,
      classesSnap,
      studentsSnap,
      topicsSnap,
      hwsSnap,
      hwSubsSnap,
      examsSnap,
      examResSnap,
      attSnap,
      wsSnap,
      wsProbSnap,
      wsSubSnap,
      actSnap,
    ] = await Promise.all([
      readAppConfig(),
      getDocs(collection(db, 'classes')),
      getDocs(collection(db, 'students')),
      getDocs(query(collection(db, 'topics'), where('isPublished', '==', true))),
      getDocs(query(collection(db, 'homeworks'), where('isPublished', '==', true))),
      getDocs(collection(db, 'homework_submissions')),
      getDocs(query(collection(db, 'exams'), where('isPublished', '==', true))),
      getDocs(collection(db, 'exam_results')),
      getDocs(collection(db, 'attendance')),
      getDocs(query(collection(db, 'worksheets'), where('isPublished', '==', true))),
      getDocs(query(collection(db, 'worksheet_problems'), where('isPublished', '==', true))),
      getDocs(collection(db, 'worksheet_submissions')),
      getDocs(collection(db, 'activity_scores')),
    ]);

    const classes: ClassGroup[] = classesSnap.docs
      .map((d) => {
        const v = d.data();
        return {
          id: Number(v.id),
          name: String(v.name),
          description: String(v.description ?? ''),
          createdAt: tsToIso(v.createdAt),
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));

    const students: Student[] = studentsSnap.docs
      .map((d) => {
        const v = d.data();
        return {
          id: Number(v.id),
          studentCode: String(v.studentCode),
          fullName: String(v.fullName),
          className: String(v.className),
          teamNumber: typeof v.teamNumber === 'number' ? v.teamNumber : null,
          createdAt: tsToIso(v.createdAt),
        };
      })
      .sort((a, b) => a.className.localeCompare(b.className) || a.fullName.localeCompare(b.fullName));

    const topics: Topic[] = topicsSnap.docs
      .map((d) => {
        const v = d.data();
        return {
          id: Number(v.id),
          orderIndex: Number(v.orderIndex),
          title: String(v.title),
          description: String(v.description ?? ''),
          quarter: String(v.quarter),
          className: String(v.className ?? ''),
          createdAt: tsToIso(v.createdAt),
        };
      })
      .sort((a, b) => a.orderIndex - b.orderIndex || a.id - b.id);

    const homeworks: Homework[] = hwsSnap.docs
      .map((d) => {
        const v = d.data();
        return {
          id: Number(v.id),
          topicId: Number(v.topicId),
          title: String(v.title),
          dueDate: String(v.dueDate),
          maxScore: Number(v.maxScore),
        };
      })
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.id - b.id);

    const homeworkSubmissions: HomeworkSubmission[] = hwSubsSnap.docs.map((d) => {
      const v = d.data();
      return {
        id: Number(v.id),
        homeworkId: Number(v.homeworkId),
        studentId: Number(v.studentId),
        status: v.status as HomeworkStatus,
        score: typeof v.score === 'number' ? v.score : null,
        note: String(v.note ?? ''),
        updatedAt: tsToIso(v.updatedAt),
      };
    });

    const exams: Exam[] = examsSnap.docs
      .map((d) => {
        const v = d.data();
        return {
          id: Number(v.id),
          topicId: Number(v.topicId),
          title: String(v.title),
          examDate: String(v.examDate),
          maxScore: Number(v.maxScore),
          weight: Number(v.weight),
        };
      })
      .sort((a, b) => a.examDate.localeCompare(b.examDate) || a.id - b.id);

    const examResults: ExamResult[] = examResSnap.docs.map((d) => {
      const v = d.data();
      return {
        id: Number(v.id),
        examId: Number(v.examId),
        studentId: Number(v.studentId),
        score: Number(v.score),
        note: String(v.note ?? ''),
        updatedAt: tsToIso(v.updatedAt),
      };
    });

    const attendance: AttendanceRecord[] = attSnap.docs
      .map((d) => {
        const v = d.data();
        return {
          id: Number(v.id),
          studentId: Number(v.studentId),
          date: String(v.date),
          topicId: typeof v.topicId === 'number' ? v.topicId : null,
          status: v.status as AttendanceStatus,
          note: String(v.note ?? ''),
        };
      })
      .sort((a, b) => b.date.localeCompare(a.date) || a.id - b.id);

    const worksheets: Worksheet[] = wsSnap.docs
      .map((d) => {
        const v = d.data();
        return {
          id: Number(v.id),
          topicId: typeof v.topicId === 'number' ? v.topicId : null,
          title: String(v.title),
          gradeLevel: String(v.gradeLevel),
          className: String(v.className ?? ''),
          description: String(v.description ?? ''),
          theorySummary: String(v.theorySummary ?? ''),
          createdAt: tsToIso(v.createdAt),
        };
      })
      .sort((a, b) => b.id - a.id);

    const worksheetProblems: WorksheetProblem[] = wsProbSnap.docs
      .map((d) => {
        const v = d.data();
        return {
          id: Number(v.id),
          worksheetId: Number(v.worksheetId),
          orderIndex: Number(v.orderIndex),
          sectionTitle: String(v.sectionTitle ?? ''),
          promptText: String(v.promptText ?? ''),
          numeratorExpr: String(v.numeratorExpr),
          denominatorExpr: String(v.denominatorExpr),
          answerNumerator: String(v.answerNumerator),
          answerDenominator: String(v.answerDenominator),
          hint: String(v.hint ?? ''),
          solutionSteps: String(v.solutionSteps ?? ''),
          points: Number(v.points),
        };
      })
      .sort((a, b) => a.worksheetId - b.worksheetId || a.orderIndex - b.orderIndex || a.id - b.id);

    const worksheetSubmissions: WorksheetSubmission[] = wsSubSnap.docs
      .map((d) => {
        const v = d.data();
        return {
          id: Number(v.id),
          worksheetId: Number(v.worksheetId),
          studentId: Number(v.studentId),
          score: Number(v.score),
          maxScore: Number(v.maxScore),
          answers: Array.isArray(v.answers) ? (v.answers as WorksheetAnswerEntry[]) : [],
          submittedAt: tsToIso(v.submittedAt),
        };
      })
      .sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));

    const activityScores: ActivityScore[] = actSnap.docs
      .map((d) => {
        const v = d.data();
        return {
          id: Number(v.id),
          studentId: Number(v.studentId),
          topicId: typeof v.topicId === 'number' ? v.topicId : null,
          date: String(v.date),
          points: Number(v.points),
          note: String(v.note ?? ''),
          updatedAt: tsToIso(v.updatedAt),
        };
      })
      .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);

    return {
      settings: {
        classTitle: config.classTitle,
        teacherName: config.teacherName,
        teacherUsername: config.teacherUsername,
        isEnvPasscodeManaged: false,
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
      teamNames: config.teamNames,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, 'teacher/dashboard');
  }
}

async function syncTeamStandings(teacherUid: string, targetClasses?: string[]): Promise<void> {
  const [config, studentsSnap, hwsSnap, hwSubsSnap, actSnap] = await Promise.all([
    readAppConfig(),
    getDocs(collection(db, 'students')),
    getDocs(query(collection(db, 'homeworks'), where('isPublished', '==', true))),
    getDocs(collection(db, 'homework_submissions')),
    getDocs(collection(db, 'activity_scores')),
  ]);

  const students: Student[] = studentsSnap.docs.map((d) => {
    const v = d.data();
    return {
      id: Number(v.id),
      studentCode: String(v.studentCode),
      fullName: String(v.fullName),
      className: String(v.className),
      teamNumber: typeof v.teamNumber === 'number' ? v.teamNumber : null,
      createdAt: tsToIso(v.createdAt),
    };
  });

  const homeworks: Homework[] = hwsSnap.docs.map((d) => {
    const v = d.data();
    return {
      id: Number(v.id),
      topicId: Number(v.topicId),
      title: String(v.title),
      dueDate: String(v.dueDate),
      maxScore: Number(v.maxScore),
    };
  });

  const subs: HomeworkSubmission[] = hwSubsSnap.docs.map((d) => {
    const v = d.data();
    return {
      id: Number(v.id),
      homeworkId: Number(v.homeworkId),
      studentId: Number(v.studentId),
      status: v.status as HomeworkStatus,
      score: typeof v.score === 'number' ? v.score : null,
      note: String(v.note ?? ''),
      updatedAt: tsToIso(v.updatedAt),
    };
  });

  const acts: ActivityScore[] = actSnap.docs.map((d) => {
    const v = d.data();
    return {
      id: Number(v.id),
      studentId: Number(v.studentId),
      topicId: typeof v.topicId === 'number' ? v.topicId : null,
      date: String(v.date),
      points: Number(v.points),
      note: String(v.note ?? ''),
      updatedAt: tsToIso(v.updatedAt),
    };
  });

  const classList =
    targetClasses && targetClasses.length > 0
      ? Array.from(new Set(targetClasses.filter(Boolean)))
      : Array.from(new Set(students.map((s) => s.className)));

  const batch = writeBatch(db);
  for (const clsName of classList) {
    const classStudents = students.filter((s) => s.className === clsName);
    const standings = calculateTeamStandings(
      classStudents,
      homeworks,
      subs,
      acts,
      config.teamNames,
    );
    const key = await encodeClassKey(clsName);
    const standingRef = doc(db, 'team_standings', key);
    const existingStanding = await getDoc(standingRef);
    if (existingStanding.exists()) {
      batch.update(standingRef, {
        standings,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(standingRef, {
        className: cleanStr(clsName, 40),
        standings,
        teacherUid,
        updatedAt: serverTimestamp(),
      });
    }
  }
  if (classList.length > 0) {
    await batch.commit();
  }
}

async function syncStudentLedgers(studentIds: number[], teacherUid: string): Promise<void> {
  const uniqueIds = Array.from(new Set(studentIds.filter((id) => Number.isInteger(id) && id > 0)));
  if (uniqueIds.length === 0) return;

  for (const studentId of uniqueIds) {
    const ledgerRef = doc(db, 'students', String(studentId), 'private', 'ledger');
    const [attSnap, actSnap, existingLedger] = await Promise.all([
      getDocs(query(collection(db, 'attendance'), where('studentId', '==', studentId))),
      getDocs(query(collection(db, 'activity_scores'), where('studentId', '==', studentId))),
      getDoc(ledgerRef),
    ]);

    const attendance = attSnap.docs
      .map((d) => {
        const v = d.data();
        return {
          id: Number(v.id),
          studentId: Number(v.studentId),
          date: String(v.date),
          topicId: typeof v.topicId === 'number' ? v.topicId : null,
          status: String(v.status),
          note: String(v.note ?? ''),
        };
      })
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 400);

    const activityScores = actSnap.docs
      .map((d) => {
        const v = d.data();
        return {
          id: Number(v.id),
          studentId: Number(v.studentId),
          topicId: typeof v.topicId === 'number' ? v.topicId : null,
          date: String(v.date),
          points: Number(v.points),
          note: String(v.note ?? ''),
          updatedAt: tsToIso(v.updatedAt),
        };
      })
      .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id)
      .slice(0, 400);

    if (existingLedger.exists()) {
      await updateDoc(ledgerRef, {
        attendance,
        activityScores,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ledgerRef, {
        studentId,
        attendance,
        activityScores,
        teacherUid,
        updatedAt: serverTimestamp(),
      });
    }
  }
}

async function ensureClassDocExists(name: string, teacherUid: string, description = ''): Promise<void> {
  const clean = cleanStr(name, 40);
  if (!clean) return;
  const classesSnap = await getDocs(collection(db, 'classes'));
  const exists = classesSnap.docs.some(
    (d) => String(d.data().name ?? '').toLowerCase() === clean.toLowerCase(),
  );
  if (!exists) {
    const id = allocNumericId();
    await setDoc(doc(db, 'classes', String(id)), {
      id,
      name: clean,
      description: cleanStr(description, 200),
      teacherUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }
}

async function fetchStudentProgressData(
  user: User,
  previewStudentId?: number,
): Promise<StudentProgressData> {
  try {
    let studentDocData: Record<string, unknown> | null = null;
    if (previewStudentId) {
      const snap = await getDoc(doc(db, 'students', String(previewStudentId)));
      if (!snap.exists()) {
        throw new FirebaseApiError('Сурагчийн мэдээлэл олдсонгүй.', 404);
      }
      studentDocData = snap.data();
    } else {
      const snap = await getDocs(
        query(collection(db, 'students'), where('linkedUid', '==', user.uid)),
      );
      if (snap.empty) {
        throw new FirebaseApiError('Таны бүртгэл сурагчтай холбогдоогүй байна.', 404);
      }
      studentDocData = snap.docs[0].data();
    }

    const student: Student = {
      id: Number(studentDocData.id),
      studentCode: String(studentDocData.studentCode),
      fullName: String(studentDocData.fullName),
      className: String(studentDocData.className),
      teamNumber:
        typeof studentDocData.teamNumber === 'number' ? studentDocData.teamNumber : null,
      createdAt: tsToIso(studentDocData.createdAt),
    };

    const classKey = await encodeClassKey(student.className);
    const [config, topicsSnap, hwsSnap, examsSnap, wsSnap, wsProbSnap, ledgerSnap, standingSnap, wsSubsSnap] =
      await Promise.all([
        readAppConfig(),
        getDocs(query(collection(db, 'topics'), where('isPublished', '==', true))),
        getDocs(query(collection(db, 'homeworks'), where('isPublished', '==', true))),
        getDocs(query(collection(db, 'exams'), where('isPublished', '==', true))),
        getDocs(query(collection(db, 'worksheets'), where('isPublished', '==', true))),
        getDocs(query(collection(db, 'worksheet_problems'), where('isPublished', '==', true))),
        getDoc(doc(db, 'students', String(student.id), 'private', 'ledger')),
        getDoc(doc(db, 'team_standings', classKey)),
        previewStudentId
          ? getDocs(
              query(
                collection(db, 'worksheet_submissions'),
                where('studentId', '==', student.id),
              ),
            )
          : getDocs(
              query(
                collection(db, 'worksheet_submissions'),
                where('studentUid', '==', user.uid),
              ),
            ),
      ]);

    const topics: Topic[] = topicsSnap.docs
      .map((d) => {
        const v = d.data();
        return {
          id: Number(v.id),
          orderIndex: Number(v.orderIndex),
          title: String(v.title),
          description: String(v.description ?? ''),
          quarter: String(v.quarter),
          className: String(v.className ?? ''),
          createdAt: tsToIso(v.createdAt),
        };
      })
      .filter((t) => !t.className || t.className === student.className)
      .sort((a, b) => a.orderIndex - b.orderIndex || a.id - b.id);

    const allowedTopicIds = new Set(topics.map((t) => t.id));

    const scopedHws: Homework[] = hwsSnap.docs
      .map((d) => {
        const v = d.data();
        return {
          id: Number(v.id),
          topicId: Number(v.topicId),
          title: String(v.title),
          dueDate: String(v.dueDate),
          maxScore: Number(v.maxScore),
        };
      })
      .filter((h) => allowedTopicIds.has(h.topicId))
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.id - b.id);

    const hwSubSnaps = await Promise.all(
      scopedHws.map((h) =>
        getDoc(doc(db, 'homework_submissions', `${h.id}_${student.id}`)).catch(() => null),
      ),
    );
    const homeworks = scopedHws.map((h, i) => {
      const snap = hwSubSnaps[i];
      if (!snap || !snap.exists()) return {...h, submission: null};
      const v = snap.data();
      return {
        ...h,
        submission: {
          id: Number(v.id),
          homeworkId: Number(v.homeworkId),
          studentId: Number(v.studentId),
          status: v.status as HomeworkStatus,
          score: typeof v.score === 'number' ? v.score : null,
          note: String(v.note ?? ''),
          updatedAt: tsToIso(v.updatedAt),
        },
      };
    });

    const scopedExams = examsSnap.docs
      .map((d) => {
        const v = d.data();
        return {
          id: Number(v.id),
          topicId: Number(v.topicId),
          title: String(v.title),
          examDate: String(v.examDate),
          maxScore: Number(v.maxScore),
          weight: Number(v.weight),
          classAveragePercent:
            typeof v.classAveragePercent === 'number' ? v.classAveragePercent : null,
        };
      })
      .filter((e) => allowedTopicIds.has(e.topicId))
      .sort((a, b) => a.examDate.localeCompare(b.examDate) || a.id - b.id);

    const examResSnaps = await Promise.all(
      scopedExams.map((e) =>
        getDoc(doc(db, 'exam_results', `${e.id}_${student.id}`)).catch(() => null),
      ),
    );
    const exams = scopedExams.map((e, i) => {
      const snap = examResSnaps[i];
      if (!snap || !snap.exists()) return {...e, result: null};
      const v = snap.data();
      return {
        ...e,
        result: {
          id: Number(v.id),
          examId: Number(v.examId),
          studentId: Number(v.studentId),
          score: Number(v.score),
          note: String(v.note ?? ''),
          updatedAt: tsToIso(v.updatedAt),
        },
      };
    });

    const ledgerData = ledgerSnap.exists()
      ? (ledgerSnap.data() as {
          attendance?: AttendanceRecord[];
          activityScores?: ActivityScore[];
        })
      : {};

    const attendance = Array.isArray(ledgerData.attendance) ? ledgerData.attendance : [];
    const activityScores = Array.isArray(ledgerData.activityScores)
      ? ledgerData.activityScores
      : [];

    const wsSubByWsId = new Map<number, WorksheetSubmission>();
    for (const d of wsSubsSnap.docs) {
      const v = d.data();
      const sub: WorksheetSubmission = {
        id: Number(v.id),
        worksheetId: Number(v.worksheetId),
        studentId: Number(v.studentId),
        score: Number(v.score),
        maxScore: Number(v.maxScore),
        answers: Array.isArray(v.answers) ? (v.answers as WorksheetAnswerEntry[]) : [],
        submittedAt: tsToIso(v.submittedAt),
      };
      wsSubByWsId.set(sub.worksheetId, sub);
    }

    const allProblems: WorksheetProblem[] = wsProbSnap.docs
      .map((d) => {
        const v = d.data();
        return {
          id: Number(v.id),
          worksheetId: Number(v.worksheetId),
          orderIndex: Number(v.orderIndex),
          sectionTitle: String(v.sectionTitle ?? ''),
          promptText: String(v.promptText ?? ''),
          numeratorExpr: String(v.numeratorExpr),
          denominatorExpr: String(v.denominatorExpr),
          answerNumerator: String(v.answerNumerator),
          answerDenominator: String(v.answerDenominator),
          hint: String(v.hint ?? ''),
          solutionSteps: String(v.solutionSteps ?? ''),
          points: Number(v.points),
        };
      })
      .sort((a, b) => a.orderIndex - b.orderIndex || a.id - b.id);

    const worksheets = wsSnap.docs
      .map((d) => {
        const v = d.data();
        return {
          id: Number(v.id),
          topicId: typeof v.topicId === 'number' ? v.topicId : null,
          title: String(v.title),
          gradeLevel: String(v.gradeLevel),
          className: String(v.className ?? ''),
          description: String(v.description ?? ''),
          theorySummary: String(v.theorySummary ?? ''),
          createdAt: tsToIso(v.createdAt),
        };
      })
      .filter((w) => !w.className || w.className === student.className)
      .sort((a, b) => b.id - a.id)
      .map((w) => {
        const submission = wsSubByWsId.get(w.id) ?? null;
        const problems = allProblems
          .filter((p) => p.worksheetId === w.id)
          .map((p) => {
            if (submission) return p;
            const {answerNumerator: _an, answerDenominator: _ad, solutionSteps: _ss, ...safe} = p;
            return safe;
          });
        return {...w, problems, submission};
      });

    const standingData = standingSnap.exists()
      ? (standingSnap.data() as {standings?: StudentProgressData['classTeamStandings']})
      : null;

    const classTeamStandings =
      standingData && Array.isArray(standingData.standings) && standingData.standings.length === 4
        ? standingData.standings
        : calculateTeamStandings([student], scopedHws, [], activityScores, config.teamNames);

    return {
      settings: {
        classTitle: config.classTitle,
        teacherName: config.teacherName,
      },
      student,
      topics,
      homeworks,
      exams,
      attendance,
      worksheets,
      activityScores,
      teamNames: config.teamNames,
      classTeamStandings,
    };
  } catch (err) {
    if (err instanceof FirebaseApiError) throw err;
    handleFirestoreError(err, OperationType.GET, 'student/progress');
  }
}

// --- Unified API Router over Firestore ---

export async function handleFirebaseApi<T>(
  url: string,
  options: {method?: string; body?: unknown; token?: string | null} = {},
): Promise<T> {
  const method = (options.method ?? 'GET').toUpperCase();
  const body = (options.body ?? {}) as Record<string, unknown>;
  const pathname = url.split('?')[0];

  const user = requireSignedInAuthUser();

  if (pathname === '/api/auth/change-password' && method === 'POST') {
    const currentPassword = cleanStr(body.currentPassword, 128);
    const newPassword = cleanStr(body.newPassword, 128);
    const hasPasswordProvider = user.providerData.some((p) => p.providerId === 'password');
    if (!hasPasswordProvider || !user.email) {
      throw new FirebaseApiError(
        'Та Google хаягаар нэвтэрсэн байна. Доорх маягтаар багшийн нэвтрэх нэр, нууц үг үүсгэнэ үү.',
        400,
      );
    }
    const isTeacherUser = await checkIsTeacherUser(user);
    const minLen = isTeacherUser ? 6 : 4;
    if (!currentPassword || newPassword.length < minLen) {
      throw new FirebaseApiError(
        `Одоогийн нууц үг болон ${minLen}+ тэмдэгттэй шинэ нууц үг оруулна уу.`,
        400,
      );
    }
    try {
      const cred = EmailAuthProvider.credential(user.email, toFirebasePassword(currentPassword));
      await reauthenticateWithCredential(user, cred);
      await updatePassword(user, toFirebasePassword(newPassword));
      return {ok: true} as T;
    } catch (err) {
      const code = (err as {code?: string})?.code ?? '';
      if (code === 'auth/invalid-credential' || code === 'auth/wrong-password') {
        throw new FirebaseApiError('Одоогийн нууц үг буруу байна.', 401);
      }
      throw formatAuthError(err, 'Нууц үг солиход алдаа гарлаа.');
    }
  }

  // Student routes
  if (pathname === '/api/student/progress' && method === 'GET') {
    const token = options.token ?? '';
    if (token.startsWith('preview:')) {
      const isTeacher = await checkIsTeacherUser(user);
      if (!isTeacher) throw new FirebaseApiError('Зөвхөн багшийн эрхтэй.', 403);
      const previewId = Number(token.slice(8));
      return (await fetchStudentProgressData(user, previewId)) as T;
    }
    return (await fetchStudentProgressData(user)) as T;
  }

  const wsSubmitMatch = pathname.match(/^\/api\/student\/worksheets\/(\d+)\/submit$/);
  if (wsSubmitMatch && method === 'POST') {
    const wsId = Number(wsSubmitMatch[1]);
    const stSnap = await getDocs(
      query(collection(db, 'students'), where('linkedUid', '==', user.uid)),
    );
    if (stSnap.empty) {
      throw new FirebaseApiError('Зөвхөн холбогдсон сурагч илгээх боломжтой.', 403);
    }
    const student = stSnap.docs[0].data() as {id: number};
    const probsSnap = await getDocs(
      query(collection(db, 'worksheet_problems'), where('isPublished', '==', true)),
    );
    const problems = probsSnap.docs
      .map((d) => d.data() as WorksheetProblem)
      .filter((p) => p.worksheetId === wsId)
      .sort((a, b) => a.orderIndex - b.orderIndex)
      .slice(0, 40);

    if (problems.length === 0) {
      throw new FirebaseApiError('Энэ ажлын хуудас бодлогогүй байна.', 400);
    }

    const rawAnswers = Array.isArray(body.answers) ? body.answers : [];
    const answerMap = new Map<number, {studentNumerator: string; studentDenominator: string}>();
    for (const item of rawAnswers as {
      problemId?: number;
      studentNumerator?: string;
      studentDenominator?: string;
    }[]) {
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

    const subDocId = `${wsId}_${student.id}`;
    const subRef = doc(db, 'worksheet_submissions', subDocId);
    let existingSnap;
    try {
      existingSnap = await getDoc(subRef);
      const subId = existingSnap.exists()
        ? Number(existingSnap.data().id)
        : allocNumericId();

      if (existingSnap.exists()) {
        await updateDoc(subRef, {
          score: totalScore,
          maxScore,
          answers: gradedAnswers,
          submittedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(subRef, {
          id: subId,
          worksheetId: wsId,
          studentId: student.id,
          studentUid: user.uid,
          score: totalScore,
          maxScore,
          answers: gradedAnswers,
          submittedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      const submission: WorksheetSubmission = {
        id: subId,
        worksheetId: wsId,
        studentId: student.id,
        score: totalScore,
        maxScore,
        answers: gradedAnswers,
        submittedAt: new Date().toISOString(),
      };

      return {
        submission,
        solutions: problems.map((p) => ({
          problemId: p.id,
          answerNumerator: p.answerNumerator,
          answerDenominator: p.answerDenominator,
          solutionSteps: p.solutionSteps,
        })),
      } as T;
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `worksheet_submissions/${subDocId}`);
    }
  }

  // Teacher guard for all teacher routes
  const isTeacher = await checkIsTeacherUser(user);
  if (!isTeacher) {
    throw new FirebaseApiError('Зөвхөн багшийн эрхээр хандах боломжтой.', 403);
  }

  if (pathname === '/api/teacher/dashboard' && method === 'GET') {
    await ensureTeacherInitialized(user);
    return (await fetchTeacherSnapshot()) as T;
  }

  if (pathname === '/api/teacher/settings' && method === 'PATCH') {
    const classTitle = cleanStr(body.classTitle, 80);
    const teacherName = cleanStr(body.teacherName, 80);
    try {
      const updates: Record<string, unknown> = {updatedAt: serverTimestamp()};
      if (classTitle) updates.classTitle = classTitle;
      if (teacherName) updates.teacherName = teacherName;
      await updateDoc(doc(db, 'app_config', 'main'), updates);
      const next = await readAppConfig();
      return {
        classTitle: next.classTitle,
        teacherName: next.teacherName,
        teacherUsername: next.teacherUsername,
        isEnvPasscodeManaged: false,
      } as T;
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, 'app_config/main');
    }
  }

  if (pathname === '/api/teacher/credentials' && method === 'POST') {
    const username = cleanStr(body.username, 60);
    const password = cleanStr(body.password, 128);
    if (!username) {
      throw new FirebaseApiError('Багшийн нэвтрэх нэрийг оруулна уу.', 400);
    }
    if (password.length < 6) {
      throw new FirebaseApiError('Нууц үг хамгийн багадаа 6 тэмдэгт байх ёстой.', 400);
    }
    const authEmail = await encodeTeacherAuthEmail(username);
    const newUid = await provisionOrRecoverAuthAccount(
      authEmail,
      password,
      'Энэ нэвтрэх нэр өмнө нь өөр нууц үгтэй бүртгэгдсэн байна. Өөр нэвтрэх нэр ашиглана уу.',
    );

    try {
      const [config, existingAdminSnap, existingUserSnap] = await Promise.all([
        readAppConfig(),
        getDoc(doc(db, 'admins', newUid)),
        getDoc(doc(db, 'users', newUid)),
      ]);
      const batch = writeBatch(db);
      if (!existingAdminSnap.exists()) {
        batch.set(doc(db, 'admins', newUid), {
          uid: newUid,
          email: authEmail,
          createdAt: serverTimestamp(),
        });
      }
      if (existingUserSnap.exists()) {
        batch.update(doc(db, 'users', newUid), {
          fullName: config.teacherName,
          email: authEmail,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(doc(db, 'users', newUid), {
          uid: newUid,
          email: authEmail,
          role: 'teacher',
          fullName: config.teacherName,
          className: '',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      batch.update(doc(db, 'app_config', 'main'), {
        teacherUsername: username,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      return {ok: true, teacherUsername: username} as T;
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `admins/${newUid}`);
    }
  }

  if (pathname === '/api/teacher/seed-demo' && method === 'POST') {
    const pwd = cleanStr(body.defaultStudentPassword, 128);
    if (pwd.length < 4) {
      throw new FirebaseApiError('Жишээ сурагчдын нууц үг хамгийн багадаа 4 тэмдэгт байна.', 400);
    }
    const existingStudents = await getDocs(collection(db, 'students'));
    if (!existingStudents.empty) {
      throw new FirebaseApiError('Ангид сурагчид бүртгэлтэй байна.', 409);
    }

    const passwordHash = await hashPassword(pwd);
    await ensureClassDocExists('8Б', user.uid, 'Үндсэн бүлэг');
    await ensureClassDocExists('8А', user.uid, 'Гүнзгийрүүлсэн');

    const defs: [string, string, string, number][] = [
      ['8B-01', 'Б. Тэмүүлэн', '8Б', 1],
      ['8B-02', 'Э. Номин', '8Б', 2],
      ['8B-03', 'Д. Бат-Оргил', '8Б', 3],
      ['8B-04', 'С. Анужин', '8Б', 4],
      ['8A-01', 'Г. Хүслэн', '8А', 1],
      ['8A-02', 'О. Мөнх-Эрдэнэ', '8А', 2],
    ];

    const provisioned: {
      id: number;
      code: string;
      codeLower: string;
      inviteKey: string;
      fullName: string;
      className: string;
      teamNumber: number;
      studentUid: string;
      authEmail: string;
    }[] = [];

    for (const [code, fullName, className, teamNumber] of defs) {
      const authEmail = await encodeStudentAuthEmail(code);
      const studentUid = await provisionOrRecoverAuthAccount(
        authEmail,
        pwd,
        `"${code}" сурагчийн бүртгэл өмнө нь өөр нууц үгтэй үүссэн байна.`,
      );
      provisioned.push({
        id: allocNumericId(),
        code,
        codeLower: code.toLowerCase(),
        inviteKey: await encodeInviteKey(code),
        fullName,
        className,
        teamNumber,
        studentUid,
        authEmail,
      });
    }

    try {
      const batch = writeBatch(db);
      for (const item of provisioned) {
        batch.set(doc(db, 'students', String(item.id)), {
          id: item.id,
          studentCode: item.code,
          studentCodeLower: item.codeLower,
          inviteKey: item.inviteKey,
          fullName: item.fullName,
          className: item.className,
          teamNumber: item.teamNumber,
          linkedUid: item.studentUid,
          teacherUid: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        batch.set(doc(db, 'student_invites', item.inviteKey), {
          studentId: item.id,
          studentCode: item.code,
          studentCodeLower: item.codeLower,
          inviteKey: item.inviteKey,
          fullName: item.fullName,
          className: item.className,
          passwordHash,
          linkedUid: item.studentUid,
          teacherUid: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        batch.set(doc(db, 'users', item.studentUid), {
          uid: item.studentUid,
          email: item.authEmail,
          role: 'student',
          studentId: item.id,
          studentCode: item.code,
          studentCodeLower: item.codeLower,
          inviteKey: item.inviteKey,
          fullName: item.fullName,
          className: item.className,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        batch.set(doc(db, 'students', String(item.id), 'private', 'ledger'), {
          studentId: item.id,
          attendance: [],
          activityScores: [],
          teacherUid: user.uid,
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      await syncTeamStandings(user.uid, ['8Б', '8А']);
      return (await fetchTeacherSnapshot()) as T;
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'students');
    }
  }

  // Classes CRUD
  if (pathname === '/api/teacher/classes' && method === 'POST') {
    const name = cleanStr(body.name, 40);
    const description = cleanStr(body.description, 200);
    if (!name) throw new FirebaseApiError('Ангийн нэрийг оруулна уу.', 400);
    const existing = await getDocs(collection(db, 'classes'));
    if (existing.docs.some((d) => String(d.data().name).toLowerCase() === name.toLowerCase())) {
      throw new FirebaseApiError('Энэ нэртэй анги бүртгэлтэй байна.', 409);
    }
    const id = allocNumericId();
    try {
      await setDoc(doc(db, 'classes', String(id)), {
        id,
        name,
        description,
        teacherUid: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await syncTeamStandings(user.uid, [name]);
      return {id, name, description, createdAt: new Date().toISOString()} as T;
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `classes/${id}`);
    }
  }

  const clsMatch = pathname.match(/^\/api\/teacher\/classes\/(\d+)$/);
  if (clsMatch && method === 'PATCH') {
    const id = clsMatch[1];
    const newName = cleanStr(body.name, 40);
    const description = cleanStr(body.description, 200);
    if (!newName) throw new FirebaseApiError('Ангийн нэр оруулна уу.', 400);
    const clsRef = doc(db, 'classes', id);
    const clsSnap = await getDoc(clsRef);
    if (!clsSnap.exists()) throw new FirebaseApiError('Анги олдсонгүй.', 404);
    const oldName = String(clsSnap.data().name);

    const allClasses = await getDocs(collection(db, 'classes'));
    if (
      allClasses.docs.some(
        (d) => d.id !== id && String(d.data().name).toLowerCase() === newName.toLowerCase(),
      )
    ) {
      throw new FirebaseApiError('Энэ нэртэй өөр анги бүртгэлтэй байна.', 409);
    }

    try {
      const batch = writeBatch(db);
      batch.update(clsRef, {name: newName, description, updatedAt: serverTimestamp()});
      if (oldName !== newName) {
        const [stSnap, tSnap, wSnap] = await Promise.all([
          getDocs(collection(db, 'students')),
          getDocs(query(collection(db, 'topics'), where('isPublished', '==', true))),
          getDocs(query(collection(db, 'worksheets'), where('isPublished', '==', true))),
        ]);
        for (const d of stSnap.docs) {
          if (d.data().className === oldName) {
            batch.update(d.ref, {className: newName, updatedAt: serverTimestamp()});
            batch.update(doc(db, 'student_invites', String(d.data().inviteKey)), {
              className: newName,
              updatedAt: serverTimestamp(),
            });
          }
        }
        for (const d of tSnap.docs) {
          if (d.data().className === oldName) {
            batch.update(d.ref, {className: newName, updatedAt: serverTimestamp()});
          }
        }
        for (const d of wSnap.docs) {
          if (d.data().className === oldName) {
            batch.update(d.ref, {className: newName, updatedAt: serverTimestamp()});
          }
        }
      }
      await batch.commit();
      if (oldName !== newName) {
        await syncTeamStandings(user.uid, [newName]);
      }
      return {ok: true} as T;
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `classes/${id}`);
    }
  }

  if (clsMatch && method === 'DELETE') {
    const id = clsMatch[1];
    const clsRef = doc(db, 'classes', id);
    const clsSnap = await getDoc(clsRef);
    if (!clsSnap.exists()) throw new FirebaseApiError('Анги олдсонгүй.', 404);
    const clsName = String(clsSnap.data().name);
    const studentsSnap = await getDocs(collection(db, 'students'));
    if (studentsSnap.docs.some((d) => d.data().className === clsName)) {
      throw new FirebaseApiError('Ангид сурагчид бүртгэлтэй байна.', 409);
    }
    try {
      await deleteDoc(clsRef);
      return {ok: true} as T;
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `classes/${id}`);
    }
  }

  // Students CRUD
  if (pathname === '/api/teacher/students' && method === 'POST') {
    const studentCode = cleanStr(body.studentCode, 40);
    const fullName = cleanStr(body.fullName, 100);
    const className = cleanStr(body.className, 40) || '8Б';
    const password = cleanStr(body.password, 128);
    const tn = Number(body.teamNumber);
    const teamNumber = Number.isInteger(tn) && tn >= 1 && tn <= 4 ? tn : null;
    if (!studentCode || !fullName) throw new FirebaseApiError('Мэдээлэл дутуу байна.', 400);
    if (password.length < 4) throw new FirebaseApiError('Нууц үг 4+ тэмдэгт байна.', 400);

    const inviteKey = await encodeInviteKey(studentCode);
    const existingInv = await getDoc(doc(db, 'student_invites', inviteKey));
    if (existingInv.exists()) {
      throw new FirebaseApiError('Энэ нэвтрэх код бүртгэлтэй байна.', 409);
    }

    const authEmail = await encodeStudentAuthEmail(studentCode);
    const studentUid = await provisionOrRecoverAuthAccount(
      authEmail,
      password,
      `"${studentCode}" нэвтрэх код өмнө нь бүртгэлтэй байсан тул өөр код (ж: ${studentCode}-2) ашиглана уу.`,
    );

    await ensureClassDocExists(className, user.uid);
    const id = allocNumericId();
    const codeLower = studentCode.toLowerCase();
    const passwordHash = await hashPassword(password);

    try {
      const batch = writeBatch(db);
      batch.set(doc(db, 'students', String(id)), {
        id,
        studentCode,
        studentCodeLower: codeLower,
        inviteKey,
        fullName,
        className,
        teamNumber,
        linkedUid: studentUid,
        teacherUid: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'student_invites', inviteKey), {
        studentId: id,
        studentCode,
        studentCodeLower: codeLower,
        inviteKey,
        fullName,
        className,
        passwordHash,
        linkedUid: studentUid,
        teacherUid: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'users', studentUid), {
        uid: studentUid,
        email: authEmail,
        role: 'student',
        studentId: id,
        studentCode,
        studentCodeLower: codeLower,
        inviteKey,
        fullName,
        className,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'students', String(id), 'private', 'ledger'), {
        studentId: id,
        attendance: [],
        activityScores: [],
        teacherUid: user.uid,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      await syncTeamStandings(user.uid, [className]);
      return {
        id,
        studentCode,
        fullName,
        className,
        teamNumber,
        createdAt: new Date().toISOString(),
      } as T;
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `students/${id}`);
    }
  }

  if (pathname === '/api/teacher/students/bulk' && method === 'POST') {
    const className = cleanStr(body.className, 40);
    const defaultPassword = cleanStr(body.defaultPassword, 128);
    const items = Array.isArray(body.students) ? body.students : [];
    if (!className || items.length === 0 || items.length > 100) {
      throw new FirebaseApiError('Мэдээлэл дутуу эсвэл хэт олон байна.', 400);
    }

    const prepared: {
      id: number;
      studentCode: string;
      codeLower: string;
      inviteKey: string;
      fullName: string;
      passwordHash: string;
      studentUid: string;
      authEmail: string;
    }[] = [];
    const seenKeys = new Set<string>();

    for (const raw of items as {studentCode?: string; fullName?: string; password?: string}[]) {
      const studentCode = cleanStr(raw.studentCode, 40);
      const fullName = cleanStr(raw.fullName, 100);
      const pwd = cleanStr(raw.password ?? defaultPassword, 128);
      if (!studentCode || !fullName || pwd.length < 4) {
        throw new FirebaseApiError('Сурагч бүрийн код, нэр болон нууц үг бүрэн байх ёстой.', 400);
      }
      const inviteKey = await encodeInviteKey(studentCode);
      if (seenKeys.has(inviteKey)) {
        throw new FirebaseApiError(`"${studentCode}" код давхардаж байна.`, 409);
      }
      seenKeys.add(inviteKey);
      const existingInv = await getDoc(doc(db, 'student_invites', inviteKey));
      if (existingInv.exists()) {
        throw new FirebaseApiError(`"${studentCode}" код бүртгэлтэй байна.`, 409);
      }
      const authEmail = await encodeStudentAuthEmail(studentCode);
      const studentUid = await provisionOrRecoverAuthAccount(
        authEmail,
        pwd,
        `"${studentCode}" код өмнө нь бүртгэлтэй байсан тул өөр код ашиглана уу.`,
      );
      prepared.push({
        id: allocNumericId(),
        studentCode,
        codeLower: studentCode.toLowerCase(),
        inviteKey,
        fullName,
        passwordHash: await hashPassword(pwd),
        studentUid,
        authEmail,
      });
    }

    await ensureClassDocExists(className, user.uid);
    try {
      // Firestore batch limit is 500 writes; 4 writes per student = max 125 students per batch
      const chunkSize = 80;
      for (let i = 0; i < prepared.length; i += chunkSize) {
        const batch = writeBatch(db);
        for (const item of prepared.slice(i, i + chunkSize)) {
          batch.set(doc(db, 'students', String(item.id)), {
            id: item.id,
            studentCode: item.studentCode,
            studentCodeLower: item.codeLower,
            inviteKey: item.inviteKey,
            fullName: item.fullName,
            className,
            teamNumber: null,
            linkedUid: item.studentUid,
            teacherUid: user.uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          batch.set(doc(db, 'student_invites', item.inviteKey), {
            studentId: item.id,
            studentCode: item.studentCode,
            studentCodeLower: item.codeLower,
            inviteKey: item.inviteKey,
            fullName: item.fullName,
            className,
            passwordHash: item.passwordHash,
            linkedUid: item.studentUid,
            teacherUid: user.uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          batch.set(doc(db, 'users', item.studentUid), {
            uid: item.studentUid,
            email: item.authEmail,
            role: 'student',
            studentId: item.id,
            studentCode: item.studentCode,
            studentCodeLower: item.codeLower,
            inviteKey: item.inviteKey,
            fullName: item.fullName,
            className,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          batch.set(doc(db, 'students', String(item.id), 'private', 'ledger'), {
            studentId: item.id,
            attendance: [],
            activityScores: [],
            teacherUid: user.uid,
            updatedAt: serverTimestamp(),
          });
        }
        await batch.commit();
      }
      await syncTeamStandings(user.uid, [className]);
      return {count: prepared.length, className} as T;
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'students/bulk');
    }
  }

  const stPwdMatch = pathname.match(/^\/api\/teacher\/students\/(\d+)\/password$/);
  if (stPwdMatch && method === 'PATCH') {
    const id = stPwdMatch[1];
    const pwd = cleanStr(body.password, 128);
    if (pwd.length < 4) throw new FirebaseApiError('Нууц үг 4+ тэмдэгт байна.', 400);
    const stRef = doc(db, 'students', id);
    const stSnap = await getDoc(stRef);
    if (!stSnap.exists()) throw new FirebaseApiError('Сурагч олдсонгүй.', 404);

    const prev = stSnap.data() as {
      id: number;
      studentCode: string;
      inviteKey: string;
      fullName: string;
      className: string;
      linkedUid?: string;
    };
    const nextCode = cleanStr(body.newStudentCode, 40) || prev.studentCode;
    const isCodeChanged = nextCode.toLowerCase() !== prev.studentCode.toLowerCase();

    if (prev.linkedUid && !isCodeChanged) {
      throw new FirebaseApiError(
        `Энэ сурагч аль хэдийн идэвхтэй бүртгэлтэй байна. Шинэ нууц үг олгохын тулд нэвтрэх кодыг нь бага зэрэг өөрчилж (ж: ${prev.studentCode}-2) хадгална уу, эсвэл сурагч өөрөө нууц үгээ солино.`,
        409,
      );
    }

    const nextInviteKey = await encodeInviteKey(nextCode);
    if (nextInviteKey !== prev.inviteKey) {
      const conflict = await getDoc(doc(db, 'student_invites', nextInviteKey));
      if (conflict.exists()) {
        throw new FirebaseApiError('Энэ нэвтрэх код өөр сурагч дээр бүртгэлтэй байна.', 409);
      }
    }

    const authEmail = await encodeStudentAuthEmail(nextCode);
    const newUid = await provisionOrRecoverAuthAccount(
      authEmail,
      pwd,
      `"${nextCode}" код өмнө нь ашиглагдсан байна. Өөр код (ж: ${prev.studentCode}-2) оруулна уу.`,
    );
    const passwordHash = await hashPassword(pwd);

    try {
      const batch = writeBatch(db);
      batch.update(stRef, {
        studentCode: nextCode,
        studentCodeLower: nextCode.toLowerCase(),
        inviteKey: nextInviteKey,
        linkedUid: newUid,
        updatedAt: serverTimestamp(),
      });
      if (nextInviteKey !== prev.inviteKey) {
        if (prev.inviteKey) batch.delete(doc(db, 'student_invites', prev.inviteKey));
        batch.set(doc(db, 'student_invites', nextInviteKey), {
          studentId: prev.id,
          studentCode: nextCode,
          studentCodeLower: nextCode.toLowerCase(),
          inviteKey: nextInviteKey,
          fullName: prev.fullName,
          className: prev.className,
          passwordHash,
          linkedUid: newUid,
          teacherUid: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.update(doc(db, 'student_invites', prev.inviteKey), {
          passwordHash,
          linkedUid: newUid,
          updatedAt: serverTimestamp(),
        });
      }
      if (prev.linkedUid && prev.linkedUid !== newUid) {
        batch.delete(doc(db, 'users', prev.linkedUid));
      }
      batch.set(doc(db, 'users', newUid), {
        uid: newUid,
        email: authEmail,
        role: 'student',
        studentId: prev.id,
        studentCode: nextCode,
        studentCodeLower: nextCode.toLowerCase(),
        inviteKey: nextInviteKey,
        fullName: prev.fullName,
        className: prev.className,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      return {ok: true, studentCode: nextCode} as T;
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `students/${id}`);
    }
  }

  const stMatch = pathname.match(/^\/api\/teacher\/students\/(\d+)$/);
  if (stMatch && method === 'PATCH') {
    const id = stMatch[1];
    const stRef = doc(db, 'students', id);
    const stSnap = await getDoc(stRef);
    if (!stSnap.exists()) throw new FirebaseApiError('Сурагч олдсонгүй.', 404);
    const prev = stSnap.data() as {
      studentCode: string;
      inviteKey: string;
      fullName: string;
      className: string;
      teamNumber: number | null;
      linkedUid: string;
    };

    const nextCode = cleanStr(body.studentCode, 40) || prev.studentCode;
    const nextName = cleanStr(body.fullName, 100) || prev.fullName;
    const nextClass = cleanStr(body.className, 40) || prev.className;
    let nextTeam = prev.teamNumber ?? null;
    if (Object.prototype.hasOwnProperty.call(body, 'teamNumber')) {
      const tn = Number(body.teamNumber);
      nextTeam = Number.isInteger(tn) && tn >= 1 && tn <= 4 ? tn : null;
    }
    const nextInviteKey = await encodeInviteKey(nextCode);

    if (nextInviteKey !== prev.inviteKey) {
      const conflict = await getDoc(doc(db, 'student_invites', nextInviteKey));
      if (conflict.exists()) {
        throw new FirebaseApiError('Энэ нэвтрэх код өөр сурагч дээр бүртгэлтэй байна.', 409);
      }
    }

    await ensureClassDocExists(nextClass, user.uid);
    try {
      const batch = writeBatch(db);
      batch.update(stRef, {
        studentCode: nextCode,
        studentCodeLower: nextCode.toLowerCase(),
        inviteKey: nextInviteKey,
        fullName: nextName,
        className: nextClass,
        teamNumber: nextTeam,
        updatedAt: serverTimestamp(),
      });

      const prevInvSnap = await getDoc(doc(db, 'student_invites', prev.inviteKey));
      if (nextInviteKey !== prev.inviteKey) {
        const oldHash = prevInvSnap.exists()
          ? String(prevInvSnap.data().passwordHash)
          : await hashPassword('1234');
        batch.delete(doc(db, 'student_invites', prev.inviteKey));
        batch.set(doc(db, 'student_invites', nextInviteKey), {
          studentId: Number(id),
          studentCode: nextCode,
          studentCodeLower: nextCode.toLowerCase(),
          inviteKey: nextInviteKey,
          fullName: nextName,
          className: nextClass,
          passwordHash: oldHash,
          linkedUid: prev.linkedUid || '',
          teacherUid: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else if (prevInvSnap.exists()) {
        batch.update(doc(db, 'student_invites', prev.inviteKey), {
          studentCode: nextCode,
          fullName: nextName,
          className: nextClass,
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      await syncTeamStandings(user.uid, [prev.className, nextClass]);
      return {ok: true} as T;
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `students/${id}`);
    }
  }

  if (stMatch && method === 'DELETE') {
    const idNum = Number(stMatch[1]);
    const stRef = doc(db, 'students', stMatch[1]);
    const stSnap = await getDoc(stRef);
    if (!stSnap.exists()) throw new FirebaseApiError('Сурагч олдсонгүй.', 404);
    const prev = stSnap.data() as {inviteKey: string; className: string; linkedUid?: string};

    try {
      const batch = writeBatch(db);
      batch.delete(stRef);
      batch.delete(doc(db, 'students', stMatch[1], 'private', 'ledger'));
      if (prev.inviteKey) batch.delete(doc(db, 'student_invites', prev.inviteKey));
      if (prev.linkedUid) batch.delete(doc(db, 'users', prev.linkedUid));

      const [hwSnap, exSnap, attSnap, actSnap, wsSubSnap] = await Promise.all([
        getDocs(query(collection(db, 'homework_submissions'), where('studentId', '==', idNum))),
        getDocs(query(collection(db, 'exam_results'), where('studentId', '==', idNum))),
        getDocs(query(collection(db, 'attendance'), where('studentId', '==', idNum))),
        getDocs(query(collection(db, 'activity_scores'), where('studentId', '==', idNum))),
        getDocs(query(collection(db, 'worksheet_submissions'), where('studentId', '==', idNum))),
      ]);
      for (const snap of [hwSnap, exSnap, attSnap, actSnap, wsSubSnap]) {
        for (const d of snap.docs) batch.delete(d.ref);
      }
      await batch.commit();
      await syncTeamStandings(user.uid, [prev.className]);
      return {ok: true} as T;
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `students/${stMatch[1]}`);
    }
  }

  const previewMatch = pathname.match(/^\/api\/teacher\/preview-student\/(\d+)$/);
  if (previewMatch && method === 'POST') {
    const id = previewMatch[1];
    const snap = await getDoc(doc(db, 'students', id));
    if (!snap.exists()) throw new FirebaseApiError('Сурагч олдсонгүй.', 404);
    const st = snap.data() as {id: number; studentCode: string; fullName: string; className: string};
    return {
      token: `preview:${st.id}`,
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
    try {
      const batch = writeBatch(db);
      const affectedClasses: string[] = [];
      for (const item of assignments as {studentId?: number; teamNumber?: number | null}[]) {
        const sid = Number(item?.studentId);
        if (!Number.isInteger(sid) || sid <= 0) continue;
        const stRef = doc(db, 'students', String(sid));
        const stSnap = await getDoc(stRef);
        if (!stSnap.exists()) continue;
        affectedClasses.push(String(stSnap.data().className));
        const tn = Number(item?.teamNumber);
        const teamNumber = Number.isInteger(tn) && tn >= 1 && tn <= 4 ? tn : null;
        batch.update(stRef, {teamNumber, updatedAt: serverTimestamp()});
      }
      await batch.commit();
      await syncTeamStandings(user.uid, affectedClasses);
      return {ok: true} as T;
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, 'students');
    }
  }

  if (pathname === '/api/teacher/team-names' && method === 'PUT') {
    const raw = (body.teamNames ?? {}) as Record<string, unknown>;
    const teamNames = {
      '1': cleanStr(raw['1'], 40) || DEFAULT_TEAM_NAMES[1],
      '2': cleanStr(raw['2'], 40) || DEFAULT_TEAM_NAMES[2],
      '3': cleanStr(raw['3'], 40) || DEFAULT_TEAM_NAMES[3],
      '4': cleanStr(raw['4'], 40) || DEFAULT_TEAM_NAMES[4],
    };
    try {
      await updateDoc(doc(db, 'app_config', 'main'), {
        teamNames,
        updatedAt: serverTimestamp(),
      });
      await syncTeamStandings(user.uid);
      return {teamNames} as T;
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, 'app_config/main');
    }
  }

  // Activity scores
  if (pathname === '/api/teacher/activity-scores' && method === 'POST') {
    const entries = Array.isArray(body.entries) ? body.entries : [];
    if (entries.length === 0 || entries.length > 200) {
      throw new FirebaseApiError('Идэвхийн онооны мэдээлэл хоосон эсвэл хэт их байна.', 400);
    }
    const studentIds: number[] = [];
    const batch = writeBatch(db);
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
        throw new FirebaseApiError('Идэвхийн онооны утга эсвэл огноо буруу байна.', 400);
      }
      const id = allocNumericId();
      studentIds.push(studentId);
      batch.set(doc(db, 'activity_scores', String(id)), {
        id,
        studentId,
        topicId: item.topicId ? Number(item.topicId) : null,
        date,
        points,
        note: cleanStr(item.note ?? '', 250),
        teacherUid: user.uid,
        updatedAt: serverTimestamp(),
      });
    }
    try {
      await batch.commit();
      await syncStudentLedgers(studentIds, user.uid);
      await syncTeamStandings(user.uid);
      return {ok: true} as T;
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'activity_scores');
    }
  }

  const actDelMatch = pathname.match(/^\/api\/teacher\/activity-scores\/(\d+)$/);
  if (actDelMatch && method === 'DELETE') {
    const ref = doc(db, 'activity_scores', actDelMatch[1]);
    const snap = await getDoc(ref);
    if (!snap.exists()) throw new FirebaseApiError('Бичлэг олдсонгүй.', 404);
    const studentId = Number(snap.data().studentId);
    try {
      await deleteDoc(ref);
      await syncStudentLedgers([studentId], user.uid);
      await syncTeamStandings(user.uid);
      return {ok: true} as T;
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `activity_scores/${actDelMatch[1]}`);
    }
  }

  // Topics CRUD
  if (pathname === '/api/teacher/topics' && method === 'POST') {
    const title = cleanStr(body.title, 140);
    if (!title) throw new FirebaseApiError('Сэдвийн нэрийг оруулна уу.', 400);
    const id = allocNumericId();
    const orderIndex = Math.min(Math.max(Math.round(Number(body.orderIndex) || 1), 0), 1000);
    const description = cleanStr(body.description ?? '', 400);
    const quarter = cleanStr(body.quarter, 40) || '1-р улирал';
    const className = cleanStr(body.className ?? '', 40);
    try {
      await setDoc(doc(db, 'topics', String(id)), {
        id,
        orderIndex,
        title,
        description,
        quarter,
        className,
        isPublished: true,
        teacherUid: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return {
        id,
        orderIndex,
        title,
        description,
        quarter,
        className,
        createdAt: new Date().toISOString(),
      } as T;
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `topics/${id}`);
    }
  }

  const topicMatch = pathname.match(/^\/api\/teacher\/topics\/(\d+)$/);
  if (topicMatch && method === 'PATCH') {
    const id = topicMatch[1];
    const title = cleanStr(body.title, 140);
    if (!title) throw new FirebaseApiError('Сэдвийн нэрийг оруулна уу.', 400);
    try {
      await updateDoc(doc(db, 'topics', id), {
        orderIndex: Math.min(Math.max(Math.round(Number(body.orderIndex) || 1), 0), 1000),
        title,
        description: cleanStr(body.description ?? '', 400),
        quarter: cleanStr(body.quarter, 40) || '1-р улирал',
        className: cleanStr(body.className ?? '', 40),
        updatedAt: serverTimestamp(),
      });
      return {ok: true} as T;
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `topics/${id}`);
    }
  }

  if (topicMatch && method === 'DELETE') {
    const idNum = Number(topicMatch[1]);
    try {
      const batch = writeBatch(db);
      batch.delete(doc(db, 'topics', topicMatch[1]));

      const [hwSnap, exSnap, attSnap, actSnap, wsSnap] = await Promise.all([
        getDocs(query(collection(db, 'homeworks'), where('isPublished', '==', true))),
        getDocs(query(collection(db, 'exams'), where('isPublished', '==', true))),
        getDocs(query(collection(db, 'attendance'), where('topicId', '==', idNum))),
        getDocs(query(collection(db, 'activity_scores'), where('topicId', '==', idNum))),
        getDocs(query(collection(db, 'worksheets'), where('isPublished', '==', true))),
      ]);

      for (const hw of hwSnap.docs) {
        if (Number(hw.data().topicId) === idNum) {
          batch.delete(hw.ref);
          const subs = await getDocs(
            query(collection(db, 'homework_submissions'), where('homeworkId', '==', Number(hw.data().id))),
          );
          for (const s of subs.docs) batch.delete(s.ref);
        }
      }
      for (const ex of exSnap.docs) {
        if (Number(ex.data().topicId) === idNum) {
          batch.delete(ex.ref);
          const resSnap = await getDocs(
            query(collection(db, 'exam_results'), where('examId', '==', Number(ex.data().id))),
          );
          for (const r of resSnap.docs) batch.delete(r.ref);
        }
      }
      const affectedStudents: number[] = [];
      for (const a of attSnap.docs) {
        affectedStudents.push(Number(a.data().studentId));
        batch.update(a.ref, {topicId: null, updatedAt: serverTimestamp()});
      }
      for (const a of actSnap.docs) {
        affectedStudents.push(Number(a.data().studentId));
        batch.update(a.ref, {topicId: null, updatedAt: serverTimestamp()});
      }
      for (const w of wsSnap.docs) {
        if (Number(w.data().topicId) === idNum) {
          batch.update(w.ref, {topicId: null, updatedAt: serverTimestamp()});
        }
      }
      await batch.commit();
      await syncStudentLedgers(affectedStudents, user.uid);
      await syncTeamStandings(user.uid);
      return {ok: true} as T;
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `topics/${topicMatch[1]}`);
    }
  }

  // Homeworks CRUD & Submissions
  if (pathname === '/api/teacher/homeworks' && method === 'POST') {
    const id = allocNumericId();
    const hw: Homework = {
      id,
      topicId: Number(body.topicId),
      title: cleanStr(body.title, 160),
      dueDate: cleanStr(body.dueDate, 20),
      maxScore: Math.min(Math.max(Math.round(Number(body.maxScore) || 100), 1), 1000),
    };
    try {
      await setDoc(doc(db, 'homeworks', String(id)), {
        ...hw,
        isPublished: true,
        teacherUid: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return hw as T;
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `homeworks/${id}`);
    }
  }

  const hwMatch = pathname.match(/^\/api\/teacher\/homeworks\/(\d+)$/);
  if (hwMatch && method === 'DELETE') {
    const hwIdNum = Number(hwMatch[1]);
    try {
      const batch = writeBatch(db);
      batch.delete(doc(db, 'homeworks', hwMatch[1]));
      const subs = await getDocs(
        query(collection(db, 'homework_submissions'), where('homeworkId', '==', hwIdNum)),
      );
      for (const s of subs.docs) batch.delete(s.ref);
      await batch.commit();
      await syncTeamStandings(user.uid);
      return {ok: true} as T;
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `homeworks/${hwMatch[1]}`);
    }
  }

  if (pathname === '/api/teacher/homework-submissions' && method === 'PUT') {
    const entries = Array.isArray(body.submissions) ? body.submissions : [];
    if (entries.length === 0 || entries.length > 500) {
      throw new FirebaseApiError('Хадгалах мэдээлэл хоосон эсвэл хэт их байна.', 400);
    }
    try {
      const batch = writeBatch(db);
      for (const item of entries as {
        homeworkId: number;
        studentId: number;
        status: HomeworkStatus;
        score?: number | null;
        note?: string;
      }[]) {
        const homeworkId = Number(item.homeworkId);
        const studentId = Number(item.studentId);
        const docId = `${homeworkId}_${studentId}`;
        const ref = doc(db, 'homework_submissions', docId);
        const existingSnap = await getDoc(ref);
        const score =
          item.score !== null && item.score !== undefined && item.score !== ('' as unknown)
            ? Math.min(Math.max(Math.round(Number(item.score)), 0), 1000)
            : null;
        if (existingSnap.exists()) {
          batch.update(ref, {
            status: item.status,
            score,
            note: cleanStr(item.note ?? '', 250),
            updatedAt: serverTimestamp(),
          });
        } else {
          batch.set(ref, {
            id: allocNumericId(),
            homeworkId,
            studentId,
            status: item.status,
            score,
            note: cleanStr(item.note ?? '', 250),
            teacherUid: user.uid,
            updatedAt: serverTimestamp(),
          });
        }
      }
      await batch.commit();
      await syncTeamStandings(user.uid);
      return {ok: true} as T;
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'homework_submissions');
    }
  }

  // Exams CRUD & Results
  if (pathname === '/api/teacher/exams' && method === 'POST') {
    const id = allocNumericId();
    const exam: Exam = {
      id,
      topicId: Number(body.topicId),
      title: cleanStr(body.title, 160),
      examDate: cleanStr(body.examDate, 20),
      maxScore: Math.min(Math.max(Math.round(Number(body.maxScore) || 100), 1), 1000),
      weight: Number(body.weight) || 1,
    };
    try {
      await setDoc(doc(db, 'exams', String(id)), {
        ...exam,
        classAveragePercent: null,
        isPublished: true,
        teacherUid: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return exam as T;
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `exams/${id}`);
    }
  }

  const examMatch = pathname.match(/^\/api\/teacher\/exams\/(\d+)$/);
  if (examMatch && method === 'DELETE') {
    const exIdNum = Number(examMatch[1]);
    try {
      const batch = writeBatch(db);
      batch.delete(doc(db, 'exams', examMatch[1]));
      const resSnap = await getDocs(
        query(collection(db, 'exam_results'), where('examId', '==', exIdNum)),
      );
      for (const r of resSnap.docs) batch.delete(r.ref);
      await batch.commit();
      return {ok: true} as T;
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `exams/${examMatch[1]}`);
    }
  }

  if (pathname === '/api/teacher/exam-results' && method === 'PUT') {
    const entries = Array.isArray(body.results) ? body.results : [];
    if (entries.length === 0 || entries.length > 500) {
      throw new FirebaseApiError('Хадгалах шалгалтын дүн олдсонгүй.', 400);
    }
    const touchedExamIds = new Set<number>();
    try {
      const batch = writeBatch(db);
      for (const item of entries as {
        examId: number;
        studentId: number;
        score?: number | null;
        note?: string;
      }[]) {
        const examId = Number(item.examId);
        const studentId = Number(item.studentId);
        touchedExamIds.add(examId);
        const docId = `${examId}_${studentId}`;
        const ref = doc(db, 'exam_results', docId);
        const existingSnap = await getDoc(ref);
        if (item.score === null || item.score === undefined || item.score === ('' as unknown)) {
          if (existingSnap.exists()) batch.delete(ref);
          continue;
        }
        const parsedScore = Math.min(Math.max(Math.round(Number(item.score)), 0), 1000);
        if (existingSnap.exists()) {
          batch.update(ref, {
            score: parsedScore,
            note: cleanStr(item.note ?? '', 250),
            updatedAt: serverTimestamp(),
          });
        } else {
          batch.set(ref, {
            id: allocNumericId(),
            examId,
            studentId,
            score: parsedScore,
            note: cleanStr(item.note ?? '', 250),
            teacherUid: user.uid,
            updatedAt: serverTimestamp(),
          });
        }
      }
      await batch.commit();

      for (const exId of touchedExamIds) {
        const [exSnap, resSnap] = await Promise.all([
          getDoc(doc(db, 'exams', String(exId))),
          getDocs(query(collection(db, 'exam_results'), where('examId', '==', exId))),
        ]);
        if (exSnap.exists()) {
          const maxScore = Number(exSnap.data().maxScore) || 100;
          const scores = resSnap.docs.map((d) => Number(d.data().score));
          const classAveragePercent =
            scores.length > 0 && maxScore > 0
              ? Math.round((scores.reduce((a, b) => a + b, 0) / scores.length / maxScore) * 100)
              : null;
          await updateDoc(doc(db, 'exams', String(exId)), {
            classAveragePercent,
            updatedAt: serverTimestamp(),
          });
        }
      }
      return {ok: true} as T;
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'exam_results');
    }
  }

  // Attendance
  if (pathname === '/api/teacher/attendance' && method === 'PUT') {
    const entries = Array.isArray(body.records) ? body.records : [];
    if (entries.length === 0 || entries.length > 500) {
      throw new FirebaseApiError('Ирцийн мэдээлэл буруу байна.', 400);
    }
    const studentIds: number[] = [];
    try {
      const batch = writeBatch(db);
      for (const item of entries as {
        studentId: number;
        date: string;
        topicId?: number | null;
        status: AttendanceStatus;
        note?: string;
      }[]) {
        const studentId = Number(item.studentId);
        const date = cleanStr(item.date, 20);
        studentIds.push(studentId);
        const docId = `${studentId}_${date}`;
        const ref = doc(db, 'attendance', docId);
        const existingSnap = await getDoc(ref);
        if (existingSnap.exists()) {
          batch.update(ref, {
            topicId: item.topicId ? Number(item.topicId) : null,
            status: item.status,
            note: cleanStr(item.note ?? '', 250),
            updatedAt: serverTimestamp(),
          });
        } else {
          batch.set(ref, {
            id: allocNumericId(),
            studentId,
            date,
            topicId: item.topicId ? Number(item.topicId) : null,
            status: item.status,
            note: cleanStr(item.note ?? '', 250),
            teacherUid: user.uid,
            updatedAt: serverTimestamp(),
          });
        }
      }
      await batch.commit();
      await syncStudentLedgers(studentIds, user.uid);
      return {ok: true} as T;
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'attendance');
    }
  }

  // Worksheets CRUD
  if (pathname === '/api/teacher/worksheets' && method === 'POST') {
    const title = cleanStr(body.title, 180);
    if (!title) throw new FirebaseApiError('Ажлын хуудасны нэрийг оруулна уу.', 400);
    const rawProblems = Array.isArray(body.problems) ? body.problems : [];
    if (rawProblems.length === 0 || rawProblems.length > 40) {
      throw new FirebaseApiError('Ажлын хуудсанд 1-ээс 40 хүртэлх бодлого оруулна уу.', 400);
    }

    const wsId = allocNumericId();
    try {
      const batch = writeBatch(db);
      batch.set(doc(db, 'worksheets', String(wsId)), {
        id: wsId,
        topicId: body.topicId ? Number(body.topicId) : null,
        title,
        gradeLevel: cleanStr(body.gradeLevel, 40) || '8-р анги',
        className: cleanStr(body.className ?? '', 40),
        description: cleanStr(body.description ?? '', 400),
        theorySummary: cleanStr(body.theorySummary ?? '', 2000),
        isPublished: true,
        teacherUid: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      rawProblems.forEach((raw, idx) => {
        const p = raw as Record<string, unknown>;
        const numeratorExpr = cleanStr(p?.numeratorExpr, 120);
        const denominatorExpr = cleanStr(p?.denominatorExpr, 120);
        const answerNumerator = cleanStr(p?.answerNumerator, 120);
        const answerDenominator = cleanStr(p?.answerDenominator, 120) || '1';
        if (!numeratorExpr || !denominatorExpr || !answerNumerator) {
          throw new FirebaseApiError(
            `${idx + 1}-р бодлогын хүртвэр, хуваарь болон зөв хариуг бөглөнө үү.`,
            400,
          );
        }
        const pid = allocNumericId();
        batch.set(doc(db, 'worksheet_problems', String(pid)), {
          id: pid,
          worksheetId: wsId,
          orderIndex: idx + 1,
          sectionTitle: cleanStr(p?.sectionTitle, 120) || 'Үндсэн бодлогууд',
          promptText: cleanStr(p?.promptText, 240) || 'Бутархайг хураана уу:',
          numeratorExpr,
          denominatorExpr,
          answerNumerator,
          answerDenominator,
          hint: cleanStr(p?.hint, 400),
          solutionSteps: cleanStr(p?.solutionSteps, 500),
          points: Math.min(Math.max(Math.round(Number(p?.points) || 1), 1), 20),
          isPublished: true,
          teacherUid: user.uid,
        });
      });

      await batch.commit();
      return {id: wsId, title} as T;
    } catch (err) {
      if (err instanceof FirebaseApiError) throw err;
      handleFirestoreError(err, OperationType.CREATE, `worksheets/${wsId}`);
    }
  }

  const wsMatch = pathname.match(/^\/api\/teacher\/worksheets\/(\d+)$/);
  if (wsMatch && method === 'DELETE') {
    const wsIdNum = Number(wsMatch[1]);
    try {
      const batch = writeBatch(db);
      batch.delete(doc(db, 'worksheets', wsMatch[1]));
      const [probSnap, subSnap] = await Promise.all([
        getDocs(query(collection(db, 'worksheet_problems'), where('isPublished', '==', true))),
        getDocs(query(collection(db, 'worksheet_submissions'), where('worksheetId', '==', wsIdNum))),
      ]);
      for (const p of probSnap.docs) {
        if (Number(p.data().worksheetId) === wsIdNum) batch.delete(p.ref);
      }
      for (const s of subSnap.docs) batch.delete(s.ref);
      await batch.commit();
      return {ok: true} as T;
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `worksheets/${wsMatch[1]}`);
    }
  }

  const wsProbMatch = pathname.match(/^\/api\/teacher\/worksheets\/(\d+)\/problems$/);
  if (wsProbMatch && method === 'POST') {
    const worksheetId = Number(wsProbMatch[1]);
    const probsSnap = await getDocs(
      query(collection(db, 'worksheet_problems'), where('isPublished', '==', true)),
    );
    const maxOrder = probsSnap.docs
      .filter((d) => Number(d.data().worksheetId) === worksheetId)
      .reduce((m, d) => Math.max(m, Number(d.data().orderIndex) || 0), 0);

    const pid = allocNumericId();
    try {
      await setDoc(doc(db, 'worksheet_problems', String(pid)), {
        id: pid,
        worksheetId,
        orderIndex: Number(body.orderIndex) || maxOrder + 1,
        sectionTitle: cleanStr(body.sectionTitle ?? '', 120) || 'Нэмэлт бодлого',
        promptText: cleanStr(body.promptText ?? '', 240) || 'Бутархайг хураана уу:',
        numeratorExpr: cleanStr(body.numeratorExpr, 120),
        denominatorExpr: cleanStr(body.denominatorExpr, 120),
        answerNumerator: cleanStr(body.answerNumerator, 120),
        answerDenominator: cleanStr(body.answerDenominator ?? '1', 120) || '1',
        hint: cleanStr(body.hint ?? '', 400),
        solutionSteps: cleanStr(body.solutionSteps ?? '', 500),
        points: Math.min(Math.max(Math.round(Number(body.points) || 1), 1), 20),
        isPublished: true,
        teacherUid: user.uid,
      });
      return {id: pid} as T;
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `worksheet_problems/${pid}`);
    }
  }

  const probDelMatch = pathname.match(/^\/api\/teacher\/worksheet-problems\/(\d+)$/);
  if (probDelMatch && method === 'DELETE') {
    try {
      await deleteDoc(doc(db, 'worksheet_problems', probDelMatch[1]));
      return {ok: true} as T;
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `worksheet_problems/${probDelMatch[1]}`);
    }
  }

  throw new FirebaseApiError('Хүсэлтийн зам олдсонгүй.', 404);
}
