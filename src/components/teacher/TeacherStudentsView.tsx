import {useMemo, useState} from 'react';
import type {FormEvent} from 'react';
import {
  FolderPlus,
  KeyRound,
  LogIn,
  Pencil,
  Plus,
  Save,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {apiFetch} from '../../lib/api';
import {DEFAULT_TEAM_NAMES, formatMnDate} from '../../lib/progress';
import type {ClassGroup, ClassSettings, Student} from '../../types';

interface TeacherStudentsViewProps {
  token: string;
  classes: ClassGroup[];
  students: Student[];
  teamNames: Record<number, string>;
  selectedClass: string;
  onSelectClass: (cls: string) => void;
  settings: ClassSettings;
  onRefresh: () => Promise<void>;
  onToast: (msg: string, isError?: boolean) => void;
  onOpenSeedModal: () => void;
  onPreviewStudent?: (studentId: number) => Promise<void>;
}

function suggestCodePrefix(className: string): string {
  const cyrillicMap: Record<string, string> = {
    а: 'A',
    б: 'B',
    в: 'V',
    г: 'G',
    д: 'D',
    е: 'E',
    ё: 'E',
    ж: 'J',
    з: 'Z',
    и: 'I',
    й: 'I',
    к: 'K',
    л: 'L',
    м: 'M',
    н: 'N',
    о: 'O',
    ө: 'O',
    п: 'P',
    р: 'R',
    с: 'S',
    т: 'T',
    у: 'U',
    ү: 'U',
    ф: 'F',
    х: 'H',
    ц: 'Ts',
    ч: 'Ch',
    ш: 'Sh',
    э: 'E',
    ю: 'Yu',
    я: 'Ya',
  };
  let out = '';
  for (const ch of className.trim()) {
    const lower = ch.toLowerCase();
    if (cyrillicMap[lower]) out += cyrillicMap[lower];
    else if (/[a-z0-9]/i.test(ch)) out += ch.toUpperCase();
  }
  return out || 'S';
}

export function TeacherStudentsView({
  token,
  classes,
  students,
  teamNames,
  selectedClass,
  onSelectClass,
  settings,
  onRefresh,
  onToast,
  onOpenSeedModal,
  onPreviewStudent,
}: TeacherStudentsViewProps) {
  const defaultTargetClass =
    selectedClass !== 'all' ? selectedClass : classes[0]?.name ?? '10А';

  // Class Modals
  const [showAddClass, setShowAddClass] = useState(false);
  const [classNameInput, setClassNameInput] = useState('');
  const [classDescInput, setClassDescInput] = useState('');

  const [editClassObj, setEditClassObj] = useState<ClassGroup | null>(null);
  const [editClassName, setEditClassName] = useState('');
  const [editClassDesc, setEditClassDesc] = useState('');

  // Single Add Student Modal
  const [showAdd, setShowAdd] = useState(false);
  const [newCode, setNewCode] = useState('');
  const [newName, setNewName] = useState('');
  const [newClass, setNewClass] = useState(defaultTargetClass);
  const [newCustomClass, setNewCustomClass] = useState('');
  const [newTeam, setNewTeam] = useState<string>('');
  const [newPwd, setNewPwd] = useState('');

  // Bulk Add Students Modal
  const [showBulk, setShowBulk] = useState(false);
  const [bulkClass, setBulkClass] = useState(defaultTargetClass);
  const [bulkCustomClass, setBulkCustomClass] = useState('');
  const [bulkPrefix, setBulkPrefix] = useState(suggestCodePrefix(defaultTargetClass));
  const [bulkStartNum, setBulkStartNum] = useState('1');
  const [bulkPassword, setBulkPassword] = useState('');
  const [bulkLines, setBulkLines] = useState('');
  const [bulkSaving, setBulkSaving] = useState(false);

  // Edit Student Modal
  const [editStudent, setEditStudent] = useState<Student | null>(null);
  const [editCode, setEditCode] = useState('');
  const [editName, setEditName] = useState('');
  const [editClass, setEditClass] = useState('');
  const [editTeam, setEditTeam] = useState<string>('');

  // Reset Password Modal
  const [pwdStudent, setPwdStudent] = useState<Student | null>(null);
  const [resetCode, setResetCode] = useState('');
  const [resetPwd, setResetPwd] = useState('');

  // Delete Confirm Modal
  const [deleteTarget, setDeleteTarget] = useState<Student | null>(null);

  // Class Settings
  const [classTitle, setClassTitle] = useState(settings.classTitle);
  const [teacherName, setTeacherName] = useState(settings.teacherName);
  const [savingSettings, setSavingSettings] = useState(false);

  // Teacher Username & Password Setup
  const [credUsername, setCredUsername] = useState(settings.teacherUsername ?? '');
  const [credPassword, setCredPassword] = useState('');
  const [savingCreds, setSavingCreds] = useState(false);

  // Teacher Password Change
  const [curTeacherPwd, setCurTeacherPwd] = useState('');
  const [newTeacherPwd, setNewTeacherPwd] = useState('');
  const [savingTeacherPwd, setSavingTeacherPwd] = useState(false);

  function openSingleAddForClass(clsName: string) {
    const countInClass = students.filter((s) => s.className === clsName).length;
    const prefix = suggestCodePrefix(clsName);
    setNewClass(clsName);
    setNewCustomClass('');
    setNewTeam('');
    setNewCode(`${prefix}-${String(countInClass + 1).padStart(2, '0')}`);
    setNewName('');
    setNewPwd('');
    setShowAdd(true);
  }

  function openBulkAddForClass(clsName: string) {
    const countInClass = students.filter((s) => s.className === clsName).length;
    setBulkClass(clsName);
    setBulkCustomClass('');
    setBulkPrefix(suggestCodePrefix(clsName));
    setBulkStartNum(String(countInClass + 1));
    setBulkPassword('');
    setBulkLines('');
    setShowBulk(true);
  }

  const parsedBulkStudents = useMemo(() => {
    const lines = bulkLines
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    const start = Math.max(1, Number(bulkStartNum) || 1);
    const prefix = bulkPrefix.trim() || 'S';

    return lines.map((line, idx) => {
      // Allow "CODE, Full Name" or "CODE; Full Name" or just "Full Name"
      const match = line.match(/^([A-Za-z0-9_-]{2,20})\s*[,;\t]\s*(.+)$/);
      if (match) {
        return {
          studentCode: match[1].trim(),
          fullName: match[2].trim(),
        };
      }
      const num = String(start + idx).padStart(2, '0');
      return {
        studentCode: `${prefix}-${num}`,
        fullName: line,
      };
    });
  }, [bulkLines, bulkPrefix, bulkStartNum]);

  async function handleCreateClass(e: FormEvent) {
    e.preventDefault();
    try {
      const created = await apiFetch<ClassGroup>('/api/teacher/classes', {
        method: 'POST',
        token,
        body: {name: classNameInput.trim(), description: classDescInput.trim()},
      });
      setShowAddClass(false);
      setClassNameInput('');
      setClassDescInput('');
      await onRefresh();
      onSelectClass(created.name);
      onToast(`${created.name} анги амжилттай үүслээ.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Анги үүсгэхэд алдаа гарлаа.', true);
    }
  }

  async function handleUpdateClass(e: FormEvent) {
    e.preventDefault();
    if (!editClassObj) return;
    try {
      await apiFetch(`/api/teacher/classes/${editClassObj.id}`, {
        method: 'PATCH',
        token,
        body: {name: editClassName.trim(), description: editClassDesc.trim()},
      });
      const renamedTo = editClassName.trim();
      const wasSelected = selectedClass === editClassObj.name;
      setEditClassObj(null);
      await onRefresh();
      if (wasSelected) onSelectClass(renamedTo);
      onToast('Ангийн мэдээлэл шинэчлэгдлээ.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Алдаа гарлаа.', true);
    }
  }

  async function handleDeleteClass(cls: ClassGroup) {
    try {
      await apiFetch(`/api/teacher/classes/${cls.id}`, {method: 'DELETE', token});
      if (selectedClass === cls.name) onSelectClass('all');
      await onRefresh();
      onToast(`${cls.name} анги устгагдлаа.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Устгаж чадсангүй.', true);
    }
  }

  async function handleCreateStudent(e: FormEvent) {
    e.preventDefault();
    const resolvedClass =
      newClass === '__custom__' ? newCustomClass.trim() : newClass.trim();
    if (!resolvedClass) {
      onToast('Ангийн нэрийг оруулна уу.', true);
      return;
    }
    try {
      await apiFetch('/api/teacher/students', {
        method: 'POST',
        token,
        body: {
          studentCode: newCode.trim(),
          fullName: newName.trim(),
          className: resolvedClass,
          teamNumber: newTeam ? Number(newTeam) : null,
          password: newPwd,
        },
      });
      setShowAdd(false);
      setNewCode('');
      setNewName('');
      setNewTeam('');
      setNewPwd('');
      await onRefresh();
      onToast(`${resolvedClass} ангид сурагч бүртгэгдлээ.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Алдаа гарлаа.', true);
    }
  }

  async function handleBulkSubmit(e: FormEvent) {
    e.preventDefault();
    const resolvedClass =
      bulkClass === '__custom__' ? bulkCustomClass.trim() : bulkClass.trim();
    if (!resolvedClass) {
      onToast('Ангийн нэрийг оруулна уу.', true);
      return;
    }
    if (parsedBulkStudents.length === 0) {
      onToast('Хамгийн багадаа 1 сурагчийн нэр оруулна уу.', true);
      return;
    }
    setBulkSaving(true);
    try {
      const res = await apiFetch<{count: number; className: string}>(
        '/api/teacher/students/bulk',
        {
          method: 'POST',
          token,
          body: {
            className: resolvedClass,
            defaultPassword: bulkPassword,
            students: parsedBulkStudents,
          },
        },
      );
      setShowBulk(false);
      setBulkLines('');
      setBulkPassword('');
      await onRefresh();
      onSelectClass(res.className);
      onToast(`${res.className} ангид ${res.count} сурагч амжилттай нэмэгдлээ.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Бүртгэхэд алдаа гарлаа.', true);
    } finally {
      setBulkSaving(false);
    }
  }

  async function handleUpdateStudent(e: FormEvent) {
    e.preventDefault();
    if (!editStudent) return;
    try {
      await apiFetch(`/api/teacher/students/${editStudent.id}`, {
        method: 'PATCH',
        token,
        body: {
          studentCode: editCode.trim(),
          fullName: editName.trim(),
          className: editClass.trim(),
          teamNumber: editTeam ? Number(editTeam) : null,
        },
      });
      setEditStudent(null);
      await onRefresh();
      onToast('Сурагчийн мэдээлэл шинэчлэгдлээ.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Алдаа гарлаа.', true);
    }
  }

  async function handleResetPassword(e: FormEvent) {
    e.preventDefault();
    if (!pwdStudent) return;
    try {
      await apiFetch(`/api/teacher/students/${pwdStudent.id}/password`, {
        method: 'PATCH',
        token,
        body: {
          password: resetPwd,
          newStudentCode: resetCode.trim() || pwdStudent.studentCode,
        },
      });
      setPwdStudent(null);
      setResetCode('');
      setResetPwd('');
      await onRefresh();
      onToast(`${pwdStudent.fullName}-ийн нэвтрэх мэдээлэл шинэчлэгдлээ.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Алдаа гарлаа.', true);
    }
  }

  async function handleDeleteStudent() {
    if (!deleteTarget) return;
    try {
      await apiFetch(`/api/teacher/students/${deleteTarget.id}`, {
        method: 'DELETE',
        token,
      });
      setDeleteTarget(null);
      await onRefresh();
      onToast('Сурагч устгагдлаа.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Устгаж чадсангүй.', true);
    }
  }

  async function handleSaveSettings(e: FormEvent) {
    e.preventDefault();
    setSavingSettings(true);
    try {
      await apiFetch('/api/teacher/settings', {
        method: 'PATCH',
        token,
        body: {classTitle: classTitle.trim(), teacherName: teacherName.trim()},
      });
      await onRefresh();
      onToast('Ерөнхий мэдээлэл хадгалагдлаа.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Алдаа гарлаа.', true);
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleSaveTeacherCreds(e: FormEvent) {
    e.preventDefault();
    setSavingCreds(true);
    try {
      await apiFetch('/api/teacher/credentials', {
        method: 'POST',
        token,
        body: {username: credUsername.trim(), password: credPassword},
      });
      setCredPassword('');
      await onRefresh();
      onToast('Багшийн нэвтрэх нэр, нууц үг амжилттай хадгалагдлаа.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Алдаа гарлаа.', true);
    } finally {
      setSavingCreds(false);
    }
  }

  async function handleChangeTeacherPwd(e: FormEvent) {
    e.preventDefault();
    setSavingTeacherPwd(true);
    try {
      await apiFetch('/api/auth/change-password', {
        method: 'POST',
        token,
        body: {currentPassword: curTeacherPwd, newPassword: newTeacherPwd},
      });
      setCurTeacherPwd('');
      setNewTeacherPwd('');
      onToast('Багшийн нууц үг амжилттай солигдлоо.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Алдаа гарлаа.', true);
    } finally {
      setSavingTeacherPwd(false);
    }
  }

  const displayedClasses =
    selectedClass === 'all'
      ? classes
      : classes.filter((c) => c.name === selectedClass);

  return (
    <div className="space-y-6">
      {/* Classes Directory */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-bold text-slate-900">
              Ангиуд ({classes.length})
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Шинэ анги үүсгээд анги бүрд нэг бүрчлэн эсвэл олноор сурагч бүртгээрэй.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {students.length === 0 && (
              <button
                type="button"
                onClick={onOpenSeedModal}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg whitespace-nowrap cursor-pointer"
              >
                Жишээ анги ачаалах
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowAddClass(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg whitespace-nowrap cursor-pointer"
            >
              <FolderPlus className="w-3.5 h-3.5" />
              <span>Шинэ анги үүсгэх</span>
            </button>
            <button
              type="button"
              onClick={() => openBulkAddForClass(defaultTargetClass)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg whitespace-nowrap cursor-pointer"
            >
              <Users className="w-3.5 h-3.5" />
              <span>Олноор нэмэх</span>
            </button>
            <button
              type="button"
              onClick={() => openSingleAddForClass(defaultTargetClass)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg whitespace-nowrap cursor-pointer"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>Сурагч нэмэх</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 divide-y md:divide-y-0 md:gap-px bg-slate-200">
          {classes.map((cls) => {
            const count = students.filter((s) => s.className === cls.name).length;
            const isSelected = selectedClass === cls.name;
            return (
              <div
                key={cls.id}
                className={`p-5 flex flex-col justify-between gap-4 ${
                  isSelected ? 'bg-blue-50/50' : 'bg-white'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onSelectClass(isSelected ? 'all' : cls.name)}
                        className="font-display text-base font-bold text-slate-900 hover:text-blue-700 cursor-pointer"
                      >
                        {cls.name} анги
                      </button>
                      <span className="text-xs font-mono tabular-nums text-slate-500">
                        · {count} сурагч
                      </span>
                    </div>
                    {cls.description && (
                      <p className="mt-1 text-xs text-slate-500">{cls.description}</p>
                    )}
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      aria-label={`${cls.name} засах`}
                      onClick={() => {
                        setEditClassObj(cls);
                        setEditClassName(cls.name);
                        setEditClassDesc(cls.description);
                      }}
                      className="p-1.5 text-slate-400 hover:text-slate-700 rounded cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    {count === 0 && (
                      <button
                        type="button"
                        aria-label={`${cls.name} устгах`}
                        onClick={() => handleDeleteClass(cls)}
                        className="p-1.5 text-slate-400 hover:text-rose-600 rounded cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => openSingleAddForClass(cls.name)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-md cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Сурагч нэмэх</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openBulkAddForClass(cls.name)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md cursor-pointer"
                  >
                    <Users className="w-3.5 h-3.5" />
                    <span>Олноор нэмэх</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Class-Grouped Student Rosters */}
      <div className="space-y-5">
        {displayedClasses.map((cls) => {
          const classStudents = students.filter((s) => s.className === cls.name);
          return (
            <section
              key={`roster-${cls.id}`}
              className="bg-white border border-slate-200 rounded-xl overflow-hidden"
            >
              <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-display text-base font-bold text-slate-900">
                    {cls.name} ангийн сурагчид ({classStudents.length})
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Сурагч бүр өөрийн нэвтрэх код болон нууц үгээр системд нэвтэрнэ.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => openBulkAddForClass(cls.name)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                  >
                    <Users className="w-3.5 h-3.5" />
                    <span>Олноор нэмэх</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openSingleAddForClass(cls.name)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg cursor-pointer"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>Сурагч нэмэх</span>
                  </button>
                </div>
              </div>

              {classStudents.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-500">
                  {cls.name} ангид одоогоор сурагч бүртгэлгүй байна. Дээрх товчоор сурагч нэмнэ үү.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-sm">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
                        <th className="py-3 px-6">Нэвтрэх код</th>
                        <th className="py-3 px-6">Овог нэр</th>
                        <th className="py-3 px-4">Анги</th>
                        <th className="py-3 px-4">Баг</th>
                        <th className="py-3 px-4">Бүртгэсэн</th>
                        <th className="py-3 px-6 text-right">Үйлдэл</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {classStudents.map((st) => (
                        <tr key={st.id} className="hover:bg-slate-50/50">
                          <td className="py-3 px-6 font-mono text-xs font-semibold text-slate-800">
                            {st.studentCode}
                          </td>
                          <td className="py-3 px-6 font-medium text-slate-900">{st.fullName}</td>
                          <td className="py-3 px-4 text-slate-600">{st.className}</td>
                          <td className="py-3 px-4 text-xs text-slate-600 whitespace-nowrap">
                            {st.teamNumber
                              ? teamNames[st.teamNumber] || DEFAULT_TEAM_NAMES[st.teamNumber]
                              : '—'}
                          </td>
                          <td className="py-3 px-4 font-mono tabular-nums text-xs text-slate-500">
                            {formatMnDate(st.createdAt.slice(0, 10))}
                          </td>
                          <td className="py-3 px-6 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              {onPreviewStudent && (
                                <button
                                  type="button"
                                  onClick={() => onPreviewStudent(st.id)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-emerald-700 hover:bg-emerald-50 rounded-md cursor-pointer"
                                >
                                  <LogIn className="w-3.5 h-3.5" />
                                  <span>Сурагчаар орох</span>
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  setEditStudent(st);
                                  setEditCode(st.studentCode);
                                  setEditName(st.fullName);
                                  setEditClass(st.className);
                                  setEditTeam(st.teamNumber ? String(st.teamNumber) : '');
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md cursor-pointer"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                                <span>Засах</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setPwdStudent(st);
                                  setResetCode(st.studentCode);
                                  setResetPwd('');
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-50 rounded-md cursor-pointer"
                              >
                                <KeyRound className="w-3.5 h-3.5" />
                                <span>Нууц үг</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeleteTarget(st)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-rose-600 hover:bg-rose-50 rounded-md cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          );
        })}
      </div>

      {/* General & Security Settings */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white border border-slate-200 rounded-xl p-6">
          <h3 className="font-display text-base font-bold text-slate-900">
            Системийн ерөнхий мэдээлэл
          </h3>
          <form onSubmit={handleSaveSettings} className="mt-4 space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Гарчиг (Сургууль / Хичээлийн нэр)
              </label>
              <input
                type="text"
                required
                value={classTitle}
                onChange={(e) => setClassTitle(e.target.value)}
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Багшийн нэр
              </label>
              <input
                type="text"
                required
                value={teacherName}
                onChange={(e) => setTeacherName(e.target.value)}
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <button
              type="submit"
              disabled={savingSettings}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-lg cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{savingSettings ? 'Хадгалж байна...' : 'Мэдээлэл хадгалах'}</span>
            </button>
          </form>
        </section>

        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
          <div>
            <h3 className="font-display text-base font-bold text-slate-900">
              Багшийн нэвтрэх нэр, нууц үг
            </h3>
            <p className="mt-1 text-xs text-slate-500">
              {settings.teacherUsername ? (
                <>
                  Тохируулсан нэвтрэх нэр:{' '}
                  <span className="font-mono font-semibold text-slate-800">
                    {settings.teacherUsername}
                  </span>
                </>
              ) : (
                'Нэвтрэх нэр, нууц үг нэмснээр багш Google-ээс гадна шууд нэвтрэх нэрээрээ орж болно.'
              )}
            </p>
            <form onSubmit={handleSaveTeacherCreds} className="mt-4 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Шинэ / нэмэх нэвтрэх нэр
                  </label>
                  <input
                    type="text"
                    required
                    value={credUsername}
                    onChange={(e) => setCredUsername(e.target.value)}
                    placeholder="Ж: bagsh"
                    className="w-full px-3.5 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Нууц үг (6+ тэмдэгт)
                  </label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={credPassword}
                    onChange={(e) => setCredPassword(e.target.value)}
                    placeholder="Хамгийн багадаа 6 тэмдэгт"
                    className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={savingCreds}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-lg cursor-pointer"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>{savingCreds ? 'Хадгалж байна...' : 'Нэвтрэх нэр, нууц үг нэмэх'}</span>
              </button>
            </form>
          </div>

          <div className="pt-5 border-t border-slate-200">
            <h4 className="font-display text-sm font-bold text-slate-900">
              Одоогийн нууц үг солих
            </h4>
            <form onSubmit={handleChangeTeacherPwd} className="mt-3 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Одоогийн нууц үг
                  </label>
                  <input
                    type="password"
                    required
                    value={curTeacherPwd}
                    onChange={(e) => setCurTeacherPwd(e.target.value)}
                    className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Шинэ нууц үг (6+ тэмдэгт)
                  </label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={newTeacherPwd}
                    onChange={(e) => setNewTeacherPwd(e.target.value)}
                    className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={savingTeacherPwd}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-lg cursor-pointer"
              >
                <KeyRound className="w-3.5 h-3.5" />
                <span>{savingTeacherPwd ? 'Шинэчилж байна...' : 'Нууц үг солих'}</span>
              </button>
            </form>
          </div>
        </section>
      </div>

      {/* Create Class Modal */}
      {showAddClass && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-6 shadow-xl">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200">
              <h3 className="font-display font-bold text-slate-900">Шинэ анги үүсгэх</h3>
              <button
                type="button"
                onClick={() => setShowAddClass(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateClass} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Ангийн нэр
                </label>
                <input
                  type="text"
                  required
                  value={classNameInput}
                  onChange={(e) => setClassNameInput(e.target.value)}
                  placeholder="Ж: 10В эсвэл 11А"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Тайлбар (заавал биш)
                </label>
                <input
                  type="text"
                  value={classDescInput}
                  onChange={(e) => setClassDescInput(e.target.value)}
                  placeholder="Ж: Гүнзгийрүүлсэн математикийн бүлэг"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddClass(false)}
                  className="px-4 py-2 text-xs font-medium bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                >
                  Цуцлах
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg cursor-pointer"
                >
                  Үүсгэх
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Class Modal */}
      {editClassObj && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-6 shadow-xl">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200">
              <h3 className="font-display font-bold text-slate-900">Ангийн мэдээлэл засах</h3>
              <button
                type="button"
                onClick={() => setEditClassObj(null)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleUpdateClass} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Ангийн нэр
                </label>
                <input
                  type="text"
                  required
                  value={editClassName}
                  onChange={(e) => setEditClassName(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Тайлбар
                </label>
                <input
                  type="text"
                  value={editClassDesc}
                  onChange={(e) => setEditClassDesc(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditClassObj(null)}
                  className="px-4 py-2 text-xs font-medium bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                >
                  Цуцлах
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg cursor-pointer"
                >
                  Хадгалах
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add Single Student Modal */}
      {showAdd && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-6 shadow-xl">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200">
              <h3 className="font-display font-bold text-slate-900">Шинэ сурагч нэмэх</h3>
              <button
                type="button"
                onClick={() => setShowAdd(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateStudent} className="mt-4 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Анги</label>
                  <select
                    value={newClass}
                    onChange={(e) => {
                      const val = e.target.value;
                      setNewClass(val);
                      if (val !== '__custom__') {
                        const cnt = students.filter((s) => s.className === val).length;
                        setNewCode(`${suggestCodePrefix(val)}-${String(cnt + 1).padStart(2, '0')}`);
                      }
                    }}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {classes.map((c) => (
                      <option key={c.id} value={c.name}>
                        {c.name}
                      </option>
                    ))}
                    <option value="__custom__">+ Шинэ анги бичих</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Нэвтрэх код
                  </label>
                  <input
                    type="text"
                    required
                    value={newCode}
                    onChange={(e) => setNewCode(e.target.value)}
                    placeholder="Ж: 10A-07"
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              {newClass === '__custom__' && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Шинэ ангийн нэр
                  </label>
                  <input
                    type="text"
                    required
                    value={newCustomClass}
                    onChange={(e) => setNewCustomClass(e.target.value)}
                    placeholder="Ж: 11А"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Сурагчийн овог нэр
                </label>
                <input
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Ж: Т. Энхжин"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Баг (заавал биш)
                  </label>
                  <select
                    value={newTeam}
                    onChange={(e) => setNewTeam(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="">Хуваарилаагүй</option>
                    {[1, 2, 3, 4].map((num) => (
                      <option key={num} value={String(num)}>
                        {teamNames[num] || DEFAULT_TEAM_NAMES[num]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Анхны нууц үг (4+ тэмдэгт)
                  </label>
                  <input
                    type="password"
                    required
                    minLength={4}
                    value={newPwd}
                    onChange={(e) => setNewPwd(e.target.value)}
                    placeholder="Сурагчид өгөх нууц үг"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAdd(false)}
                  className="px-4 py-2 text-xs font-medium bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                >
                  Цуцлах
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Бүртгэх</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Bulk Add Students to Class Modal */}
      {showBulk && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-2xl max-h-[90vh] flex flex-col bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <div>
                <h3 className="font-display font-bold text-slate-900">
                  Ангид сурагчид олноор нэмэх
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Мөр бүрд нэг сурагчийн нэр бичихэд нэвтрэх кодыг автоматаар үүсгэнэ.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowBulk(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleBulkSubmit} className="flex-1 overflow-y-auto p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Анги сонгох
                  </label>
                  <select
                    value={bulkClass}
                    onChange={(e) => {
                      const val = e.target.value;
                      setBulkClass(val);
                      if (val !== '__custom__') {
                        const cnt = students.filter((s) => s.className === val).length;
                        setBulkPrefix(suggestCodePrefix(val));
                        setBulkStartNum(String(cnt + 1));
                      }
                    }}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {classes.map((c) => (
                      <option key={c.id} value={c.name}>
                        {c.name}
                      </option>
                    ))}
                    <option value="__custom__">+ Шинэ анги бичих</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Кодын угтвар
                  </label>
                  <input
                    type="text"
                    required
                    value={bulkPrefix}
                    onChange={(e) => setBulkPrefix(e.target.value)}
                    placeholder="Ж: 10B"
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Эхлэх дугаар
                  </label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={bulkStartNum}
                    onChange={(e) => setBulkStartNum(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              {bulkClass === '__custom__' && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Шинэ ангийн нэр
                  </label>
                  <input
                    type="text"
                    required
                    value={bulkCustomClass}
                    onChange={(e) => {
                      setBulkCustomClass(e.target.value);
                      setBulkPrefix(suggestCodePrefix(e.target.value));
                    }}
                    placeholder="Ж: 11Б"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Бүх шинэ сурагчийн анхны нууц үг (4+ тэмдэгт)
                </label>
                <input
                  type="password"
                  required
                  minLength={4}
                  value={bulkPassword}
                  onChange={(e) => setBulkPassword(e.target.value)}
                  placeholder="Жишээ: ангийн сурагчдад өгөх нийтлэг нууц үг"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Сурагчдын нэрс (мөр бүрд нэг сурагч, эсвэл{' '}
                  <span className="font-mono">Код, Нэр</span> хэлбэрээр)
                </label>
                <textarea
                  rows={5}
                  required
                  value={bulkLines}
                  onChange={(e) => setBulkLines(e.target.value)}
                  placeholder={'Б. Марал\nД. Төгөлдөр\nЭ. Саруул'}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-sans"
                />
              </div>

              {parsedBulkStudents.length > 0 && (
                <div className="border border-slate-200 rounded-lg overflow-hidden">
                  <div className="px-4 py-2 bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-600 flex items-center justify-between">
                    <span>Бүртгэх урьдчилсан жагсаалт</span>
                    <span className="font-mono">{parsedBulkStudents.length} сурагч</span>
                  </div>
                  <div className="max-h-40 overflow-y-auto divide-y divide-slate-100">
                    {parsedBulkStudents.map((item, idx) => (
                      <div
                        key={idx}
                        className="px-4 py-2 flex items-center justify-between text-xs"
                      >
                        <span className="font-mono font-semibold text-blue-800">
                          {item.studentCode}
                        </span>
                        <span className="text-slate-900 font-medium">{item.fullName}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setShowBulk(false)}
                  className="px-4 py-2 text-xs font-medium bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                >
                  Цуцлах
                </button>
                <button
                  type="submit"
                  disabled={bulkSaving || parsedBulkStudents.length === 0}
                  className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-lg cursor-pointer"
                >
                  {bulkSaving
                    ? 'Бүртгэж байна...'
                    : `${parsedBulkStudents.length} сурагч бүртгэх`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Student Modal */}
      {editStudent && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-6 shadow-xl">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200">
              <h3 className="font-display font-bold text-slate-900">Сурагчийн мэдээлэл засах</h3>
              <button
                type="button"
                onClick={() => setEditStudent(null)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleUpdateStudent} className="mt-4 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Нэвтрэх код
                  </label>
                  <input
                    type="text"
                    required
                    value={editCode}
                    onChange={(e) => setEditCode(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Анги</label>
                  <input
                    type="text"
                    required
                    list="class-list-options"
                    value={editClass}
                    onChange={(e) => setEditClass(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                  <datalist id="class-list-options">
                    {classes.map((c) => (
                      <option key={c.id} value={c.name} />
                    ))}
                  </datalist>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Овог нэр
                  </label>
                  <input
                    type="text"
                    required
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Баг</label>
                  <select
                    value={editTeam}
                    onChange={(e) => setEditTeam(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="">Хуваарилаагүй</option>
                    {[1, 2, 3, 4].map((num) => (
                      <option key={num} value={String(num)}>
                        {teamNames[num] || DEFAULT_TEAM_NAMES[num]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditStudent(null)}
                  className="px-4 py-2 text-xs font-medium bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                >
                  Цуцлах
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg cursor-pointer"
                >
                  Хадгалах
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Reset Student Password Modal */}
      {pwdStudent && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm bg-white border border-slate-200 rounded-xl p-6 shadow-xl">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200">
              <h3 className="font-display font-bold text-slate-900">
                Нууц үг шинэчлэх · {pwdStudent.fullName}
              </h3>
              <button
                type="button"
                onClick={() => setPwdStudent(null)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleResetPassword} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Нэвтрэх нэр / код
                </label>
                <input
                  type="text"
                  required
                  value={resetCode}
                  onChange={(e) => setResetCode(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                />
                <p className="mt-1 text-[11px] text-slate-500">
                  Шинэ нууц үг олгох бол нэвтрэх кодыг бага зэрэг өөрчилж (ж:{' '}
                  {pwdStudent.studentCode}-2) хадгална уу.
                </p>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Шинэ нууц үг (4+ тэмдэгт)
                </label>
                <input
                  type="password"
                  required
                  minLength={4}
                  value={resetPwd}
                  onChange={(e) => setResetPwd(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPwdStudent(null)}
                  className="px-4 py-2 text-xs font-medium bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                >
                  Цуцлах
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg cursor-pointer"
                >
                  Шинэчлэх
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Student Confirmation Modal */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm bg-white border border-slate-200 rounded-xl p-6 shadow-xl">
            <h3 className="font-display font-bold text-slate-900">Сурагчийг устгах уу?</h3>
            <p className="mt-2 text-sm text-slate-600">
              <strong>{deleteTarget.fullName}</strong> ({deleteTarget.studentCode})-ийн бүх
              даалгавар, шалгалтын дүн болон ирцийн бүртгэл хамт устана.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 text-xs font-medium bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
              >
                Болих
              </button>
              <button
                type="button"
                onClick={handleDeleteStudent}
                className="px-4 py-2 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-lg cursor-pointer"
              >
                Устгах
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
