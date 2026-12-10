import nodemailer from 'nodemailer';
import type SMTPTransport from 'nodemailer/lib/smtp-transport';

export interface EmailServiceStatus {
  configured: boolean;
  provider: 'gmail_smtp' | 'custom_smtp' | 'none';
  host: string;
  port: number;
  secure: boolean;
  maskedSender: string | null;
  hasFrom: boolean;
  missingVars: string[];
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function maskEmail(email: string): string {
  const trimmed = email.trim();
  const at = trimmed.indexOf('@');
  if (at <= 1) return '***';
  const local = trimmed.slice(0, at);
  const domain = trimmed.slice(at);
  return `${local[0]}***${local[local.length - 1]}${domain}`;
}

function getResolvedSmtpSettings() {
  const host = (process.env.SMTP_HOST || '').trim() || 'smtp.gmail.com';
  const rawPort = Number((process.env.SMTP_PORT || '').trim() || '587');
  const port = Number.isFinite(rawPort) && rawPort > 0 ? rawPort : 587;
  const secureEnv = (process.env.SMTP_SECURE || '').trim().toLowerCase();
  const secure = secureEnv ? secureEnv === 'true' : port === 465;
  const user = (process.env.SMTP_USER || '').trim();
  const pass = (process.env.SMTP_PASS || '').trim();
  const rawFrom = (process.env.SMTP_FROM || '').trim();
  const from = rawFrom || (user ? `Góc Riêng <${user}>` : '');

  return { host, port, secure, user, pass, from, hasFrom: Boolean(rawFrom) };
}

function getSmtpConfig(): {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  from: string;
} | null {
  const cfg = getResolvedSmtpSettings();
  if (!cfg.user || !cfg.pass) return null;
  return {
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    user: cfg.user,
    pass: cfg.pass,
    from: cfg.from,
  };
}

export function getEmailServiceStatus(): EmailServiceStatus {
  const resolved = getResolvedSmtpSettings();
  const missingVars: string[] = [];
  if (!resolved.user) missingVars.push('SMTP_USER');
  if (!resolved.pass) missingVars.push('SMTP_PASS');

  if (resolved.user && resolved.pass) {
    const isGmail = resolved.host.toLowerCase().includes('gmail.com');
    return {
      configured: true,
      provider: isGmail ? 'gmail_smtp' : 'custom_smtp',
      host: resolved.host,
      port: resolved.port,
      secure: resolved.secure,
      maskedSender: maskEmail(resolved.user),
      hasFrom: resolved.hasFrom,
      missingVars,
    };
  }

  return {
    configured: false,
    provider: 'none',
    host: resolved.host,
    port: resolved.port,
    secure: resolved.secure,
    maskedSender: null,
    hasFrom: resolved.hasFrom,
    missingVars,
  };
}

function createSmtpTransporter(cfg: NonNullable<ReturnType<typeof getSmtpConfig>>) {
  const options: SMTPTransport.Options = {
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    requireTLS: !cfg.secure && cfg.port === 587,
    auth: {
      user: cfg.user,
      pass: cfg.pass,
    },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
  };
  return nodemailer.createTransport(options);
}

async function sendEmailRaw(params: {
  to: string;
  subject: string;
  text: string;
  html: string;
}): Promise<void> {
  const smtp = getSmtpConfig();
  if (!smtp) {
    throw new Error('SMTP_NOT_CONFIGURED');
  }

  const transporter = createSmtpTransporter(smtp);
  await transporter.sendMail({
    from: smtp.from,
    to: params.to,
    subject: params.subject,
    text: params.text,
    html: params.html,
  });
}

export async function verifyEmailTransport(): Promise<{ ok: boolean; error?: string }> {
  const smtp = getSmtpConfig();
  if (!smtp) {
    return {
      ok: false,
      error: 'Chưa cấu hình SMTP_USER và SMTP_PASS trong biến môi trường máy chủ.',
    };
  }

  try {
    const transporter = createSmtpTransporter(smtp);
    await transporter.verify();
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Không thể xác minh kết nối Gmail SMTP.',
    };
  }
}

export async function sendPasswordResetOtpEmail(params: {
  toEmail: string;
  displayName: string;
  otp: string;
  expiresMinutes?: number;
}): Promise<void> {
  const expiresMinutes = params.expiresMinutes ?? 5;
  const safeName = escapeHtml(params.displayName || 'bạn');
  const safeOtp = escapeHtml(params.otp);
  const subject = 'Mã xác nhận đặt lại mật khẩu – GÓC RIÊNG';

  const text = [
    `Xin chào ${params.displayName || 'bạn'},`,
    '',
    'Chúng tôi nhận được yêu cầu đặt lại mật khẩu cho tài khoản GÓC RIÊNG của bạn.',
    '',
    `Mã xác nhận OTP của bạn là: ${params.otp}`,
    `Thời hạn sử dụng: ${expiresMinutes} phút (chỉ sử dụng được một lần).`,
    '',
    'CẢNH BÁO BẢO MẬT: Tuyệt đối không chia sẻ mã xác nhận này cho bất kỳ ai, kể cả người tự xưng là quản trị viên hay bộ phận hỗ trợ.',
    'Nếu bạn không thực hiện yêu cầu này, hãy bỏ qua email và tài khoản của bạn vẫn an toàn.',
    '',
    'Trân trọng,',
    'GÓC RIÊNG – My Private Space',
  ].join('\n');

  const html = `
    <div style="margin:0;padding:24px;background:#FAF8F3;font-family:'Helvetica Neue',Arial,sans-serif;color:#2F2D2A;">
      <div style="max-width:520px;margin:0 auto;background:#FFFFFF;border:1px solid #E5DED4;border-radius:20px;padding:32px;">
        <p style="margin:0 0 8px;font-size:12px;letter-spacing:1.4px;text-transform:uppercase;color:#8F8174;">
          GÓC RIÊNG · MY PRIVATE SPACE
        </p>
        <h1 style="margin:0 0 16px;font-size:22px;font-weight:600;color:#2F2D2A;">
          Mã xác nhận đặt lại mật khẩu
        </h1>
        <p style="margin:0 0 14px;font-size:14px;line-height:1.6;color:#4A4640;">
          Xin chào <strong>${safeName}</strong>,
        </p>
        <p style="margin:0 0 20px;font-size:14px;line-height:1.6;color:#4A4640;">
          Bạn vừa yêu cầu đặt lại mật khẩu cho tài khoản tại <strong>GÓC RIÊNG</strong>. Vui lòng nhập mã OTP gồm 6 chữ số bên dưới để xác nhận:
        </p>
        <div style="margin:0 0 20px;padding:18px 20px;background:#FAF8F3;border:1px solid #E5DED4;border-radius:14px;text-align:center;">
          <div style="font-family:monospace;font-size:32px;font-weight:700;letter-spacing:8px;color:#5B6E52;">
            ${safeOtp}
          </div>
          <p style="margin:8px 0 0;font-size:12px;color:#666666;">
            Mã có hiệu lực trong <strong>${expiresMinutes} phút</strong> và chỉ dùng <strong>một lần</strong>.
          </p>
        </div>
        <div style="margin:0 0 18px;padding:12px 14px;background:#FDF2F0;border:1px solid #E8C5C0;border-radius:12px;font-size:12px;line-height:1.5;color:#994840;">
          <strong>Lưu ý bảo mật:</strong> Tuyệt đối không chia sẻ mã OTP này cho bất kỳ ai, kể cả người tự xưng là quản trị viên hoặc bộ phận hỗ trợ.
        </div>
        <p style="margin:0;font-size:12px;line-height:1.6;color:#7A746C;">
          Nếu bạn không thực hiện yêu cầu này, bạn có thể yên tâm bỏ qua email này. Mật khẩu hiện tại của bạn sẽ không bị thay đổi.
        </p>
      </div>
    </div>
  `;

  await sendEmailRaw({
    to: params.toEmail,
    subject,
    text,
    html,
  });
}

export async function sendAdminTestEmail(toEmail: string): Promise<void> {
  const subject = 'Kiểm tra cấu hình Gmail SMTP – GÓC RIÊNG';
  const text = [
    'Đây là email kiểm tra từ hệ thống GÓC RIÊNG.',
    'Nếu bạn nhận được thư này, dịch vụ Gmail SMTP cho tính năng khôi phục mật khẩu OTP đã hoạt động bình thường.',
  ].join('\n');
  const html = `
    <div style="padding:24px;background:#FAF8F3;font-family:'Helvetica Neue',Arial,sans-serif;color:#2F2D2A;">
      <div style="max-width:480px;margin:0 auto;background:#FFFFFF;border:1px solid #E5DED4;border-radius:16px;padding:24px;">
        <h2 style="margin:0 0 12px;font-size:18px;color:#5B6E52;">Kết nối Gmail SMTP thành công</h2>
        <p style="margin:0;font-size:14px;line-height:1.6;color:#4A4640;">
          Dịch vụ gửi mã OTP đặt lại mật khẩu của <strong>GÓC RIÊNG</strong> đã sẵn sàng hoạt động thực tế.
        </p>
      </div>
    </div>
  `;

  await sendEmailRaw({
    to: toEmail,
    subject,
    text,
    html,
  });
}
