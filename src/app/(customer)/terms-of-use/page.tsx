import { CustomerPolicy } from "../customer-policy";

const title = "Điều khoản sử dụng";
export const metadata = { title };

const sections = [
  {
    heading: "Cung cấp thông tin chính xác",
    body: "Vui lòng cung cấp thông tin liên hệ và thông tin đặt tour hoặc yêu cầu dịch vụ đầy đủ, chính xác để Art Travel có thể tiếp nhận và trao đổi với bạn.",
  },
  {
    heading: "Bảo mật tài khoản",
    body: "Bạn có trách nhiệm bảo mật thông tin đăng nhập và nên đăng xuất sau khi sử dụng thiết bị dùng chung. Bạn có thể dùng chức năng quên mật khẩu nếu cần lấy lại quyền truy cập.",
  },
  {
    heading: "Thông tin tour, lịch khởi hành và giá",
    body: "Hãy xem thông tin trên trang chi tiết tour và kiểm tra lịch khởi hành, giá áp dụng cùng các điều kiện hiển thị khi thực hiện đặt tour. Giá tham khảo của gói dịch vụ dùng để hỗ trợ việc lựa chọn và tư vấn.",
  },
  {
    heading: "Yêu cầu tư vấn và xác nhận đặt chỗ",
    body: "Biểu mẫu tư vấn ghi nhận thông tin để Art Travel tiếp nhận yêu cầu. Việc gửi biểu mẫu không đồng nghĩa với xác nhận booking hoặc giữ chỗ.",
  },
  {
    heading: "Tiếp nhận và xử lý yêu cầu",
    body: "Art Travel tiếp nhận yêu cầu qua biểu mẫu tour đoàn hoặc sự kiện và có thể liên hệ để làm rõ thông tin, tư vấn phương án hoặc gửi báo giá. Bạn có thể theo dõi yêu cầu trong tài khoản.",
  },
  {
    heading: "Quy định sử dụng hệ thống",
    body: "Sử dụng hệ thống để tìm kiếm tour, đặt dịch vụ hoặc gửi yêu cầu phù hợp. Không truy cập trái phép tài khoản hoặc dữ liệu của người khác, gửi thông tin sai lệch hoặc làm gián đoạn hoạt động của hệ thống.",
  },
];

export default function TermsOfUsePage() {
  return <CustomerPolicy title={title} sections={sections} />;
}
