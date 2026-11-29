export const hueTourId = "9bd58da3-a7f6-455a-bdb3-7e45a2f8fdbd";

type Point = {
  id: string;
  name: string;
  time: string;
  virtualTour?: string;
  information?: string;
};

// Names and order follow the public tour itinerary.
export const hueStops: readonly Point[] = [
  {
    id: "thien-mu", name: "Chùa Thiên Mụ", time: "09:00",
    virtualTour: "https://csdlsdl.hue.gov.vn/dulichso/chuathienmu.htm",
  },
  {
    id: "dai-noi", name: "Đại Nội Huế", time: "09:45",
    virtualTour: "https://csdlsdl.hue.gov.vn/dulichso/dainoi.htm",
  },
  {
    id: "minh-mang", name: "Lăng Minh Mạng", time: "13:30",
    virtualTour: "https://www.360cities.net/image/mausoleum-of-king-minh-mang-salutation-court-and-stele-house-vietnam",
  },
  {
    id: "khai-dinh", name: "Lăng Khải Định", time: "14:45",
    virtualTour: "https://www.360cities.net/image/mausoleum-of-the-emperor-khai-dinh-in-hue-vietnam",
  },
  {
    id: "thuy-xuan", name: "Làng hương Thủy Xuân", time: "16:00",
    information: "https://huetripo.hue.gov.vn/diem-tham-quan/nong-thon/lang-huong-thuy-xuan-860726",
  },
];
