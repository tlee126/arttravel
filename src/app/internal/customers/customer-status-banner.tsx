const MESSAGES: Record<string, { tone: "success" | "error"; text: string }> = {
  created: { tone: "success", text: "Đã tạo khách hàng." },
  saved: { tone: "success", text: "Đã cập nhật thông tin khách hàng." },
  "contact-created": { tone: "success", text: "Đã thêm người liên hệ." },
  "contact-saved": { tone: "success", text: "Đã cập nhật người liên hệ." },
  validation: { tone: "error", text: "Thông tin khách hàng chưa hợp lệ. Kiểm tra trường bắt buộc và định dạng." },
  "save-error": { tone: "error", text: "Không lưu được khách hàng. Kiểm tra dữ liệu hoặc quyền truy cập rồi thử lại." },
  "customer-type-error": { tone: "error", text: "Không thể đổi khách doanh nghiệp thành cá nhân khi còn người liên hệ." },
  "contact-validation": { tone: "error", text: "Thông tin người liên hệ chưa hợp lệ." },
  "contact-company-error": { tone: "error", text: "Người liên hệ chỉ được thêm cho khách doanh nghiệp / tổ chức." },
  "contact-save-error": { tone: "error", text: "Không lưu được người liên hệ. Kiểm tra dữ liệu hoặc quyền truy cập rồi thử lại." },
};

export function CustomerStatusBanner({ status }: { status?: string | string[] }) {
  const key = Array.isArray(status) ? status[0] : status;
  const message = key ? MESSAGES[key] : null;
  if (!message) return null;

  return (
    <p className={`mt-5 rounded-xl border p-4 text-sm ${message.tone === "success" ? "border-green-200 bg-green-50 text-green-900" : "border-red-200 bg-red-50 text-red-900"}`} role={message.tone === "error" ? "alert" : "status"}>
      {message.text}
    </p>
  );
}
