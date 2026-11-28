import { cache, Suspense } from "react";
import { connection } from "next/server";
import { LoadingLink as Link } from "@/app/components/loading-navigation";
import { createClient } from "@/lib/supabase/server";

export const getCustomerSessionUserId = cache(async () => {
  await connection();
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getUser();
  return error ? null : data.user?.id ?? null;
});

type AuthControlProps = { variant?: "header" | "footer" };

export function CustomerAuthControl(props: AuthControlProps) {
  return (
    <Suspense fallback={null}>
      <CustomerAuthLinks {...props} />
    </Suspense>
  );
}

async function CustomerAuthLinks({ variant = "header" }: AuthControlProps) {
  const signedIn = Boolean(await getCustomerSessionUserId());

  if (signedIn) {
    return <Link href="/account">{variant === "footer" ? "Hồ sơ cá nhân" : "Tài khoản"}</Link>;
  }

  return (
    <>
      <Link href="/account/login">Đăng nhập</Link>
      {variant === "footer" ? <Link href="/account/register">Đăng ký</Link> : null}
    </>
  );
}
