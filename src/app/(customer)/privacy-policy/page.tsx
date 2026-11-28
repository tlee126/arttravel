import { CustomerPolicy } from "../customer-policy";

const title = "Chính sách bảo mật";
export const metadata = { title };

const sections = [
  {
    heading: "Thông tin thu thập",
    body: "Art Travel tiếp nhận họ tên, email, số điện thoại và thông tin tài khoản khi bạn đăng ký hoặc cập nhật hồ sơ. Hệ thống lưu thông tin đặt tour (booking) và thông tin bạn cung cấp trong yêu cầu dịch vụ.",
  },
  {
    heading: "Mục đích sử dụng thông tin",
    body: "Thông tin được dùng để quản lý tài khoản, tiếp nhận và xử lý booking hoặc yêu cầu dịch vụ, liên hệ khi cần trao đổi, và giúp bạn theo dõi thông tin liên quan đến dịch vụ.",
  },
  {
    heading: "Quản lý và phân quyền dữ liệu",
    body: "Tài khoản khách hàng truy cập hồ sơ, booking và yêu cầu gắn với tài khoản của mình. Quyền truy cập của nhân viên phụ thuộc vào vai trò và phạm vi công việc được phân công.",
  },
  {
    heading: "Bảo vệ thông tin người dùng",
    body: "Hệ thống yêu cầu xác thực khi truy cập thông tin tài khoản và phân quyền theo vai trò. Bạn nên giữ bí mật mật khẩu và đăng xuất khi dùng chung thiết bị.",
  },
  {
    heading: "Xem và cập nhật hồ sơ",
    body: "Sau khi đăng nhập, bạn có thể xem và cập nhật thông tin trong Hồ sơ cá nhân. Hệ thống có thể yêu cầu xác nhận khi bạn đổi địa chỉ email.",
  },
];

export default function PrivacyPolicyPage() {
  return <CustomerPolicy title={title} sections={sections} />;
}
