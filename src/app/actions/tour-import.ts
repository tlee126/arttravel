"use server";

import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { revalidatePath } from "next/cache";
import { getInternalAccess } from "@/lib/auth/internal-user";
import { createClient } from "@/lib/supabase/server";
import { getSupabaseSecretKey } from "@/lib/supabase/server-env";
import { TOUR_IMPORT_BYTES, TOUR_IMPORT_VERSION, type ImportPreview, type ImportResult } from "@/lib/tours/import-schema";
import { parseTourImport } from "@/lib/tours/import-workbook";

type ActionResult = { error?: string; preview?: ImportPreview; result?: ImportResult };

function proof(secret: string, user: string, fileHash: string, expires: number, warnings: string) {
  return createHmac("sha256", secret).update(JSON.stringify([TOUR_IMPORT_VERSION, user, fileHash, expires, warnings])).digest("hex");
}

function verifyProof(token: FormDataEntryValue | null, secret: string, user: string, hash: string) {
  if (typeof token !== "string" || !/^\d{13}\.(?:\d(?:,\d){0,9})?\.[a-f0-9]{64}$/.test(token)) return null;
  const [expiry, warnings, signature] = token.split(".");
  if (Number(expiry) <= Date.now() ||
    !timingSafeEqual(Buffer.from(signature, "hex"), Buffer.from(proof(secret, user, hash, Number(expiry), warnings), "hex"))) return null;
  return warnings ? warnings.split(",").map(Number) : [];
}

async function runTourImport(form: FormData, commit: boolean): Promise<ActionResult> {
  const access = await getInternalAccess();
  if (access.status !== "allowed" || !access.user.roles.includes("ADMIN")) {
    return { error: "Chỉ quản trị viên đang hoạt động được nhập tour." };
  }
  const file = form.get("file");
  if (!(file instanceof File) || !/\.xlsx$/i.test(file.name) || file.size === 0 || file.size > TOUR_IMPORT_BYTES) {
    return { error: "Chọn một file .xlsx hợp lệ, dung lượng tối đa 1 MB." };
  }
  const secret = process.env.ARTTRAVEL_IMPORT_PREVIEW_SECRET?.trim() || getSupabaseSecretKey();
  if (!secret) return { error: "Máy chủ chưa cấu hình khóa xác nhận phiên nhập liệu." };
  const buffer = Buffer.from(await file.arrayBuffer());
  const hash = createHash("sha256").update(buffer).digest("hex");
  const expectedWarnings = commit ? verifyProof(form.get("token"), secret, access.user.id, hash) : [];
  if (expectedWarnings === null) {
    return { error: "File đã thay đổi hoặc phiên xem trước đã hết hạn. Hãy kiểm tra lại file." };
  }
  if (expectedWarnings.length && form.get("acknowledged") !== "true") {
    return { error: "Hãy đối chiếu và xác nhận cảnh báo trùng tên trước khi lưu." };
  }
  let parsed: Awaited<ReturnType<typeof parseTourImport>>;
  try {
    parsed = await parseTourImport(buffer);
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    return { error: /^(File Excel không hợp lệ|Sai phiên bản|Sheet Hướng dẫn)/.test(message)
      ? message : "Không đọc được workbook. Hãy lưu lại dữ liệu bằng file mẫu .xlsx của ArtTravel." };
  }
  const { counts, issues, tours, sourceRows } = parsed;
  const preview: ImportPreview = { counts, issues, tours: tours.map(({ name, destination, departures, prices, weights }) => ({
    name, destination, departures, prices: prices.map((price) => ({ ...price, conditions: price.conditions?.slice(0, 240) ?? null })), weights,
  })) };
  if (issues.length) return { preview };
  if (Buffer.byteLength(JSON.stringify(tours), "utf8") > 900 * 1024) {
    return { error: "Nội dung sau khi giải nén quá lớn. Hãy chia lô hoặc rút gọn mô tả." };
  }
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("import_scheduled_tours_excel", {
    p_tours: tours, p_commit: commit, p_expected_warnings: expectedWarnings,
  });
  if (error) {
    if (error.code === "42501") return { error: "Quyền quản trị đã thay đổi hoặc tài khoản cần đổi mật khẩu." };
    if (error.code === "PGRST202") return { error: "Cơ sở dữ liệu chưa được cập nhật chức năng nhập Excel." };
    return { error: commit
      ? "Chưa xác nhận được kết quả lưu. Hãy thử lại cùng file để kiểm tra kết quả mà không tạo bản ghi trùng."
      : "Không thể đối chiếu danh mục. Hãy thử kiểm tra file lại." };
  }
  if (data?.batch_id) {
    if (commit) revalidatePath("/internal/tours");
    return { result: data as ImportResult };
  }
  const conflicts = (data?.conflicts ?? []) as { index: number; duplicate: boolean }[];
  for (const conflict of conflicts) {
    issues.push({ level: conflict.duplicate ? "error" : "warning", sheet: "Chương trình tour",
      row: sourceRows[conflict.index], column: "Tên tour",
      message: conflict.duplicate ? "Tên và điểm đến đã tồn tại trong danh mục tour có lịch." : "Có tour cùng tên tại một điểm đến khác.",
      fix: conflict.duplicate ? "Bỏ tour này cùng các dòng con, hoặc dùng form chỉnh sửa tour hiện có."
        : "Đối chiếu điểm đến và xác nhận cảnh báo nếu đây là chương trình riêng." });
  }
  if (!issues.some(({ level }) => level === "error")) {
    const expires = Date.now() + 60 * 60_000;
    const warnings = conflicts.map(({ index }) => index).sort((a, b) => a - b).join(",");
    preview.token = `${expires}.${warnings}.${proof(secret, access.user.id, hash, expires, warnings)}`;
  }
  return { preview };
}

export async function checkTourImport(form: FormData) {
  return runTourImport(form, false);
}

export async function confirmTourImport(form: FormData) {
  return runTourImport(form, true);
}
