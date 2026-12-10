import React, { useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ExternalLink,
  ShieldCheck,
} from 'lucide-react';
import { useApp } from '../contexts/AppContext';

export function ForgotPasswordPage() {
  const { navigate, loginWithGoogle, showToast, branding } = useApp();
  const [signingIn, setSigningIn] = useState(false);

  const handleGoogleLogin = async () => {
    setSigningIn(true);
    try {
      await loginWithGoogle();
      navigate('home');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Không thể đăng nhập bằng Google.',
        'error'
      );
    } finally {
      setSigningIn(false);
    }
  };

  return (
    <div className="max-w-xl mx-auto py-4 sm:py-8">
      <div className="mb-5 flex items-center justify-between gap-4">
        <button
          type="button"
          onClick={() => navigate('home')}
          className="inline-flex items-center gap-2 text-sm text-[#52605A] dark:text-[#9EB0A8] hover:text-[#18221E] dark:hover:text-[#EEF3F0] py-2 min-h-[44px] transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Quay lại trang chủ</span>
        </button>

        <span className="text-xs text-[#6E7D76] dark:text-[#9EB0A8]">Hỗ trợ truy cập tài khoản</span>
      </div>

      <section className="site-paper-sheet rounded-2xl border p-6 sm:p-9 shadow-sm space-y-6">
        <div className="flex items-center gap-2 text-xs font-medium text-[#1B7A5E] dark:text-[#34B88E]">
          <ShieldCheck className="w-4 h-4 shrink-0" />
          <span>{branding.siteName} · Bảo mật Google</span>
        </div>

        <div className="space-y-2">
          <h1 className="font-serif-display text-2xl sm:text-3xl font-semibold text-[#18221E] dark:text-[#EEF3F0]">
            Khôi phục quyền truy cập tài khoản
          </h1>
          <p className="text-sm leading-relaxed text-[#52605A] dark:text-[#9EB0A8]">
            {branding.siteName} hiện sử dụng xác thực trực tiếp qua <strong>tài khoản Google</strong>{' '}
            để bảo mật và đồng bộ dữ liệu thống nhất giữa mọi thiết bị. Bạn không cần nhớ mật khẩu
            riêng của website.
          </p>
        </div>

        <div className="rounded-2xl bg-[#F6F8F7] dark:bg-[#111615] border site-hairline p-4 space-y-2.5 text-xs leading-relaxed text-[#52605A] dark:text-[#9EB0A8]">
          <p className="font-semibold text-[#18221E] dark:text-[#EEF3F0]">
            Hướng dẫn nhanh khi không đăng nhập được:
          </p>
          <p>
            1. Nhấn nút <strong>Đăng nhập bằng Google</strong> bên dưới và chọn đúng địa chỉ Gmail
            bạn đã dùng trước đây (hoặc Gmail Quản trị viên).
          </p>
          <p>
            2. Nếu bạn quên mật khẩu Gmail của chính mình, hãy khôi phục trực tiếp tại trang bảo mật
            chính thức của Google trước khi quay lại đăng nhập.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row gap-3">
          <button
            type="button"
            disabled={signingIn}
            onClick={handleGoogleLogin}
            className="flex-1 py-3 px-5 min-h-[46px] rounded-xl site-btn-primary text-sm font-medium inline-flex items-center justify-center gap-2 transition-all active:scale-[0.98] disabled:opacity-60"
          >
            <span>{signingIn ? 'Đang mở Google...' : 'Đăng nhập bằng Google ngay'}</span>
            <ArrowRight className="w-4 h-4" />
          </button>

          <a
            href="https://accounts.google.com/signin/recovery"
            target="_blank"
            rel="noopener noreferrer"
            className="py-3 px-5 min-h-[46px] rounded-xl border site-hairline text-sm font-medium text-[#18221E] dark:text-[#EEF3F0] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] inline-flex items-center justify-center gap-2 transition-colors"
          >
            <span>Khôi phục tài khoản Google</span>
            <ExternalLink className="w-4 h-4" />
          </a>
        </div>
      </section>
    </div>
  );
}
