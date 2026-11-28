import "server-only";

import { createClient } from "@/lib/supabase/server";

export type BusinessAssignee = {
  ma_nguoi_dung: string;
  ho_ten: string;
  email: string;
  vai_tro: string[];
};

export async function getBusinessAssignees() {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("internal_business_assignees");
  return {
    assignees: error ? [] as BusinessAssignee[] : (data ?? []) as BusinessAssignee[],
    error: error ? "Không tải được danh sách ADMIN/SALES đang hoạt động." : null,
  };
}
