import React, { Component, type ErrorInfo, type ReactNode } from 'react';
import { getFriendlyFirebaseErrorMessage } from '../lib/firebase';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class FirebaseErrorBoundary extends Component<
  { children: ReactNode },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: getFriendlyFirebaseErrorMessage(
        error,
        'Đã xảy ra sự cố kết nối dữ liệu. Vui lòng thử lại.'
      ),
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('FirebaseErrorBoundary caught:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#F6F8F7] dark:bg-[#111615] text-[#18221E] dark:text-[#EEF3F0] flex items-center justify-center p-6">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#19201E] border border-[#DCE4DF] dark:border-[#2B3632] p-6 text-center space-y-4 shadow-sm">
            <h1 className="font-serif-display text-2xl font-semibold">Không thể tải trang</h1>
            <p className="text-sm text-[#52605A] dark:text-[#9EB0A8] leading-relaxed">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => this.setState({ hasError: false, message: '' })}
              className="px-5 py-2.5 min-h-[44px] rounded-xl bg-[#4C7E6D] hover:bg-[#416E5F] text-white text-sm font-medium transition-colors"
            >
              Thử lại
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
