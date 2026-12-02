"use client";

import { useRef } from "react";
import { LoadingLink as Link } from "@/app/components/loading-navigation";
import { TOUR_IMPORT_TEMPLATE_URL } from "@/lib/tours/import-schema";
import "./tour-import.css";

export function TourImportGuide({ entry = false }: { entry?: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button ref={trigger} className="ui-button ui-button-outline" type="button"
        onClick={() => dialog.current?.showModal()}>{entry ? "Nhập liệu nhanh" : "Hướng dẫn file chuẩn"}</button>
      <dialog ref={dialog} aria-label="Nhập liệu nhanh từ Excel" className="tour-import-dialog"
        onClose={() => trigger.current?.focus({ preventScroll: true })}>
        <h2>Nhập liệu nhanh từ Excel</h2>
        <p>Thêm nhiều chương trình tour, lịch khởi hành và thông tin giá chỉ trong một lần nhập. Vui lòng sử dụng file Excel theo mẫu của ArtTravel để đảm bảo dữ liệu được xử lý chính xác.</p>
        <div className="tour-import-guide-columns">
          <section>
            <h3>Thế nào là file chuẩn?</h3>
            <ul className="list-disc ps-5">
              <li>Định dạng .xlsx, tối đa 1 MB, 10 tour và 200 dòng dữ liệu mỗi lượt.</li>
              <li>Đủ sheet và cột bắt buộc. Giữ nguyên tên, tiêu đề và cấu trúc mẫu.</li>
              <li>Mã tham chiếu tour và các dòng lịch, giá, trọng số phải khớp nhau.</li>
              <li>Ngày giờ, số lượng và đơn giá đúng định dạng trong hướng dẫn.</li>
              <li>Không có macro, công thức trong vùng nhập, liên kết ngoài hoặc ảnh nhúng.</li>
              <li>Không nhập trùng dữ liệu đã tồn tại.</li>
            </ul>
          </section>
          <section>
            <h3>Hướng dẫn sử dụng</h3>
            <ol className="list-decimal ps-5">
              <li>Tải file Excel mẫu.</li><li>Điền thông tin theo hướng dẫn trong file.</li>
              <li>Tải file đã hoàn thành lên hệ thống.</li><li>Kiểm tra và xem trước dữ liệu.</li><li>Xác nhận nhập liệu.</li>
            </ol>
          </section>
        </div>
        <p className="internal-data-message">Dữ liệu sau khi nhập sẽ ở trạng thái chưa công khai. Bạn có thể kiểm tra, chỉnh sửa và bổ sung hình ảnh trước khi công bố.</p>
        <div className="ui-actions">
          <a className="ui-button ui-button-outline" href={TOUR_IMPORT_TEMPLATE_URL} download>Tải file Excel mẫu</a>
          {entry && <Link className="ui-button ui-button-primary" href="/internal/tours/import"
            onClick={() => dialog.current?.close()}>Tiếp tục nhập liệu</Link>}
          <form method="dialog"><button autoFocus className="ui-button ui-button-outline" type="submit">Đóng</button></form>
        </div>
      </dialog>
    </>
  );
}
