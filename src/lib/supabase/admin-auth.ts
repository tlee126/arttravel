import "server-only";

import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { getSupabaseEnv } from "./env";
import { getSupabaseSecretKey } from "./server-env";

function createAuthAdminClient() {
  const { url } = getSupabaseEnv();
  const secretKey = getSupabaseSecretKey();

  if (!secretKey) {
    throw new Error("Missing server-side SUPABASE_SECRET_KEY (sb_secret_ API key).");
  }

  return createSupabaseClient(url, secretKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
    },
  }).auth.admin;
}

export function hasAuthAdminKey() {
  return getSupabaseSecretKey() !== null;
}

export async function createAuthEmployee(input: {
  email: string;
  password: string;
  fullName: string;
}) {
  const authAdmin = createAuthAdminClient();
  const { data, error } = await authAdmin.createUser({
    email: input.email,
    password: input.password,
    email_confirm: true,
    user_metadata: { full_name: input.fullName },
    app_metadata: { must_change_password: true },
  });

  if (error || !data.user) return { userId: null, error: true };
  return { userId: data.user.id, error: false };
}

export async function deleteIncompleteAuthEmployee(userId: string) {
  const authAdmin = createAuthAdminClient();
  const { error } = await authAdmin.deleteUser(userId);
  return !error;
}

export async function updateAuthEmployeeEmail(userId: string, email: string) {
  const authAdmin = createAuthAdminClient();
  const { error } = await authAdmin.updateUserById(userId, {
    email,
    email_confirm: true,
  });
  return !error;
}

export async function setAuthEmployeeLocked(userId: string, locked: boolean) {
  const authAdmin = createAuthAdminClient();
  const { error } = await authAdmin.updateUserById(userId, {
    ban_duration: locked ? "876000h" : "none",
  });
  return !error;
}

export async function clearInitialPasswordFlag(userId: string) {
  const authAdmin = createAuthAdminClient();
  const { data, error } = await authAdmin.getUserById(userId);
  if (error || !data.user) return false;

  const appMetadata = { ...data.user.app_metadata };
  // Set false explicitly so a previously true value cannot survive a metadata merge.
  appMetadata.must_change_password = false;

  const { error: updateError } = await authAdmin.updateUserById(userId, {
    app_metadata: appMetadata,
  });
  return !updateError;
}
