import "server-only";

export function getSupabaseSecretKey() {
  const secretKey = process.env.SUPABASE_SECRET_KEY?.trim();
  return secretKey?.startsWith("sb_secret_") ? secretKey : null;
}
