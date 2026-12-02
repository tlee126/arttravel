import { getInternalAccess } from "@/lib/auth/internal-user";
import { createTourImportWorkbook } from "@/lib/tours/import-workbook";

export async function GET() {
  const access = await getInternalAccess();
  if (access.status !== "allowed" || !access.user.roles.includes("ADMIN")) {
    return new Response("Không có quyền tải mẫu.", { status: 403 });
  }
  const bytes = await createTourImportWorkbook().xlsx.writeBuffer();
  return new Response(new Uint8Array(bytes), { headers: {
    "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "Content-Disposition": 'attachment; filename="ArtTravel-mau-nhap-tour.xlsx"',
    "Cache-Control": "private, no-store",
  } });
}
