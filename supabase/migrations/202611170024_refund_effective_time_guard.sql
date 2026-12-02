-- Keep recorded refund time on or after the effective cancellation decision.
create or replace function public.guard_refund_after_effective_cancellation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_effective_at timestamptz;
begin
  select cancellation.thoi_diem_huy_hieu_luc
    into v_effective_at
    from public.huy_dich_vu as cancellation
   where cancellation.ma_huy = new.ma_huy
     and cancellation.trang_thai_xu_ly = 'DA_HUY'
     and cancellation.thoi_diem_huy_hieu_luc is not null;
  if not found then
    raise exception 'CANCELLATION_NOT_EFFECTIVE: refund requires an effective cancellation'
      using errcode = '23514';
  end if;
  if new.thoi_diem_hoan < v_effective_at then
    raise exception 'REFUND_BEFORE_CANCELLATION: actual refund time cannot precede cancellation effectiveness'
      using errcode = '23514';
  end if;
  return new;
end;
$$;

revoke all on function public.guard_refund_after_effective_cancellation() from public, anon, authenticated;
drop trigger if exists trg_refund_after_effective_cancellation on public.hoan_tien;
create trigger trg_refund_after_effective_cancellation
before insert or update of ma_huy, thoi_diem_hoan on public.hoan_tien
for each row execute function public.guard_refund_after_effective_cancellation();
