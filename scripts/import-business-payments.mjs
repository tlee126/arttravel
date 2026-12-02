export async function importPayments({ source, scenario, bookings, quotes, publicClient, signIn, call, check,
  readJson, fs, mappingFile, mode, saveMapping }) {
  const actor = 'f5cde476-3eca-4676-978a-cc6beacaeec0';
  const pilot = ['AT05-BK-001', 'AT05-BK-013', 'AT05-BK-050', 'AT05-BK-019', 'AT05-BK-012',
    'AT05-BK-055', 'AT07-BG-007', 'AT07-BG-002'];
  const index = (rows, key) => new Map(rows.map(row => [row[key], row]));
  const cents = value => {
    check(typeof value === 'string' && /^\d+\.\d{2}$/.test(value), 'Invalid decimal amount');
    return BigInt(value.replace('.', ''));
  };
  const sameDate = (a, b) => Date.parse(a) === Date.parse(b);
  const booking = index(bookings, 'ref');
  const quote = index(quotes, 'quote_ref');
  const plan = index(scenario.transactions, 'transaction_ref');
  const initial = fs.existsSync(mappingFile) ? readJson(mappingFile) : [];
  const mapping = index(initial, 'transaction_ref');
  const rows = index(source.transactions, 'transaction_ref');
  check(scenario.batch_id === source.batch_id + '-SCENARIOS' && rows.size === 84 && plan.size === 84 &&
    source.transactions.length === 84 && mapping.size === initial.length &&
    initial.every(x => x.batch_id === source.batch_id && rows.has(x.transaction_ref)), 'Invalid payment batch or checkpoint');
  check(process.env.NEXT_PUBLIC_SUPABASE_URL === 'https://xndfgfbubcelaqbtngfs.supabase.co', 'Unexpected Supabase project');
  const credentials = JSON.parse(fs.readFileSync(0, 'utf8').replace(/^\uFEFF/, ''));
  const client = publicClient();
  const signed = await signIn(client, credentials.email, credentials.password, 'ACCOUNTING sign-in');
  delete credentials.password;
  check(signed.user?.id === actor && signed.user.app_metadata?.must_change_password !== true, 'Unexpected ACCOUNTING user');
  const dashboard = () => call(client, 'internal_dashboard_summary', { p_from: null, p_to: null });
  const baseline = await dashboard();
  check(baseline.roles.includes('ACCOUNTING') && cents(baseline.finance.confirmed_transaction_value) === 269033000000n,
    'ACCOUNTING role or dashboard total mismatch');
  const serverNow = async () => {
    const response = await fetch(process.env.NEXT_PUBLIC_SUPABASE_URL + '/rest/v1/rpc/internal_dashboard_summary', {
      method: 'POST', headers: { apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
        Authorization: 'Bearer ' + signed.session.access_token, 'Content-Type': 'application/json' },
      body: '{}', signal: AbortSignal.timeout(30000),
    });
    const value = Date.parse(response.headers.get('date'));
    await response.body?.cancel();
    check(response.ok && Number.isFinite(value), 'Server time unavailable');
    return new Date(value).toISOString();
  };
  const now = await serverNow();
  const detail = id => call(client, 'internal_transaction_detail', { p_transaction_id: id });
  const items = [];
  const ids = new Set(), keys = new Set(), documents = new Set();
  let schedules = 0, verified = 0, pending = 0, direct = 0, late = 0, overdue = 0;
  let value = 0n, paid = 0n, waiting = 0n;
  for (const row of rows.values()) {
    const ref = row.transaction_ref;
    const isBooking = row.source_type === 'BOOKING';
    const m = (isBooking ? booking : quote).get(row.source_ref);
    const id = m?.ma_giao_dich;
    const match = (condition, label) => check(condition, ref + ': ' + label);
    match(id && !ids.has(id) && m.customer_ref === row.customer_ref &&
      (!row.expected_transaction_uuid || row.expected_transaction_uuid === id) &&
      (isBooking || m.request_ref === row.request_ref), 'invalid mapping');
    ids.add(id);
    const d = await detail(id);
    const tx = d.transaction;
    match(tx.ma_khach_hang === m.ma_khach_hang && tx.ma_giao_dich === id &&
      tx.trang_thai_giao_dich === 'MOI_TAO' && tx.gia_tri_chot === row.expected_value_vnd &&
      d.source.status === 'DA_XAC_NHAN' && (isBooking ? tx.ma_booking === m.ma_booking &&
        tx.loai_giao_dich === 'TOUR_GHEP' : tx.ma_dich_vu_xac_nhan === m.ma_dich_vu_xac_nhan &&
        tx.loai_giao_dich === m.loai_yeu_cau), 'transaction changed');
    const saved = mapping.get(ref) ?? { batch_id: source.batch_id, transaction_ref: ref, source_ref: row.source_ref,
      ma_giao_dich: id, installments: [], receipts: [], status: 'planned' };
    const isOverdue = scenario.special_scenarios.overdue_installment_transactions.includes(ref);
    const p = plan.get(ref);
    match(p && Object.keys(p).every(k => !(k in row) || JSON.stringify(p[k]) === JSON.stringify(row[k])) &&
      JSON.stringify(p.installment_refs) === JSON.stringify(row.installments.map(x => x.ref)) &&
      JSON.stringify(p.receipt_refs) === JSON.stringify(row.receipts.map(x => x.ref)), 'scenario plan mismatch');
    match(saved.ma_giao_dich === id && (tx.dieu_khoan_thanh_toan == null || tx.dieu_khoan_thanh_toan === row.payment_terms) &&
      (mapping.has(ref) || (d.installments.length === 0 && d.receipts.length === 0)),
    'checkpoint or existing financial data mismatch');
    const balances = new Map();
    const paidByPeriod = new Map();
    let scheduled = 0n, received = 0n, unverified = 0n;
    for (const [position, i] of row.installments.entries()) {
      const amount = cents(i.amount_vnd);
      match(amount > 0n && !balances.has(i.ref) && Date.parse(i.due_at) > Date.parse(tx.ngay_xac_nhan) &&
        Date.parse(i.due_at) <= Date.parse(d.source.starts_at) &&
        (!isOverdue || Date.parse(i.due_at) < Date.parse(now)), 'invalid installment ' + i.ref);
      balances.set(i.ref, amount);
      scheduled += amount;
      schedules++;
      const existing = d.installments.find(x => x.so_thu_tu_ky === position + 1);
      if (existing) match(installmentMatches(existing, i) && saved.installments.some(x => x.installment_ref === i.ref &&
        (!x.ma_ky_thanh_toan || x.ma_ky_thanh_toan === existing.ma_ky_thanh_toan)), 'existing installment conflict ' + i.ref);
    }
    match(d.installments.length <= row.installments.length, 'extra installments');
    for (const r of row.receipts) {
      const allocate = r.allocation_mode === 'UNALLOCATED_THEN_ALLOCATE';
      const dest = allocate ? r.allocate_to_installment_ref : r.installment_ref;
      const amount = cents(r.amount_vnd);
      const verify = r.target_verification_status === 'DA_XAC_MINH';
      match((allocate ? verify && !r.installment_ref : r.allocation_mode === 'DIRECT' && !r.allocate_to_installment_ref) &&
        (verify || r.target_verification_status === 'CHO_XAC_MINH') && !keys.has(r.idempotency_key) &&
        !documents.has(r.document_reference) && amount > 0n && (balances.get(dest) ?? 0n) >= amount &&
        r.received_at_policy === 'SERVER_NOW_AT_FIRST_EXECUTION', 'invalid receipt ' + r.ref);
      keys.add(r.idempotency_key);
      documents.add(r.document_reference);
      balances.set(dest, balances.get(dest) - amount);
      if (allocate) late++; else direct++;
      if (verify) {
        verified++;
        received += amount;
        paidByPeriod.set(dest, (paidByPeriod.get(dest) ?? 0n) + amount);
      } else {
        pending++;
        unverified += amount;
      }
    }
    match(d.receipts.every(x => row.receipts.some(r => r.document_reference === x.ma_tham_chieu_chung_tu &&
      saved.receipts.some(t => t.receipt_ref === r.ref && (!t.ma_khoan_thu || t.ma_khoan_thu === x.ma_khoan_thu)))),
    'unexpected existing receipt');
    const overdueOrders = isOverdue ? row.installments.flatMap((i, position) =>
      cents(i.amount_vnd) > (paidByPeriod.get(i.ref) ?? 0n) ? [position + 1] : []) : [];
    match(!isOverdue || overdueOrders.length > 0, 'overdue transaction has no period with a balance');
    overdue += overdueOrders.length;
    const amount = cents(tx.gia_tri_chot);
    match(scheduled === amount && received + unverified <= amount &&
      received === cents(row.expected_verified_amount_vnd) && unverified === cents(row.expected_pending_amount_vnd) &&
      amount - received === cents(row.expected_outstanding_after_verification_vnd) &&
      (!row.batch09_reserved || unverified === 0n), 'financial totals mismatch');
    value += amount; paid += received; waiting += unverified;
    items.push({ row, id, saved, isOverdue, overdueOrders });
  }
  check(schedules === 152 && verified === 86 && pending === 6 && direct === 88 && late === 4 && overdue === source.summary.overdue_installments_target &&
    value === 269033000000n && paid === 129714850000n && waiting === 2253450000n, 'Batch totals mismatch');
  console.log(JSON.stringify({ dryRun: 'PASS', transactions: items.length, schedules, verified, pending, overdue, pilot }));
  if (mode === 'DryRun') return;

  function installmentMatches(actual, expected) {
    return actual.ten_ky_thanh_toan === expected.name && actual.so_tien_phai_thu === expected.amount_vnd &&
      sameDate(actual.thoi_han_thanh_toan, expected.due_at) && actual.ghi_chu === expected.note &&
      actual.trang_thai_ky !== 'HUY';
  }
  function persist(saved) {
    mapping.set(saved.transaction_ref, saved);
    saveMapping(mappingFile, mapping);
  }
  async function applyTransaction({ row, id, saved, isOverdue, overdueOrders }) {
    let d = await detail(id);
    const fail = label => row.transaction_ref + ': ' + label;
    if (d.transaction.dieu_khoan_thanh_toan !== row.payment_terms) {
      check(d.transaction.dieu_khoan_thanh_toan == null, fail('terms conflict'));
      await call(client, 'update_transaction_payment_terms', { p_transaction_id: id, p_terms: row.payment_terms });
      d = await detail(id);
    }
    check(d.transaction.dieu_khoan_thanh_toan === row.payment_terms, fail('terms readback'));
    saved.terms_verified = true;
    persist(saved);
    for (const [position, i] of row.installments.entries()) {
      const order = position + 1;
      let actual = d.installments.find(x => x.so_thu_tu_ky === order);
      let checkpoint = saved.installments.find(x => x.installment_ref === i.ref);
      if (!checkpoint) {
        checkpoint = { installment_ref: i.ref, order };
        saved.installments.push(checkpoint);
        persist(saved);
      }
      if (!actual) {
        check(!checkpoint.ma_ky_thanh_toan && d.installments.length === position, fail('installment sequence conflict'));
        await call(client, 'save_transaction_installment', { p_transaction_id: id, p_name: i.name,
          p_amount: i.amount_vnd, p_due_at: i.due_at, p_note: i.note });
        d = await detail(id);
        actual = d.installments.find(x => x.so_thu_tu_ky === order);
      }
      check(actual && installmentMatches(actual, i) && (!checkpoint.ma_ky_thanh_toan ||
        checkpoint.ma_ky_thanh_toan === actual.ma_ky_thanh_toan), fail('installment readback ' + i.ref));
      checkpoint.ma_ky_thanh_toan = actual.ma_ky_thanh_toan;
      persist(saved);
    }
    for (const r of [...row.receipts].sort((a,b) => a.execution_order - b.execution_order)) {
      const allocate = r.allocation_mode === 'UNALLOCATED_THEN_ALLOCATE';
      const dest = saved.installments.find(x => x.installment_ref === (allocate ? r.allocate_to_installment_ref : r.installment_ref)).ma_ky_thanh_toan;
      let checkpoint = saved.receipts.find(x => x.receipt_ref === r.ref);
      let actual = d.receipts.find(x => x.ma_tham_chieu_chung_tu === r.document_reference);
      if (!checkpoint) {
        check(!actual, fail('receipt exists without checkpoint ' + r.ref));
        checkpoint = { receipt_ref: r.ref, idempotency_key: r.idempotency_key, received_at: await serverNow() };
        saved.receipts.push(checkpoint);
        persist(saved);
      }
      check(checkpoint.idempotency_key === r.idempotency_key &&
        (!checkpoint.ma_khoan_thu || checkpoint.ma_khoan_thu === actual?.ma_khoan_thu), fail('receipt checkpoint ' + r.ref));
      if (!actual) {
        await call(client, 'record_payment_receipt', { p_transaction_id: id, p_amount: r.amount_vnd,
          p_received_at: checkpoint.received_at, p_payment_method: r.payment_method, p_reference: r.document_reference,
          p_note: r.note, p_installment_id: allocate ? null : dest, p_idempotency_key: r.idempotency_key });
        d = await detail(id);
        actual = d.receipts.find(x => x.ma_tham_chieu_chung_tu === r.document_reference);
      }
      check(actual && actual.ma_nguoi_ghi_nhan === actor && sameDate(actual.thoi_diem_nhan, checkpoint.received_at) &&
        actual.so_tien_thu === r.amount_vnd && actual.hinh_thuc_thanh_toan === r.payment_method && actual.ghi_chu === r.note &&
        (actual.ma_ky_thanh_toan === dest || (allocate && actual.ma_ky_thanh_toan === null)), fail('receipt readback ' + r.ref));
      const receipt = actual.ma_khoan_thu;
      function snapshot() {
        Object.assign(checkpoint, { ma_khoan_thu: receipt, ma_nguoi_ghi_nhan: actual.ma_nguoi_ghi_nhan,
          ma_nguoi_xac_minh: actual.ma_nguoi_xac_minh, thoi_diem_xac_minh: actual.thoi_diem_xac_minh,
          trang_thai_xac_minh: actual.trang_thai_xac_minh, ma_ky_thanh_toan: actual.ma_ky_thanh_toan,
          allocation_mode: r.allocation_mode, amount_vnd: actual.so_tien_thu });
        persist(saved);
      }
      snapshot();
      if (r.target_verification_status === 'DA_XAC_MINH' && actual.trang_thai_xac_minh === 'CHO_XAC_MINH') {
        await call(client, 'verify_payment_receipt', { p_receipt_id: receipt });
        d = await detail(id);
        actual = d.receipts.find(x => x.ma_khoan_thu === receipt);
      }
      check(actual?.trang_thai_xac_minh === r.target_verification_status &&
        (r.target_verification_status === 'CHO_XAC_MINH' || (actual.ma_nguoi_xac_minh === actor &&
          Date.parse(actual.thoi_diem_xac_minh) >= Date.parse(actual.thoi_diem_nhan))), fail('verification readback ' + r.ref));
      snapshot();
      if (allocate && actual.ma_ky_thanh_toan === null) {
        await call(client, 'allocate_unallocated_payment_receipt', { p_receipt_id: receipt, p_installment_id: dest });
        d = await detail(id);
        actual = d.receipts.find(x => x.ma_khoan_thu === receipt);
      }
      check(actual?.ma_ky_thanh_toan === dest && actual.so_tien_thu === r.amount_vnd, fail('allocation readback ' + r.ref));
      snapshot();
    }
    check(d.installments.length === row.installments.length && d.receipts.length === row.receipts.length &&
      (!isOverdue || d.installments.every(x => x.qua_han === overdueOrders.includes(x.so_thu_tu_ky))) &&
      d.payment_summary.da_thu === row.expected_verified_amount_vnd &&
      d.payment_summary.con_phai_thu === row.expected_outstanding_after_verification_vnd &&
      d.receipts.filter(x => x.trang_thai_xac_minh === 'CHO_XAC_MINH').reduce((n,x) => n + cents(x.so_tien_thu),0n) ===
        cents(row.expected_pending_amount_vnd), fail('final reconciliation'));
    Object.assign(saved, { status: 'verified', payment_summary: d.payment_summary,
      pending_vnd: row.expected_pending_amount_vnd });
    persist(saved);
  }
  const pilotItems = pilot.map(ref => items.find(x => x.row.transaction_ref === ref));
  for (const item of pilotItems) {
    await applyTransaction(item);
    console.log(item.row.transaction_ref + ' pilot PASS');
  }
  const checkDashboard = async scope => {
    const totals = (await dashboard()).finance;
    const expected = scope.reduce((n,x) => n + cents(x.saved.payment_summary.da_thu),0n);
    check(cents(totals.verified_collections) === expected &&
      cents(totals.receivable_for_transactions_confirmed_in_period) === value - expected &&
      cents(totals.confirmed_transaction_value) === value && cents(totals.actual_refunds) === 0n,
    'Dashboard reconciliation failed');
  };
  await checkDashboard(items.filter(x => x.saved.status === 'verified'));
  for (const item of items.filter(x => !pilot.includes(x.row.transaction_ref))) {
    await applyTransaction(item);
    console.log(item.row.transaction_ref + ' PASS');
  }
  await checkDashboard(items);
  console.log(JSON.stringify({ complete: true, dashboard: 'PASS', mappingFile }));
}
