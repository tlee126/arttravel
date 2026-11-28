const MESSAGES: Record<string, { tone: "success" | "error"; text: string }> = {
  created: { tone: "success", text: "Đã tạo chương trình tour ở trạng thái chưa công khai." },
  saved: { tone: "success", text: "Đã lưu thay đổi chương trình tour." },
  "image-validation": { tone: "error", text: "Ảnh không hợp lệ. Chỉ nhận JPEG, PNG hoặc WebP tối đa 5 MB mỗi ảnh; thư viện không quá 5 ảnh." },
  "image-upload-error": { tone: "error", text: "Không tải được ảnh lên kho lưu trữ. Thông tin chương trình chưa được lưu." },
  "image-cleanup-error": { tone: "error", text: "Chương trình đã lưu nhưng ảnh cũ chưa được dọn khỏi kho. Hãy thử lưu lại hoặc báo quản trị viên." },
  "schedule-saved": { tone: "success", text: "Đã lưu lịch khởi hành." },
  "schedule-has-bookings": { tone: "error", text: "Không thể đổi thời gian, tour hoặc hủy lịch khi còn booking chưa bị từ chối." },
  "schedule-capacity": { tone: "error", text: "Sức chứa mới thấp hơn số chỗ đã phân bổ." },
  "price-saved": { tone: "success", text: "Đã lưu quy tắc giá." },
  "weight-saved": { tone: "success", text: "Đã lưu trọng số chỗ dùng chung cho nhóm khách." },
  published: { tone: "success", text: "Tour đã được công khai. Khách có thể xem tour, lịch và giá." },
  unpublished: { tone: "success", text: "Tour đã ngừng công khai và không còn hiển thị với khách." },
  validation: { tone: "error", text: "Dữ liệu chương trình chưa hợp lệ. Kiểm tra các trường bắt buộc và giới hạn ký tự." },
  "save-error": { tone: "error", text: "Không lưu được chương trình tour. Vui lòng kiểm tra quyền và thử lại." },
  "schedule-validation": { tone: "error", text: "Lịch chưa hợp lệ. Ngày kết thúc phải sau ngày khởi hành; sức chứa là số nguyên không âm." },
  "schedule-error": { tone: "error", text: "Không lưu được lịch khởi hành. Kiểm tra lại lịch và quyền truy cập." },
  "price-validation": { tone: "error", text: "Quy tắc giá chưa hợp lệ. Kiểm tra nhóm khách, đơn giá và trạng thái." },
  "price-schedule-error": { tone: "error", text: "Lịch được chọn không thuộc chương trình tour này." },
  "price-duplicate": { tone: "error", text: "Đã có giá đang áp dụng cho cùng nhóm khách và phạm vi này." },
  "price-error": { tone: "error", text: "Không lưu được quy tắc giá. Vui lòng kiểm tra lại dữ liệu." },
  "weight-validation": { tone: "error", text: "Trọng số phải là số không âm, tối đa 3 chữ số thập phân." },
  "weight-group-missing": { tone: "error", text: "Nhóm khách chưa có quy tắc giá trong tour này." },
  "weight-access-denied": { tone: "error", text: "Chỉ ADMIN được quản lý trọng số chỗ." },
  "weight-error": { tone: "error", text: "Không lưu được trọng số chỗ. Vui lòng tải lại và thử lại." },
  "publication-error": { tone: "error", text: "Không cập nhật được trạng thái công khai." },
};

export function TourStatusBanner({ status }: { status?: string | string[] }) {
  const key = Array.isArray(status) ? status[0] : status;
  const message = key ? MESSAGES[key] : null;
  if (!message) return null;

  return (
    <p
      className={`tour-alert ${message.tone === "success" ? "tour-alert-success" : "tour-alert-error"}`}
      role={message.tone === "error" ? "alert" : "status"}
    >
      {message.text}
    </p>
  );
}
