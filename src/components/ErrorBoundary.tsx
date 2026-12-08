import {Component} from 'react';
import type {ErrorInfo, ReactNode} from 'react';
import {AlertCircle} from 'lucide-react';
import firebaseConfig from '../../firebase-applet-config.json';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
  isQuotaError: boolean;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = {
    hasError: false,
    message: '',
    isQuotaError: false,
  };

  static getDerivedStateFromError(error: Error): State {
    const raw = error?.message || 'Системийн алдаа гарлаа.';
    const isQuota = raw.includes('Quota exceeded');
    let friendly = raw;
    try {
      const parsed = JSON.parse(raw) as {error?: string};
      if (parsed && typeof parsed.error === 'string') {
        friendly = parsed.error;
      }
    } catch {
      // keep raw message
    }
    if (isQuota) {
      friendly =
        'Өнөөдрийн үнэгүй Firestore өгөгдлийн сангийн унших/бичих хязгаар дууссан байна. Маргааш дахин шинэчлэгдэх эсвэл Firebase төлбөртэй багц руу шинэчилнэ үү.';
    }
    return {
      hasError: true,
      message: friendly,
      isQuotaError: isQuota,
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Uncaught ErrorBoundary error:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#F7F8FA] flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white border border-slate-200 rounded-xl p-6 text-center space-y-4">
            <AlertCircle className="w-8 h-8 text-rose-600 mx-auto" />
            <h2 className="font-display text-lg font-bold text-slate-900">
              Алдаа гарлаа
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed">{this.state.message}</p>
            {this.state.isQuotaError && (
              <p className="text-xs text-slate-500">
                Төсөл: {firebaseConfig.projectId} / {firebaseConfig.firestoreDatabaseId}
              </p>
            )}
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg cursor-pointer"
            >
              Дахин ачаалах
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
