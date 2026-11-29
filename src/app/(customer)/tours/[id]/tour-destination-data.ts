export type TourDestination = {
  name: string;
  locality: string;
  day: number;
  time: string;
  virtualTour?: string;
};

function stop(name: string, locality: string, day: number, time: string, virtualTour?: string): TourDestination {
  return { name, locality, day, time, virtualTour };
}

// Published itinerary highlights, in visit order. 360° links identify the specific attraction.
const tourDestinations: Readonly<Record<string, readonly TourDestination[]>> = {
  "10bf3a4f-50c4-45bb-b37f-dbc018ded709": [
    stop("Cố đô Hoa Lư", "Ninh Bình", 1, "10:30"),
    stop("Tam Cốc", "Ninh Bình", 1, "14:00", "https://www.youtube.com/watch?v=8r_rR-jW7iY"),
    stop("Chùa Bái Đính", "Ninh Bình", 2, "10:00"),
    stop("Khu du lịch Tràng An", "Ninh Bình", 2, "14:00"),
  ],
  "8e10a63b-91b8-4bc8-9446-439df4b07aae": [
    stop("Chùa Linh Ứng, bán đảo Sơn Trà", "Đà Nẵng", 1, "11:00"),
    stop("Rừng dừa Bảy Mẫu", "Cẩm Thanh, Hội An", 1, "15:30"),
    stop("Phố cổ Hội An", "Hội An", 1, "17:00", "https://www.360cities.net/image/hoi-an-anctient-town-quang-nam-province-vietnam"),
    stop("Cầu Vàng, Bà Nà Hills", "Đà Nẵng", 2, "09:00", "https://www.360cities.net/image/360-golden-bridge-cau-vang-at-ba-na-hills"),
    stop("Làng Pháp, Bà Nà Hills", "Đà Nẵng", 2, "13:00"),
    stop("Ngũ Hành Sơn", "Đà Nẵng", 3, "08:00", "https://www.360cities.net/image/marble-mountains-da-nang"),
    stop("Làng đá mỹ nghệ Non Nước", "Đà Nẵng", 3, "10:00"),
  ],
  "9fbea315-7505-47e7-bdae-364cd90abc6c": [
    stop("Bản Cát Cát", "Sa Pa, Lào Cai", 1, "14:30", "https://www.360cities.net/image/tien-sa-waterfall-cat-cat-village-sapa-vietnam"),
    stop("Nhà thờ đá Sa Pa", "Sa Pa, Lào Cai", 1, "19:00"),
    stop("Sun World Fansipan Legend", "Sa Pa, Lào Cai", 2, "08:30"),
    stop("Núi Hàm Rồng", "Sa Pa, Lào Cai", 3, "08:00", "https://www.360cities.net/image/sapa-view-from-ham-rong-mountain-vietnam"),
  ],
  "1cf8ceb6-45ea-4faf-ba1c-6323fa0bb41f": [
    stop("Cột mốc Km0 Hà Giang", "Hà Giang", 1, "14:30"),
    stop("Cổng trời Quản Bạ", "Quản Bạ, Hà Giang", 1, "16:00"),
    stop("Dốc Thẩm Mã", "Hà Giang", 2, "08:00"),
    stop("Thung lũng Sủng Là", "Đồng Văn, Hà Giang", 2, "09:00"),
    stop("Dinh thự họ Vương", "Sà Phìn, Hà Giang", 2, "10:30"),
    stop("Cột cờ Lũng Cú", "Đồng Văn, Hà Giang", 2, "14:00"),
    stop("Bản Lô Lô Chải", "Lũng Cú, Hà Giang", 2, "14:00"),
    stop("Phố cổ Đồng Văn", "Đồng Văn, Hà Giang", 2, "19:00"),
    stop("Đèo Mã Pí Lèng", "Hà Giang", 3, "07:00", "https://www.360cities.net/image/ma-pi-leng-mountain-cross-ha-giang-vietnam"),
    stop("Bến thuyền sông Nho Quế", "Hà Giang", 3, "08:00"),
  ],
  "702511ab-5878-4d54-a03d-a51fa81cf512": [
    stop("Động Thiên Đường", "Phong Nha – Kẻ Bàng", 1, "10:30", "https://www.360cities.net/image/paradise-cave-entrance-2"),
    stop("Biển Nhật Lệ", "Đồng Hới", 1, "15:30"),
    stop("Động Phong Nha", "Phong Nha – Kẻ Bàng", 2, "09:00", "https://www.360cities.net/image/phong-nha-cave-quang-binh"),
    stop("Quảng Bình Quan", "Đồng Hới", 2, "15:00"),
  ],
  "fde4493d-3b86-47b5-95a9-3b25181788a0": [
    stop("Chùa Vĩnh Tràng", "Mỹ Tho", 1, "09:00"),
    stop("Bến Ninh Kiều", "Cần Thơ", 1, "18:30"),
    stop("Chợ nổi Cái Răng", "Cần Thơ", 2, "05:30", "https://www.360cities.net/image/cai-rang-floating-market-vietnam"),
    stop("Làng du lịch Mỹ Khánh", "Cần Thơ", 2, "09:00"),
    stop("Thiền viện Trúc Lâm Phương Nam", "Cần Thơ", 2, "10:30"),
  ],
  "397dd43e-425a-4cb1-93ce-f8074f34744c": [
    stop("Tượng Chúa Kitô Vua", "Vũng Tàu", 1, "09:30"),
    stop("Mũi Nghinh Phong", "Vũng Tàu", 1, "11:00"),
    stop("Bạch Dinh", "Vũng Tàu", 1, "13:30"),
    stop("Bãi Sau", "Vũng Tàu", 1, "14:30"),
  ],
  "0aa57e28-2df6-4152-818d-2576b766ec19": [
    stop("Thiền viện Trúc Lâm", "Đà Lạt", 1, "10:30"),
    stop("Thác Datanla", "Đà Lạt", 1, "14:00"),
    stop("Chợ đêm Đà Lạt", "Đà Lạt", 1, "18:30"),
    stop("Đồi chè Cầu Đất", "Đà Lạt", 2, "09:00"),
    stop("Chùa Linh Phước", "Đà Lạt", 2, "11:00"),
    stop("Ga Đà Lạt", "Đà Lạt", 2, "14:00"),
    stop("Vườn hoa Đà Lạt", "Đà Lạt", 3, "08:00"),
    stop("Hồ Xuân Hương", "Đà Lạt", 3, "09:30"),
    stop("Quảng trường Lâm Viên", "Đà Lạt", 3, "09:30"),
  ],
  "82bd71c0-c4a8-48bb-8d4f-1e73cecbef6c": [
    stop("Hang Luồn", "Vịnh Hạ Long, Quảng Ninh", 1, "14:30"),
    stop("Đảo Ti Tốp", "Vịnh Hạ Long, Quảng Ninh", 1, "16:00", "https://www.360cities.net/image/titov-beach-ha-long-bay-vietnam"),
    stop("Hang Sửng Sốt", "Vịnh Hạ Long, Quảng Ninh", 2, "07:30"),
  ],
  "908cf787-5b75-4663-975e-ac1093ef1a56": [
    stop("Dinh Cậu", "Phú Quốc", 1, "15:30"),
    stop("Chợ đêm Phú Quốc", "Dương Đông, Phú Quốc", 1, "18:30"),
    stop("Nhà tù Phú Quốc", "An Thới, Phú Quốc", 2, "10:30"),
    stop("Bãi Sao", "Phú Quốc", 2, "13:30", "https://www.360cities.net/image/sao-beach-phu-quoc"),
    stop("Thị trấn Hoàng Hôn", "An Thới, Phú Quốc", 2, "16:00"),
    stop("Hòn Thơm", "Phú Quốc", 3, "09:30"),
    stop("Grand World", "Phú Quốc", 4, "09:00"),
  ],
  "c035f4a2-349f-4d1e-b3b9-3bff8cfb221e": [
    stop("Tháp Chăm Po Sah Inư", "Phan Thiết", 1, "10:30"),
    stop("Bãi đá Ông Địa", "Phan Thiết", 1, "15:30"),
    stop("Bàu Trắng", "Bình Thuận", 2, "07:00", "https://cdn.diaocthongthai.com/pano360/Bau_Trang_-_Bau_Sen__Mui_Ne.html"),
    stop("Làng chài Mũi Né", "Phan Thiết", 2, "09:30"),
  ],
  "9bd58da3-a7f6-455a-bdb3-7e45a2f8fdbd": [
    stop("Chùa Thiên Mụ", "Huế", 1, "09:00", "https://csdlsdl.hue.gov.vn/dulichso/chuathienmu.htm"),
    stop("Đại Nội Huế", "Huế", 1, "09:45", "https://csdlsdl.hue.gov.vn/dulichso/dainoi.htm"),
    stop("Lăng Minh Mạng", "Huế", 1, "13:30", "https://www.360cities.net/image/mausoleum-of-king-minh-mang-salutation-court-and-stele-house-vietnam"),
    stop("Lăng Khải Định", "Huế", 1, "14:45", "https://www.360cities.net/image/mausoleum-of-the-emperor-khai-dinh-in-hue-vietnam"),
    stop("Làng hương Thủy Xuân", "Huế", 1, "16:00"),
  ],
};

export function getTourDestinations(tourId: string) {
  return tourDestinations[tourId] ?? [];
}
