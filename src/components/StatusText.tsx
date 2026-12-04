import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  MinusCircle,
  XCircle,
} from 'lucide-react';
import {ATTENDANCE_STATUS_META, HOMEWORK_STATUS_META} from '../lib/progress';
import type {AttendanceStatus, HomeworkStatus} from '../types';

export function HomeworkStatusDisplay({status}: {status: HomeworkStatus | null}) {
  if (!status) {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400">
        <MinusCircle className="w-3.5 h-3.5 shrink-0" />
        <span>Үнэлээгүй</span>
      </span>
    );
  }
  const meta = HOMEWORK_STATUS_META[status];
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-medium ${meta.textColor}`}>
      {status === 'completed' && <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />}
      {status === 'partial' && <Clock className="w-3.5 h-3.5 shrink-0" />}
      {status === 'missing' && <XCircle className="w-3.5 h-3.5 shrink-0" />}
      {status === 'excused' && <MinusCircle className="w-3.5 h-3.5 shrink-0" />}
      <span>{meta.label}</span>
    </span>
  );
}

export function AttendanceStatusDisplay({status}: {status: AttendanceStatus}) {
  const meta = ATTENDANCE_STATUS_META[status];
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-medium ${meta.textColor}`}>
      {status === 'present' && <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />}
      {status === 'late' && <Clock className="w-3.5 h-3.5 shrink-0" />}
      {status === 'absent' && <XCircle className="w-3.5 h-3.5 shrink-0" />}
      {status === 'excused' && <MinusCircle className="w-3.5 h-3.5 shrink-0" />}
      <span>{meta.label}</span>
    </span>
  );
}

export function StandingDisplay({
  standing,
  label,
}: {
  standing: 'good' | 'attention' | 'risk' | 'none';
  label: string;
}) {
  if (standing === 'good') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
        <span>{label}</span>
      </span>
    );
  }
  if (standing === 'attention') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700">
        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
        <span>{label}</span>
      </span>
    );
  }
  if (standing === 'risk') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-rose-700">
        <XCircle className="w-3.5 h-3.5 shrink-0" />
        <span>{label}</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400">
      <MinusCircle className="w-3.5 h-3.5 shrink-0" />
      <span>{label}</span>
    </span>
  );
}
