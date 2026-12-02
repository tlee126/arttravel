import { createClient } from "@supabase/supabase-js";
import { readFile } from "node:fs/promises";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";

const ACTIVE_STATUS = "HOAT_DONG";
const PAGE_SIZE = 100;

function readEnvValue(contents, name) {
  const line = contents
    .split(/\r?\n/)
    .find((entry) => entry.trimStart().startsWith(`${name}=`));

  if (!line) {
    throw new Error(`Thiếu ${name} trong web/.env.local.`);
  }

  const value = line.slice(line.indexOf("=") + 1).trim();
  return value.replace(/^(['"])(.*)\1$/, "$2");
}

function promptLine(message) {
  const readline = createInterface({ input: process.stdin, output: process.stdout });
  return readline.question(message).finally(() => readline.close());
}

function promptHidden(message) {
  const input = process.stdin;
  const output = process.stdout;

  if (!input.isTTY || typeof input.setRawMode !== "function") {
    throw new Error("Chạy script trực tiếp trong terminal để nhập thông tin ẩn.");
  }

  output.write(`${message}: `);
  input.setRawMode(true);
  input.resume();

  return new Promise((resolve, reject) => {
    let value = "";

    function finish(error) {
      input.off("data", onData);
      input.setRawMode(false);
      output.write("\n");

      if (error) reject(error);
      else resolve(value);
    }

    function onData(chunk) {
      for (const character of chunk.toString("utf8")) {
        if (character === "\u0003") {
          finish(new Error("Đã hủy nhập thông tin."));
          return;
        }

        if (character === "\r" || character === "\n") {
          finish();
          return;
        }

        if (character === "\u0008" || character === "\u007f") {
          value = value.slice(0, -1);
        } else if (character >= " ") {
          value += character;
        }
      }
    }

    input.on("data", onData);
  });
}

function safeErrorDetails(error) {
  const parts = [];
  if (error?.status) parts.push(`HTTP ${error.status}`);
  if (error?.code) parts.push(String(error.code));
  if (error?.name && !parts.includes(String(error.name))) {
    parts.push(String(error.name));
  }
  return parts.length ? ` (${parts.join(", ")})` : "";
}

function safeDiagnosticText(value) {
  if (typeof value !== "string") return "";

  return value
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\b(?:sb_secret|sb_publishable)_[A-Za-z0-9_-]+\b/gi, "[redacted-key]")
    .replace(/\bBearer\s+\S+/gi, "Bearer [redacted]")
    .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, "[redacted-token]")
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, "[redacted-email]")
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, "[redacted-uuid]")
    .replace(/\b(password|secret|token|authorization)\s*[:=]\s*[^\s,;]+/gi, "$1=[redacted]")
    .slice(0, 240);
}

function safeServerErrorDetails(error) {
  const fields = [
    ["message", error?.message],
    ["details", error?.details],
    ["hint", error?.hint],
  ]
    .filter(([, value]) => typeof value === "string" && value.trim())
    .map(([name, value]) => `${name}="${safeDiagnosticText(value)}"`);

  return fields.length ? `; ${fields.join("; ")}` : "";
}

async function assertLinkedProject(supabaseUrl) {
  const projectRefPath = fileURLToPath(
    new URL("../../supabase/.temp/project-ref", import.meta.url),
  );
  let linkedProjectRef;

  try {
    linkedProjectRef = (await readFile(projectRefPath, "utf8")).trim();
  } catch {
    throw new Error("Supabase CLI chưa liên kết project; không thể xác nhận đích bootstrap.");
  }

  const hostname = new URL(supabaseUrl).hostname.toLowerCase();
  const domainSuffix = ".supabase.co";
  if (!hostname.endsWith(domainSuffix)) {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL không phải URL chuẩn của Supabase Cloud.");
  }

  const appProjectRef = hostname.slice(0, -domainSuffix.length);
  if (appProjectRef !== linkedProjectRef) {
    throw new Error(
      `Project trong web/.env.local (${appProjectRef}) khác project CLI đã link (${linkedProjectRef}); dừng để tránh ghi nhầm project.`,
    );
  }
}

async function verifyAuthAdminAccess(supabase) {
  const { error } = await supabase.auth.admin.listUsers({ page: 1, perPage: 1 });
  if (error) {
    throw new Error(
      `Auth Admin API không truy cập được; kiểm tra sb_secret API key của đúng project${safeErrorDetails(error)}.`,
    );
  }
}

async function getActiveAdminRole(supabase) {
  const { data, error } = await supabase
    .from("vai_tro")
    .select("ma_vai_tro, ten_vai_tro, trang_thai")
    .eq("ten_vai_tro", "ADMIN")
    .limit(2);

  if (error) {
    throw new Error(
      `Truy vấn public.vai_tro thất bại; kiểm tra API key, quyền bảng hoặc RLS${safeErrorDetails(error)}.`,
    );
  }

  if (!Array.isArray(data)) {
    throw new Error("Truy vấn public.vai_tro không trả về danh sách dữ liệu như mong đợi.");
  }

  const roles = data;
  if (roles.length > 1) {
    throw new Error("Truy vấn thành công nhưng có nhiều dòng ten_vai_tro = ADMIN; dừng vì dữ liệu không duy nhất.");
  }

  if (roles.length === 0) {
    const { error: insertError } = await supabase.from("vai_tro").upsert(
      {
        ten_vai_tro: "ADMIN",
        mo_ta: "Quản trị viên",
        trang_thai: ACTIVE_STATUS,
      },
      { onConflict: "ten_vai_tro", ignoreDuplicates: true },
    );

    if (insertError) {
      throw new Error(
        `Không có dòng ADMIN và không thể bổ sung an toàn${safeErrorDetails(insertError)}.`,
      );
    }

    const { data: insertedRoles, error: verifyError } = await supabase
      .from("vai_tro")
      .select("ma_vai_tro, ten_vai_tro, trang_thai")
      .eq("ten_vai_tro", "ADMIN")
      .limit(2);

    if (verifyError) {
      throw new Error(
        `Đã thử bổ sung ADMIN nhưng truy vấn xác minh thất bại${safeErrorDetails(verifyError)}.`,
      );
    }
    if (!Array.isArray(insertedRoles) || insertedRoles.length !== 1) {
      throw new Error("Đã thử bổ sung ADMIN nhưng truy vấn xác minh không trả đúng một dòng.");
    }

    roles.push(insertedRoles[0]);
  }

  if (roles[0].trang_thai !== ACTIVE_STATUS) {
    throw new Error(
      `Đã tìm thấy ADMIN nhưng trạng thái là ${roles[0].trang_thai}; script không tự đổi trạng thái.`,
    );
  }

  return roles[0];
}

async function findAuthUserByEmail(supabase, email) {
  for (let page = 1; page <= 1000; page += 1) {
    const { data, error } = await supabase.auth.admin.listUsers({
      page,
      perPage: PAGE_SIZE,
    });

    if (error) {
      throw new Error(`Không thể tra cứu user Auth${safeErrorDetails(error)}.`);
    }

    const matches = data.users.filter(
      (user) => user.email?.toLowerCase() === email.toLowerCase(),
    );

    if (matches.length > 1) {
      throw new Error("Có nhiều user Auth trùng email; dừng để tránh gán nhầm.");
    }

    if (matches.length === 1) return matches[0];
    if (data.users.length < PAGE_SIZE) return null;
  }

  throw new Error("Không thể xác định user Auth sau nhiều trang kết quả.");
}

function assertActiveProfile(profile, authUser) {
  if (profile.trang_thai_tai_khoan !== ACTIVE_STATUS) {
    throw new Error("Hồ sơ nhân viên hiện không ở trạng thái HOAT_DONG; không tự kích hoạt lại.");
  }

  if (profile.email.toLowerCase() !== authUser.email.toLowerCase()) {
    throw new Error("Email trong hồ sơ nhân viên khác với email của user Auth.");
  }
}

async function main() {
  const envPath = fileURLToPath(new URL("../.env.local", import.meta.url));
  const envContents = await readFile(envPath, "utf8");
  const supabaseUrl = readEnvValue(envContents, "NEXT_PUBLIC_SUPABASE_URL");
  await assertLinkedProject(supabaseUrl);

  const adminKey = await promptHidden("Supabase secret API key (sb_secret_)");
  if (!adminKey.startsWith("sb_secret_")) {
    throw new Error("Cần dùng API secret mới có tiền tố sb_secret_; key JWT legacy không được hỗ trợ.");
  }

  const email = (await promptHidden("Email ADMIN")).trim();

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error("Email không hợp lệ.");
  }

  const supabase = createClient(supabaseUrl, adminKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
    },
  });

  await verifyAuthAdminAccess(supabase);
  const role = await getActiveAdminRole(supabase);

  let authUser = await findAuthUserByEmail(supabase, email);

  if (!authUser) {
    const password = await promptHidden("Mật khẩu mới cho ADMIN");
    const passwordAgain = await promptHidden("Nhập lại mật khẩu");

    if (password.length < 8 || password !== passwordAgain) {
      throw new Error("Mật khẩu phải dài ít nhất 8 ký tự và hai lần nhập phải khớp.");
    }

    const fullName = (await promptLine("Họ tên ADMIN mới: ")).trim();
    if (!fullName) throw new Error("Họ tên không được để trống.");

    const { data, error } = await supabase.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: fullName },
    });

    if (error) {
      // A concurrent run may have created this email. Reuse it instead of retrying creation.
      authUser = await findAuthUserByEmail(supabase, email);
      if (!authUser) {
        throw new Error(`Không tạo được user Auth${safeErrorDetails(error)}.`);
      }
    } else {
      authUser = data.user;
    }
  }

  if (!authUser?.email_confirmed_at) {
    throw new Error("Email Auth chưa được xác nhận; hãy xác nhận trong Dashboard rồi chạy lại.");
  }

  const { data: existingProfile, error: profileReadError } = await supabase
    .from("nguoi_dung")
    .select("ma_nguoi_dung, email, ho_ten, trang_thai_tai_khoan")
    .eq("ma_nguoi_dung", authUser.id)
    .maybeSingle();

  if (profileReadError) {
    throw new Error(`Không đọc được hồ sơ nhân viên${safeErrorDetails(profileReadError)}.`);
  }

  let profile = existingProfile;
  if (profile) {
    assertActiveProfile(profile, authUser);
  } else {
    const fullName =
      typeof authUser.user_metadata?.full_name === "string"
        ? authUser.user_metadata.full_name.trim()
        : "";
    const selectedName = fullName || (await promptLine("Họ tên nhân viên ADMIN: ")).trim();

    if (!selectedName) throw new Error("Họ tên không được để trống.");

    const { error: profileInsertError } = await supabase.from("nguoi_dung").insert({
      ma_nguoi_dung: authUser.id,
      ho_ten: selectedName,
      email: authUser.email,
      trang_thai_tai_khoan: ACTIVE_STATUS,
    });

    if (profileInsertError) {
      // Recover safely if another run inserted this same profile concurrently.
      const { data: concurrentProfile, error: concurrentReadError } = await supabase
        .from("nguoi_dung")
        .select("ma_nguoi_dung, email, ho_ten, trang_thai_tai_khoan")
        .eq("ma_nguoi_dung", authUser.id)
        .maybeSingle();

      if (concurrentReadError || !concurrentProfile) {
        throw new Error(
          `Không tạo được hồ sơ nhân viên${safeErrorDetails(profileInsertError)}.`,
        );
      }

      assertActiveProfile(concurrentProfile, authUser);
      profile = concurrentProfile;
    } else {
      profile = {
        ma_nguoi_dung: authUser.id,
        email: authUser.email,
        ho_ten: selectedName,
        trang_thai_tai_khoan: ACTIVE_STATUS,
      };
    }
  }

  const { error: assignmentError } = await supabase
    .from("phan_cong_vai_tro")
    .upsert(
      {
        ma_nguoi_dung: profile.ma_nguoi_dung,
        ma_vai_tro: role.ma_vai_tro,
        ma_nguoi_gan: null,
      },
      {
        onConflict: "ma_nguoi_dung,ma_vai_tro",
        ignoreDuplicates: true,
      },
    );

  if (assignmentError) {
    throw new Error(
      `Không gán được vai trò ADMIN${safeErrorDetails(assignmentError)}${safeServerErrorDetails(assignmentError)}.`,
    );
  }

  console.log("Khởi tạo ADMIN hoàn tất. Có thể đăng nhập tại /login.");
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : "Khởi tạo ADMIN thất bại.");
  process.exitCode = 1;
});
