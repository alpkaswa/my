import crypto from 'crypto';
import { Router, type Request, type Response } from 'express';
import { db } from '../db.ts';
import {
  checkRateLimit,
  clearSessionCookie,
  deleteAllUserSessions,
  hashOtpCode,
  hashPassword,
  hashToken,
  verifyOtpCode,
} from '../auth.ts';
import { getEmailServiceStatus, sendPasswordResetOtpEmail } from '../mailer.ts';

export const passwordResetRouter = Router();

const OTP_TTL_MS = 5 * 60 * 1000;
const RESEND_COOLDOWN_MS = 60 * 1000;
const RESET_TOKEN_TTL_MS = 10 * 60 * 1000;
const MAX_OTP_ATTEMPTS = 5;

const GENERIC_OTP_SENT_MESSAGE =
  'Nếu địa chỉ email này đã được đăng ký tại Góc Riêng, mã xác nhận OTP gồm 6 chữ số đã được gửi tới hộp thư của bạn (có hiệu lực trong 5 phút).';

interface OtpRow {
  id: string;
  user_id: string;
  email: string;
  otp_hash: string;
  otp_salt: string;
  attempts: number;
  max_attempts: number;
  expires_at: string;
  used_at: string | null;
  reset_token_hash: string | null;
  reset_token_expires_at: string | null;
  reset_completed_at: string | null;
  request_ip: string;
  created_at: string;
}

function getClientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim().slice(0, 64);
  }
  return (req.ip || req.socket.remoteAddress || 'unknown').toString().slice(0, 64);
}

function isValidEmail(email: string): boolean {
  return Boolean(email && email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email));
}

function logPasswordResetEvent(params: {
  email: string;
  userId?: string | null;
  eventType:
    | 'otp_requested'
    | 'otp_sent'
    | 'otp_send_failed'
    | 'otp_rate_limited'
    | 'otp_verified'
    | 'otp_failed'
    | 'otp_locked'
    | 'password_reset_success';
  ipAddress: string;
  detail?: string;
}): void {
  db.prepare(
    `INSERT INTO password_reset_logs (id, email, user_id, event_type, ip_address, detail, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(
    crypto.randomUUID(),
    params.email,
    params.userId ?? null,
    params.eventType,
    params.ipAddress,
    (params.detail || '').slice(0, 240),
    new Date().toISOString()
  );
}

export function validatePasswordStrength(password: string): {
  valid: boolean;
  error?: string;
} {
  if (password.length < 8 || password.length > 128) {
    return { valid: false, error: 'Mật khẩu mới cần có từ 8 đến 128 ký tự.' };
  }
  const hasLetter = /[A-Za-zÀ-ỹ]/.test(password);
  const hasDigit = /\d/.test(password);
  if (!hasLetter || !hasDigit) {
    return { valid: false, error: 'Mật khẩu mới cần bao gồm cả chữ cái và chữ số.' };
  }
  return { valid: true };
}

passwordResetRouter.get('/password-reset-status', (_req: Request, res: Response) => {
  const status = getEmailServiceStatus();
  res.json({
    emailConfigured: status.configured,
    provider: status.provider,
  });
});

passwordResetRouter.post('/forgot-password', async (req: Request, res: Response) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const clientIp = getClientIp(req);

  if (!isValidEmail(email)) {
    res.status(400).json({ error: 'Vui lòng nhập địa chỉ Gmail / email hợp lệ.' });
    return;
  }

  const mailStatus = getEmailServiceStatus();
  if (!mailStatus.configured) {
    logPasswordResetEvent({
      email,
      eventType: 'otp_send_failed',
      ipAddress: clientIp,
      detail: 'Email transport is not configured on server',
    });
    res.status(503).json({
      error:
        'Hệ thống gửi email chưa được cấu hình trên máy chủ (thiếu SMTP_USER / SMTP_PASS). Vui lòng liên hệ quản trị viên để cấu hình Gmail SMTP.',
      emailConfigured: false,
    });
    return;
  }

  // Anti-spam rate limiting by IP and by email
  if (!checkRateLimit(`pwd_reset_ip:${clientIp}`, 12, 15 * 60 * 1000)) {
    logPasswordResetEvent({
      email,
      eventType: 'otp_rate_limited',
      ipAddress: clientIp,
      detail: 'IP burst rate limit exceeded',
    });
    res.status(429).json({
      error: 'Bạn đã gửi quá nhiều yêu cầu từ thiết bị này. Vui lòng thử lại sau vài phút.',
      retryAfterSeconds: 300,
    });
    return;
  }

  if (!checkRateLimit(`pwd_reset_email:${email}`, 6, 60 * 60 * 1000)) {
    logPasswordResetEvent({
      email,
      eventType: 'otp_rate_limited',
      ipAddress: clientIp,
      detail: 'Email hourly rate limit exceeded',
    });
    res.status(429).json({
      error: 'Địa chỉ email này đã đạt giới hạn gửi mã OTP trong giờ. Vui lòng thử lại sau.',
      retryAfterSeconds: 600,
    });
    return;
  }

  // Uniform 60-second resend cooldown for both registered & unregistered emails
  const nowMs = Date.now();
  const cooldownRow = db
    .prepare('SELECT last_requested_at FROM password_reset_cooldowns WHERE email = ?')
    .get(email) as { last_requested_at: string } | undefined;

  if (cooldownRow) {
    const elapsedMs = nowMs - new Date(cooldownRow.last_requested_at).getTime();
    if (elapsedMs >= 0 && elapsedMs < RESEND_COOLDOWN_MS) {
      const retryAfterSeconds = Math.max(1, Math.ceil((RESEND_COOLDOWN_MS - elapsedMs) / 1000));
      res.status(429).json({
        error: `Vui lòng chờ ${retryAfterSeconds} giây trước khi gửi lại mã OTP mới.`,
        retryAfterSeconds,
      });
      return;
    }
  }

  const nowIso = new Date(nowMs).toISOString();
  db.prepare(
    'INSERT OR REPLACE INTO password_reset_cooldowns (email, last_requested_at) VALUES (?, ?)'
  ).run(email, nowIso);

  const user = db
    .prepare('SELECT id, display_name, status FROM users WHERE LOWER(TRIM(email)) = ?')
    .get(email) as { id: string; display_name: string; status: string } | undefined;

  logPasswordResetEvent({
    email,
    userId: user?.id ?? null,
    eventType: 'otp_requested',
    ipAddress: clientIp,
    detail: 'Password reset OTP requested',
  });

  if (!user || user.status === 'locked') {
    // Perform equivalent hashing work to avoid timing differences and never reveal account existence
    hashOtpCode(email, '000000');
    res.json({
      ok: true,
      cooldownSeconds: 60,
      expiresInSeconds: 300,
      message: GENERIC_OTP_SENT_MESSAGE,
    });
    return;
  }

  const otp = String(crypto.randomInt(100000, 1000000));
  const { salt, hash } = hashOtpCode(email, otp);
  const expiresAt = new Date(nowMs + OTP_TTL_MS).toISOString();
  const otpId = crypto.randomUUID();

  try {
    await sendPasswordResetOtpEmail({
      toEmail: email,
      displayName: user.display_name,
      otp,
      expiresMinutes: 5,
    });
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'SMTP send failure';
    logPasswordResetEvent({
      email,
      userId: user.id,
      eventType: 'otp_send_failed',
      ipAddress: clientIp,
      detail: errMsg.slice(0, 180),
    });
    // Reset cooldown so user is not blocked for 60s when transport fails transiently
    db.prepare('DELETE FROM password_reset_cooldowns WHERE email = ?').run(email);
    res.status(502).json({
      error:
        'Không thể gửi email OTP qua máy chủ thư lúc này. Vui lòng kiểm tra cấu hình SMTP hoặc thử lại sau.',
    });
    return;
  }

  // Invalidate previous active OTPs for this email and store only the salted hash of the new OTP
  const storeOtpTx = db.transaction(() => {
    db.prepare(
      `UPDATE password_reset_otps
       SET used_at = COALESCE(used_at, ?), reset_token_hash = NULL
       WHERE email = ? AND used_at IS NULL`
    ).run(nowIso, email);

    db.prepare(
      `INSERT INTO password_reset_otps
        (id, user_id, email, otp_hash, otp_salt, attempts, max_attempts, expires_at, request_ip, created_at)
       VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, ?)`
    ).run(otpId, user.id, email, hash, salt, MAX_OTP_ATTEMPTS, expiresAt, clientIp, nowIso);
  });
  storeOtpTx();

  logPasswordResetEvent({
    email,
    userId: user.id,
    eventType: 'otp_sent',
    ipAddress: clientIp,
    detail: '6-digit OTP email sent (expires in 5m)',
  });

  res.json({
    ok: true,
    cooldownSeconds: 60,
    expiresInSeconds: 300,
    message: GENERIC_OTP_SENT_MESSAGE,
  });
});

passwordResetRouter.post('/verify-reset-otp', (req: Request, res: Response) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const otp = typeof req.body?.otp === 'string' ? req.body.otp.trim() : '';
  const clientIp = getClientIp(req);

  if (!checkRateLimit(`pwd_verify_ip:${clientIp}`, 25, 15 * 60 * 1000)) {
    res.status(429).json({
      error: 'Bạn đã thử xác thực quá nhiều lần. Vui lòng đợi vài phút rồi thử lại.',
    });
    return;
  }

  if (!isValidEmail(email)) {
    res.status(400).json({ error: 'Địa chỉ email không hợp lệ.' });
    return;
  }

  if (!/^\d{6}$/.test(otp)) {
    res.status(400).json({ error: 'Vui lòng nhập đầy đủ mã OTP gồm 6 chữ số.' });
    return;
  }

  const row = db
    .prepare('SELECT * FROM password_reset_otps WHERE email = ? ORDER BY created_at DESC LIMIT 1')
    .get(email) as OtpRow | undefined;

  if (!row) {
    // Timing equalization
    verifyOtpCode(email, otp, '00000000000000000000000000000000', '0'.repeat(64));
    res.status(400).json({ error: 'Mã OTP không chính xác hoặc đã hết hạn.' });
    return;
  }

  if (row.used_at || row.reset_completed_at) {
    res.status(400).json({
      error: 'Mã OTP này đã được sử dụng hoặc không còn hiệu lực. Vui lòng yêu cầu mã mới.',
    });
    return;
  }

  if (new Date(row.expires_at).getTime() <= Date.now()) {
    res.status(400).json({
      error: 'Mã OTP đã hết hạn (quá 5 phút). Vui lòng nhấn gửi lại mã mới.',
    });
    return;
  }

  if (row.attempts >= row.max_attempts) {
    res.status(429).json({
      error: 'Bạn đã nhập sai quá 5 lần cho phép. Vui lòng yêu cầu mã OTP mới.',
      locked: true,
      remainingAttempts: 0,
    });
    return;
  }

  const isValid = verifyOtpCode(email, otp, row.otp_salt, row.otp_hash);
  if (!isValid) {
    const nextAttempts = row.attempts + 1;
    const remaining = Math.max(0, row.max_attempts - nextAttempts);
    db.prepare('UPDATE password_reset_otps SET attempts = ? WHERE id = ?').run(nextAttempts, row.id);

    if (remaining === 0) {
      db.prepare('UPDATE password_reset_otps SET used_at = ? WHERE id = ? AND used_at IS NULL').run(
        new Date().toISOString(),
        row.id
      );
      logPasswordResetEvent({
        email,
        userId: row.user_id,
        eventType: 'otp_locked',
        ipAddress: clientIp,
        detail: 'OTP invalidated after 5 failed verification attempts',
      });
      res.status(429).json({
        error:
          'Bạn đã nhập sai quá 5 lần cho phép. Mã OTP hiện tại đã bị vô hiệu hóa, vui lòng gửi lại mã mới.',
        locked: true,
        remainingAttempts: 0,
      });
      return;
    }

    logPasswordResetEvent({
      email,
      userId: row.user_id,
      eventType: 'otp_failed',
      ipAddress: clientIp,
      detail: `Failed attempt ${nextAttempts}/${row.max_attempts}`,
    });
    res.status(400).json({
      error: `Mã OTP chưa chính xác. Bạn còn ${remaining} lần thử.`,
      remainingAttempts: remaining,
    });
    return;
  }

  const resetToken = crypto.randomBytes(32).toString('hex');
  const resetTokenHash = hashToken(resetToken);
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const resetExpiresAt = new Date(nowMs + RESET_TOKEN_TTL_MS).toISOString();

  const updateRes = db
    .prepare(
      `UPDATE password_reset_otps
       SET used_at = ?, reset_token_hash = ?, reset_token_expires_at = ?
       WHERE id = ? AND used_at IS NULL AND attempts < max_attempts`
    )
    .run(nowIso, resetTokenHash, resetExpiresAt, row.id);

  if (updateRes.changes === 0) {
    res.status(400).json({
      error: 'Mã OTP này đã được sử dụng. Vui lòng yêu cầu mã mới.',
    });
    return;
  }

  logPasswordResetEvent({
    email,
    userId: row.user_id,
    eventType: 'otp_verified',
    ipAddress: clientIp,
    detail: 'OTP verified; one-time reset token issued',
  });

  res.json({
    ok: true,
    resetToken,
    expiresInSeconds: Math.floor(RESET_TOKEN_TTL_MS / 1000),
    message: 'Xác thực OTP thành công. Vui lòng đặt mật khẩu mới.',
  });
});

passwordResetRouter.post('/reset-password', (req: Request, res: Response) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const resetToken = typeof req.body?.resetToken === 'string' ? req.body.resetToken.trim() : '';
  const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
  const confirmPassword =
    typeof req.body?.confirmPassword === 'string' ? req.body.confirmPassword : '';
  const clientIp = getClientIp(req);

  if (!checkRateLimit(`pwd_reset_submit_ip:${clientIp}`, 15, 15 * 60 * 1000)) {
    res.status(429).json({
      error: 'Quá nhiều yêu cầu đặt lại mật khẩu. Vui lòng thử lại sau ít phút.',
    });
    return;
  }

  if (!isValidEmail(email) || !/^[a-f0-9]{64}$/i.test(resetToken)) {
    res.status(400).json({
      error: 'Phiên đặt lại mật khẩu không hợp lệ hoặc đã hết hạn.',
    });
    return;
  }

  if (newPassword !== confirmPassword) {
    res.status(400).json({ error: 'Hai mật khẩu mới chưa trùng khớp.' });
    return;
  }

  const strength = validatePasswordStrength(newPassword);
  if (!strength.valid) {
    res.status(400).json({ error: strength.error });
    return;
  }

  const tokenHash = hashToken(resetToken);
  const row = db
    .prepare(
      `SELECT * FROM password_reset_otps
       WHERE email = ? AND reset_token_hash = ? AND reset_completed_at IS NULL
       LIMIT 1`
    )
    .get(email, tokenHash) as OtpRow | undefined;

  if (!row || !row.reset_token_expires_at) {
    res.status(400).json({
      error: 'Phiên đặt lại mật khẩu không hợp lệ hoặc đã được sử dụng.',
    });
    return;
  }

  if (new Date(row.reset_token_expires_at).getTime() <= Date.now()) {
    res.status(400).json({
      error: 'Phiên đặt lại mật khẩu đã hết hạn. Vui lòng thực hiện lại.',
    });
    return;
  }

  const user = db
    .prepare('SELECT id, status FROM users WHERE id = ? AND LOWER(TRIM(email)) = ?')
    .get(row.user_id, email) as { id: string; status: string } | undefined;

  if (!user || user.status === 'locked') {
    res.status(400).json({ error: 'Không thể cập nhật mật khẩu cho tài khoản này.' });
    return;
  }

  const nowIso = new Date().toISOString();
  const nextPasswordHash = hashPassword(newPassword);

  const tx = db.transaction(() => {
    const claim = db
      .prepare(
        `UPDATE password_reset_otps
         SET reset_completed_at = ?, reset_token_hash = NULL
         WHERE id = ? AND reset_completed_at IS NULL AND reset_token_hash = ?`
      )
      .run(nowIso, row.id, tokenHash);

    if (claim.changes !== 1) {
      throw new Error('RESET_TOKEN_ALREADY_CONSUMED');
    }

    db.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?').run(
      nextPasswordHash,
      nowIso,
      user.id
    );

    // Invalidate any other pending OTPs or reset tokens for this account
    db.prepare(
      `UPDATE password_reset_otps
       SET used_at = COALESCE(used_at, ?), reset_token_hash = NULL
       WHERE email = ? AND reset_completed_at IS NULL`
    ).run(nowIso, email);

    // Revoke all active login sessions so old sessions are logged out everywhere
    const revokedSessions = deleteAllUserSessions(user.id);

    logPasswordResetEvent({
      email,
      userId: user.id,
      eventType: 'password_reset_success',
      ipAddress: clientIp,
      detail: `Password reset completed; revoked ${revokedSessions} session(s)`,
    });
  });

  try {
    tx();
  } catch {
    res.status(400).json({
      error: 'Phiên đặt lại mật khẩu đã được sử dụng. Vui lòng thực hiện lại nếu cần.',
    });
    return;
  }

  clearSessionCookie(req, res);
  res.json({
    ok: true,
    message: 'Đặt lại mật khẩu thành công!',
  });
});
