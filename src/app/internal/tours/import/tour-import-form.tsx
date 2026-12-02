"use client";

import { useEffect, useRef, useState, type ChangeEvent, type ReactNode } from "react";
import { LoadingLink as Link } from "@/app/components/loading-navigation";
import { checkTourImport, confirmTourImport } from "@/app/actions/tour-import";
import { TOUR_IMPORT_BYTES, TOUR_IMPORT_TEMPLATE_URL, type ImportCounts, type ImportPreview, type ImportResult } from "@/lib/tours/import-schema";
import { TourImportGuide } from "./guide-dialog";

const labels = { tours: "Tour", departures: "Lịch khởi hành", prices: "Quy tắc giá", weights: "Trọng số chỗ" };
const date = new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Ho_Chi_Minh" });
const total = (counts: ImportCounts) => Object.values(counts).reduce((sum, count) => sum + count, 0);

export function TourImportForm() {
  const [file, setFile] = useState<File>();
  const [error, setError] = useState("");
  const [pending, setPending] = useState<"check" | "commit">();
  const [preview, setPreview] = useState<ImportPreview>();
  const [result, setResult] = useState<ImportResult>();
  const [ack, setAck] = useState(false);
  const [drag, setDrag] = useState(false);
  const executing = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  const confirm = useRef<HTMLDialogElement>(null);
  const confirmationTrigger = useRef<HTMLButtonElement>(null);
  const resultHeading = useRef<HTMLHeadingElement>(null);
  const warning = preview?.issues.some((issue) => issue.level === "warning");
  const ready = Boolean(preview?.token && (!warning || ack));

  useEffect(() => {
    if (result) resultHeading.current?.focus();
  }, [result]);

  function choose(selected?: File) {
    if (executing.current) return;
    setPreview(undefined); setResult(undefined); setAck(false);
    if (!selected || !/\.xlsx$/i.test(selected.name) || selected.size === 0 || selected.size > TOUR_IMPORT_BYTES) {
      setFile(undefined);
      setError(selected ? "Chỉ chọn file .xlsx có dữ liệu, tối đa 1 MB." : "");
      return;
    }
    setFile(selected); setError("");
  }

  function chooseFromInput(event: ChangeEvent<HTMLInputElement>) {
    choose(event.target.files?.[0]);
    event.target.value = "";
  }

  async function run(mode: "check" | "commit") {
    if (!file || executing.current || (mode === "commit" && !ready)) return;
    executing.current = true;
    setPending(mode); setError("");
    if (mode === "check") { setPreview(undefined); setAck(false); }
    const form = new FormData();
    form.set("file", file);
    if (mode === "commit" && preview?.token) {
      form.set("token", preview.token);
      form.set("acknowledged", String(ack));
    }
    try {
      const response = await (mode === "check" ? checkTourImport : confirmTourImport)(form);
      setError(response.error ?? "");
      if (response.preview) { setPreview(response.preview); setAck(false); }
      if (response.result) { setResult(response.result); setPreview(undefined); }
    } catch {
      setError("Kết nối bị gián đoạn. Hãy thử lại với cùng file để kiểm tra kết quả.");
    } finally {
      executing.current = false;
      setPending(undefined);
    }
  }

  return (
    <main className="ui-page tour-import-page">
      <header className="ui-page-heading"><div><h1>Nhập liệu nhanh từ Excel</h1>
        <p>Nhập mới chương trình tour có lịch, giá chung và trọng số chỗ.</p></div>
        <Link className="ui-button ui-button-outline" href="/internal/tours">Danh sách tour</Link>
      </header>
      {result ? <Step title="6. Kết quả nhập liệu" headingRef={resultHeading}>
        <p role="status">{result.replayed ? "File này đã được nhập thành công trước đó." : "Đã nhập dữ liệu. Tour mới chưa công khai."}</p>
        <p>Mã lượt nhập <code className="break-all">{result.batch_id}</code></p>
        <Counts counts={result.counts} />
        <ul className="list-disc ps-5">{result.tours.map((tour) => <li key={tour.id}>
          <Link className="tour-table-link" href={`/internal/tours/${tour.id}`}>{tour.name}</Link></li>)}</ul>
        <div className="ui-actions">
          <Link className="ui-button ui-button-outline" href="/internal/tours">Về danh sách tour</Link>
          <button className="ui-button ui-button-primary" type="button" onClick={() => choose()}>Tiếp tục nhập liệu</button>
        </div>
      </Step> : <>
        <Step title="1. Tải file mẫu">
          <div className="ui-actions"><a className="ui-button ui-button-primary" href={TOUR_IMPORT_TEMPLATE_URL} download>Tải file Excel mẫu</a><TourImportGuide /></div>
        </Step>
        <Step title="2. Tải file lên">
          <div className="tour-import-drop" data-drag={drag}
            onDragOver={(event) => { event.preventDefault(); if (!pending) setDrag(true); }}
            onDragLeave={() => setDrag(false)}
            onDrop={(event) => {
              event.preventDefault(); setDrag(false);
              if (event.dataTransfer.files.length !== 1) {
                choose(); if (!executing.current) setError("Mỗi lượt chỉ nhận một file.");
              } else choose(event.dataTransfer.files[0]);
            }}>
            <p>Kéo thả một file .xlsx vào đây hoặc chọn từ máy. Tối đa 1 MB.</p>
            <input accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              type="file" ref={input} onChange={chooseFromInput} hidden />
            <button className="ui-button ui-button-outline" disabled={Boolean(pending)} type="button" onClick={() => input.current?.click()}>
              {file ? "Thay file" : "Chọn file"}</button>
            {file && <button className="ui-button ui-button-outline" disabled={Boolean(pending)} type="button" onClick={() => choose()}>Loại bỏ</button>}
          </div>
          {file && <p className="break-all" role="status">{file.name} · {Math.max(1, Math.ceil(file.size / 1024))} KB · Đã chọn</p>}
        </Step>
        <Step title="3. Kiểm tra dữ liệu">
          <button className="ui-button ui-button-primary" disabled={!file || Boolean(pending)}
            type="button" onClick={() => void run("check")}>{pending === "check" ? "Đang đọc và kiểm tra file…" : "Kiểm tra file"}</button>
          {pending && <p role="status">{pending === "check" ? "Đang phân tích workbook…" : "Đang xác nhận và lưu dữ liệu…"}</p>}
          {error && <p role="alert" className="internal-data-message" data-tone="error">{error}</p>}
          {preview && <>
            <Counts counts={preview.counts} />
            {preview.issues.length > 0 ? <div className="ui-table-scroll" tabIndex={0} role="region" aria-label="Kết quả kiểm tra Excel">
              <table className="ui-table"><thead><tr>{["Mức độ", "Sheet", "Dòng", "Cột", "Vấn đề", "Cách sửa"].map((label) => <th key={label} scope="col">{label}</th>)}</tr></thead>
                <tbody>{preview.issues.map((issue, index) => <tr key={index}><td>{issue.level === "error" ? "Lỗi" : "Cảnh báo"}</td>
                  <td>{issue.sheet}</td><td>{issue.row}</td><td>{issue.column}</td><td>{issue.message}</td><td>{issue.fix}</td></tr>)}</tbody></table>
            </div> : <p role="status">Dữ liệu hợp lệ.</p>}
          </>}
        </Step>
        {preview && <Step title="4. Xem trước">
          <p>{preview.token ? `${total(preview.counts)} bản ghi sẽ được thêm.` : "Sửa hết lỗi trong Excel rồi tải lại để xác nhận."}</p>
          {preview.tours.map((tour, index) => <details className="tour-import-preview" key={index}>
            <summary>{tour.name} · {tour.destination}</summary>
            <h3>Lịch khởi hành</h3><ul>{tour.departures.map((row) => <li key={row.start}>{date.format(new Date(row.start))} – {date.format(new Date(row.end))} · {row.capacity} chỗ</li>)}</ul>
            <h3>Giá chung</h3><ul>{tour.prices.map((row) => <li key={row.group}>{row.group} · {row.price} VND{row.conditions ? ` · ${row.conditions}` : ""}</li>)}</ul>
            <h3>Trọng số chỗ</h3><ul>{tour.weights.map((row) => <li key={row.group}>{row.group} · {row.weight} chỗ/khách</li>)}</ul>
          </details>)}
        </Step>}
        <Step title="5. Xác nhận nhập liệu">
          {preview?.token && warning && <label className="flex items-start gap-2">
            <input type="checkbox" checked={ack} disabled={Boolean(pending)} onChange={(event) => setAck(event.target.checked)} />
            Tôi đã đối chiếu các tour trùng tên và xác nhận đây là các chương trình riêng.
          </label>}
          <button ref={confirmationTrigger} className="ui-button ui-button-primary" disabled={!ready || Boolean(pending)}
            type="button" onClick={() => confirm.current?.showModal()}>Xác nhận nhập liệu</button>
          <dialog ref={confirm} className="tour-import-dialog" aria-label="Xác nhận lưu tour"
            onClose={() => confirmationTrigger.current?.focus({ preventScroll: true })}>
            <h2>Xác nhận lưu tour</h2>
            <p>Tạo {preview ? total(preview.counts) : 0} bản ghi. Tour mới sẽ chưa công khai và lịch sẽ tạm dừng bán.</p>
            <div className="ui-actions">
              <form method="dialog"><button autoFocus className="ui-button ui-button-outline" type="submit">Quay lại</button></form>
              <button className="ui-button ui-button-primary" type="button" onClick={() => { confirm.current?.close(); void run("commit"); }}>Lưu cả lô</button>
            </div>
          </dialog>
        </Step>
      </>}
    </main>
  );
}

function Step({ title, children, headingRef }: { title: string; children: ReactNode; headingRef?: React.Ref<HTMLHeadingElement> }) {
  return <section className="ui-panel tour-import-step"><h2 ref={headingRef} tabIndex={headingRef ? -1 : undefined}>{title}</h2>{children}</section>;
}

function Counts({ counts }: { counts: ImportCounts }) {
  return <dl className="tour-import-counts">{(Object.keys(labels) as (keyof ImportCounts)[]).map((key) =>
    <div key={key}><dt>{labels[key]}</dt><dd>{counts[key]}</dd></div>)}</dl>;
}
