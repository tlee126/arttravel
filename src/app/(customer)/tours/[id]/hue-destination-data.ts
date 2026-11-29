export const hueTourId = "9bd58da3-a7f6-455a-bdb3-7e45a2f8fdbd";
export const hueVirtualTour = "https://images.vietnam.travel/360Tour/Hue/index.htm";
export const hueHeritageSource = "https://whc.unesco.org/en/list/0678/maps/";

type Point = {
  id: string;
  name: string;
  time: string;
  latitude: number;
  longitude: number;
  virtualTour?: boolean;
};

function degrees(deg: number, min: number, sec: number) {
  return deg + min / 60 + sec / 3600;
}

// Order and times follow the published itinerary. Coordinates refer to UNESCO heritage sites.
export const hueStops: readonly Point[] = [
  { id: "thien-mu", name: "Chùa Thiên Mụ", time: "09:00", latitude: degrees(16, 27, 16.67), longitude: degrees(107, 32, 40.38) },
  { id: "dai-noi", name: "Đại Nội Huế", time: "09:45", latitude: degrees(16, 28, 10), longitude: degrees(107, 34, 40), virtualTour: true },
  { id: "minh-mang", name: "Lăng Minh Mạng", time: "13:30", latitude: degrees(16, 23, 15.839), longitude: degrees(107, 34, 7.954), virtualTour: true },
  { id: "khai-dinh", name: "Lăng Khải Định", time: "14:45", latitude: degrees(16, 23, 56.288), longitude: degrees(107, 35, 25.156) },
];
