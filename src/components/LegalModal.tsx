import { FileText, ShieldCheck, X } from 'lucide-react';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from './ui/Dialog';

export type LegalModalMode = 'privacy' | 'terms' | null;

interface LegalModalProps {
  mode: LegalModalMode;
  siteName: string;
  onClose: () => void;
  onSwitchMode: (mode: Exclude<LegalModalMode, null>) => void;
}

export function LegalModal({ mode, siteName, onClose, onSwitchMode }: LegalModalProps) {
  const isPrivacy = mode === 'privacy';

  return (
    <Dialog open={mode !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-2xl max-h-[86dvh] flex flex-col p-0 overflow-hidden">
        <div className="flex items-start justify-between gap-4 border-b border-[#DCE4DF] dark:border-[#2B3632] px-5 py-4 sm:px-6">
          <div className="min-w-0">
            <div className="inline-flex items-center gap-2 text-xs font-medium text-[#4C7E6D] dark:text-[#62B89A] mb-1">
              {isPrivacy ? (
                <ShieldCheck className="w-4 h-4 shrink-0" />
              ) : (
                <FileText className="w-4 h-4 shrink-0" />
              )}
              <span>{siteName}</span>
            </div>
            <DialogTitle>
              {isPrivacy ? 'Chính sách bảo mật' : 'Điều khoản sử dụng'}
            </DialogTitle>
            <DialogDescription className="mt-1 text-xs">
              Cập nhật lần cuối: tháng 12/2026
            </DialogDescription>
          </div>
          <DialogClose
            aria-label="Đóng"
            className="w-9 h-9 rounded-lg border border-[#DCE4DF] dark:border-[#2B3632] flex items-center justify-center text-[#52605A] dark:text-[#9EB0A8] hover:bg-[#EBF0ED] dark:hover:bg-[#222B28] shrink-0 transition-colors"
          >
            <X className="w-4 h-4" />
          </DialogClose>
        </div>

        <div className="flex items-center gap-2 px-5 pt-3 sm:px-6">
          <button
            type="button"
            onClick={() => onSwitchMode('privacy')}
            className={`px-3.5 py-2 rounded-lg text-xs font-medium transition-colors ${
              isPrivacy
                ? 'bg-[#4C7E6D] text-white'
                : 'bg-[#F0F4F1] dark:bg-[#222B28] text-[#52605A] dark:text-[#9EB0A8] hover:text-[#18221E] dark:hover:text-[#EEF3F0]'
            }`}
          >
            Chính sách bảo mật
          </button>
          <button
            type="button"
            onClick={() => onSwitchMode('terms')}
            className={`px-3.5 py-2 rounded-lg text-xs font-medium transition-colors ${
              !isPrivacy
                ? 'bg-[#4C7E6D] text-white'
                : 'bg-[#F0F4F1] dark:bg-[#222B28] text-[#52605A] dark:text-[#9EB0A8] hover:text-[#18221E] dark:hover:text-[#EEF3F0]'
            }`}
          >
            Điều khoản sử dụng
          </button>
        </div>

        <div className="overflow-y-auto overscroll-contain px-5 py-4 sm:px-6 space-y-5 text-sm leading-relaxed text-[#2C3A34] dark:text-[#D5E0DA]">
          {isPrivacy ? (
            <>
              <section className="space-y-1.5">
                <h3 className="font-serif-display text-base font-semibold text-[#18221E] dark:text-[#EEF3F0]">
                  1. Dữ liệu chúng tôi lưu trữ
                </h3>
                <p>
                  Khi bạn đăng nhập bằng Google, {siteName} chỉ lưu thông tin cơ bản để nhận diện
                  tài khoản (mã người dùng, tên hiển thị, email, ảnh đại diện) cùng những nội dung
                  bạn chủ động tạo như nhật ký viết, bản ghi âm giọng nói, hình ảnh đính kèm, cảm
                  xúc và tin nhắn riêng tư.
                </p>
              </section>

              <section className="space-y-1.5">
                <h3 className="font-serif-display text-base font-semibold text-[#18221E] dark:text-[#EEF3F0]">
                  2. Quyền riêng tư bài viết
                </h3>
                <p>
                  Mỗi bài nhật ký và bản ghi âm đều có chế độ <strong>Riêng tư</strong> hoặc{' '}
                  <strong>Công khai</strong>. Nội dung riêng tư chỉ hiển thị cho chính tài khoản của
                  bạn; chỉ khi bạn chủ động chọn đăng công khai thì bài viết mới xuất hiện trong
                  mục Cộng đồng.
                </p>
              </section>

              <section className="space-y-1.5">
                <h3 className="font-serif-display text-base font-semibold text-[#18221E] dark:text-[#EEF3F0]">
                  3. Tính năng Thời tiết AI &amp; vị trí
                </h3>
                <p>
                  Khi bạn dùng trang Thời tiết AI, tên địa điểm hoặc tọa độ (chỉ khi bạn cấp quyền)
                  và câu hỏi bạn gõ sẽ được gửi qua máy chủ để tra cứu dữ liệu khí tượng và tạo gợi
                  ý. Nội dung nhật ký riêng tư của bạn <strong>không</strong> được gửi kèm khi hỏi
                  AI thời tiết.
                </p>
              </section>

              <section className="space-y-1.5">
                <h3 className="font-serif-display text-base font-semibold text-[#18221E] dark:text-[#EEF3F0]">
                  4. Quyền kiểm soát, sao lưu &amp; xóa dữ liệu
                </h3>
                <p>
                  Bạn có toàn quyền xuất toàn bộ nhật ký ra tệp <code>.TXT</code>, <code>.MD</code>{' '}
                  hoặc sao lưu <code>.JSON</code>, khôi phục lại bất cứ lúc nào, và xóa vĩnh viễn
                  tài khoản cùng toàn bộ dữ liệu trực tiếp trong trang <strong>Tài khoản</strong>.
                </p>
              </section>

              <section className="space-y-1.5">
                <h3 className="font-serif-display text-base font-semibold text-[#18221E] dark:text-[#EEF3F0]">
                  5. Bộ nhớ cục bộ trên trình duyệt
                </h3>
                <p>
                  Ứng dụng sử dụng bộ nhớ trình duyệt (localStorage &amp; bộ nhớ đệm ngoại tuyến) để
                  ghi nhớ giao diện sáng/tối, cỡ chữ đọc, trạng thái trình phát nhạc và tăng tốc độ
                  mở trang.
                </p>
              </section>
            </>
          ) : (
            <>
              <section className="space-y-1.5">
                <h3 className="font-serif-display text-base font-semibold text-[#18221E] dark:text-[#EEF3F0]">
                  1. Mục đích sử dụng
                </h3>
                <p>
                  {siteName} là không gian viết nhật ký cá nhân, ghi âm tâm sự, theo dõi cảm xúc,
                  nghe nhạc thư giãn và chia sẻ những suy ngẫm nhẹ nhàng cùng cộng đồng.
                </p>
              </section>

              <section className="space-y-1.5">
                <h3 className="font-serif-display text-base font-semibold text-[#18221E] dark:text-[#EEF3F0]">
                  2. Trách nhiệm nội dung cộng đồng
                </h3>
                <p>
                  Khi đăng bài công khai, bình luận hoặc gửi tin nhắn, vui lòng giữ thái độ tôn
                  trọng, không đăng nội dung vi phạm pháp luật, công kích cá nhân, thông tin nhạy
                  cảm của người khác hoặc thư rác. Quản trị viên có quyền ẩn/xóa nội dung vi phạm
                  để bảo vệ sự an yên chung.
                </p>
              </section>

              <section className="space-y-1.5">
                <h3 className="font-serif-display text-base font-semibold text-[#18221E] dark:text-[#EEF3F0]">
                  3. Bảo mật tài khoản &amp; sao lưu
                </h3>
                <p>
                  Tài khoản của bạn được xác thực bằng Google. Dù dữ liệu được lưu trữ đám mây ổn
                  định, chúng tôi khuyến khích bạn định kỳ tải bản sao lưu <code>.JSON</code> hoặc{' '}
                  <code>.MD</code> trong mục Tài khoản để giữ thêm một bản lưu trữ an toàn trên máy.
                </p>
              </section>

              <section className="space-y-1.5">
                <h3 className="font-serif-display text-base font-semibold text-[#18221E] dark:text-[#EEF3F0]">
                  4. Lưu ý về thông tin tham khảo
                </h3>
                <p>
                  Các gợi ý cảm xúc, lời khuyên chăm sóc ngày mới và dự báo ở trang Thời tiết AI chỉ
                  mang tính chất tham khảo, không thay thế tư vấn y tế, tâm lý chuyên môn hoặc cảnh
                  báo chính thức từ cơ quan khí tượng.
                </p>
              </section>

              <section className="space-y-1.5">
                <h3 className="font-serif-display text-base font-semibold text-[#18221E] dark:text-[#EEF3F0]">
                  5. Cập nhật điều khoản
                </h3>
                <p>
                  Các nội dung này có thể được điều chỉnh cho phù hợp khi website bổ sung tính năng
                  mới. Việc tiếp tục sử dụng {siteName} đồng nghĩa bạn đồng ý với phiên bản mới nhất
                  hiển thị tại đây.
                </p>
              </section>
            </>
          )}
        </div>

        <div className="border-t border-[#DCE4DF] dark:border-[#2B3632] px-5 py-3.5 sm:px-6 flex justify-end">
          <DialogClose className="px-4 py-2 min-h-[40px] rounded-xl site-btn-primary text-xs font-medium transition-colors">
            Đã hiểu
          </DialogClose>
        </div>
      </DialogContent>
    </Dialog>
  );
}
