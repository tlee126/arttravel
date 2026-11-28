import type { ChatLink } from "./language";

export const chatContact: ChatLink = { href: "/#tour-footer-contact", label: "Thông tin liên hệ ArtTravel" };
const terms: ChatLink = { href: "/terms-of-use", label: "Điều khoản sử dụng" };
const privacy: ChatLink = { href: "/privacy-policy", label: "Chính sách bảo mật" };
const requests: ChatLink = { href: "/account/requests", label: "Theo dõi yêu cầu" };
const bookings: ChatLink = { href: "/account/bookings", label: "Booking của tôi" };

const questions: { match: RegExp; text: string; links?: ChatLink[] }[] = [
  {
    match: /\b(thanh toan (?:online|truc tuyen)|tra tien (?:tren web|online)|cong thanh toan)\b/,
    text: "Bạn gửi yêu cầu đặt tour trên web và theo dõi kỳ thanh toán trong tài khoản. Khi cần biết cách chuyển tiền hoặc thanh toán, hãy liên hệ ArtTravel để xác nhận hướng dẫn.",
    links: [bookings, requests, chatContact],
  },
  {
    match: /\b(tour ghep|tour co lich)\b.*\b(khac gi|khac nhau|so sanh)\b.*\btour doan\b|\bso sanh\b.*\b(tour ghep|tour co lich)\b.*\btour doan\b/,
    text: "Tour có lịch cho phép bạn chọn ngày khởi hành và gửi yêu cầu đặt chỗ. Với Tour đoàn, bạn gửi điểm đến, ngày dự kiến và số khách để ArtTravel tư vấn và lập báo giá riêng.",
    links: [{ href: "/tours", label: "Tour có lịch" }, { href: "/requests/group-tour", label: "Gửi yêu cầu Tour đoàn" }],
  },
  {
    match: /\b(can dang nhap|phai dang nhap|khong dang nhap|can tai khoan)\b.*\b(dat|gui yeu cau)\b|\b(dat tour|gui yeu cau)\b.*\b(can dang nhap|phai dang nhap|can tai khoan)\b/,
    text: "Bạn có thể xem tour và dịch vụ công khai trước. Để gửi yêu cầu đặt tour hoặc yêu cầu dịch vụ, hãy đăng nhập và hoàn tất hồ sơ liên hệ.",
    links: [{ href: "/account/login", label: "Đăng nhập" }, { href: "/account/register", label: "Đăng ký" }],
  },
  {
    match: /\b(khong nhan duoc|chua nhan duoc|khong thay)\b.*\b(email|thu xac nhan|mail)\b/,
    text: "Bạn hãy kiểm tra địa chỉ email đã nhập và thư mục thư rác. Nếu vẫn chưa thấy email, hãy liên hệ ArtTravel để được hỗ trợ.",
    links: [chatContact],
  },
  {
    match: /\b((doi|cap nhat|sua) (email|so dien thoai|ho ten|thong tin ca nhan)|ho so ca nhan)\b/,
    text: "Đăng nhập, mở Hồ sơ cá nhân rồi cập nhật thông tin. Khi đổi email, hệ thống có thể yêu cầu bạn xác nhận địa chỉ mới.",
    links: [{ href: "/account", label: "Hồ sơ cá nhân" }, privacy],
  },
  {
    match: /\b(thu thap|su dung|luu tru)\b.*\b(du lieu|thong tin ca nhan)\b/,
    text: "Chính sách của ArtTravel nêu các nhóm dữ liệu gồm thông tin liên hệ, tài khoản và nội dung booking hoặc yêu cầu dịch vụ. Dữ liệu được dùng để quản lý tài khoản, xử lý yêu cầu và hỗ trợ bạn theo dõi dịch vụ.",
    links: [privacy],
  },
  {
    match: /\b(xac nhan ngay|dat thanh cong)\b|\b(gui form|gui bieu mau)\b.*\b(giu cho|xac nhan|thanh cong)\b/,
    text: "Biểu mẫu giúp ArtTravel tiếp nhận thông tin. Bạn có thể kiểm tra trạng thái trong tài khoản để biết booking đã được xác nhận hay chưa.",
    links: [bookings, requests, terms],
  },
  {
    match: /\b(bao lau|khi nao|bao gio|may ngay)\b.*\b(phan hoi|bao gia|xu ly|tu van)\b|\b(phan hoi|bao gia|xu ly)\b.*\b(bao lau|khi nao)\b/,
    text: "ArtTravel có thể liên hệ để làm rõ nhu cầu, tư vấn phương án hoặc gửi báo giá. Bạn có thể mở yêu cầu trong tài khoản để xem tiến độ. Nếu cần trao đổi gấp, hãy dùng thông tin liên hệ trên website.",
    links: [requests, chatContact],
  },
  {
    match: /\b(hotline|lien he|so dien thoai art ?travel|dia chi(?: o dau)?|van phong|tong dai|so dt)\b/,
    text: "Bạn có thể xem số điện thoại, email, địa chỉ và đường đi đến ArtTravel tại mục Liên hệ ở cuối trang.",
    links: [chatContact],
  },
  {
    match: /\b(phuong thuc thanh toan|thanh toan bang gi|chuyen khoan|dat coc|tra gop|tra theo dot|han thanh toan|hoa don|xuat vat)\b/,
    text: "Nếu hồ sơ đã có giao dịch, hãy mở booking hoặc yêu cầu và chọn “Xem thanh toán và hoàn tiền” để kiểm tra các kỳ và hạn thanh toán hiển thị. Với phương thức thanh toán hoặc hóa đơn, bạn có thể xác nhận trực tiếp với ArtTravel.",
    links: [bookings, requests, chatContact],
  },
  {
    match: /\b(doi ngay|doi lich|doi tour|huy don|huy booking|huy tour|huy dich vu|hoan tien)\b/,
    text: "Hãy đối chiếu điều kiện của tour hoặc dịch vụ và mở hồ sơ trong tài khoản. Nếu đã có giao dịch, mục “Xem thanh toán và hoàn tiền” hiển thị thông tin liên quan. ArtTravel có thể hỗ trợ kiểm tra trường hợp cụ thể.",
    links: [bookings, requests, chatContact],
  },
  {
    match: /^(cam on(?: ban| nha| nhieu)?|thanks|thank you|tam biet|bye|ok(?: cam on)?)$/,
    text: "Rất vui được hỗ trợ bạn. Khi cần tìm tour hoặc hỏi thêm về dịch vụ, bạn cứ nhắn mình nhé!",
  },
];

export function findFaq(text: string) {
  return questions.find(({ match }) => match.test(text));
}
