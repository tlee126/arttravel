"use client";

import { LoadingLink as Link } from "@/app/components/loading-navigation";
import { useMemo, useState } from "react";
import { saveQuoteDraftAction } from "@/app/actions/quotes";
import type {
  QuoteItemChoice,
  QuoteLineType,
  QuoteOptionInput,
  QuotePackageChoice,
} from "@/lib/quotes/types";
import { LoadingFormStatus } from "@/app/components/loading-signals";

type InitialLine = QuoteOptionInput["items"][number];
type InitialOption = Omit<QuoteOptionInput, "items"> & { items: InitialLine[] };
type EditorProps = {
  quoteId?: string;
  versionId?: string;
  requestId?: string;
  validUntil?: string | null;
  initialOptions?: InitialOption[];
  packages: QuotePackageChoice[];
  items: QuoteItemChoice[];
};

const LINE_TYPES: QuoteLineType[] = ["Tùy chỉnh", "Gói dịch vụ", "Hạng mục dịch vụ"];

function toLocalInput(value?: string | null) {
  if (!value) return "";
  return new Date(new Date(value).getTime() + 7 * 60 * 60 * 1000).toISOString().slice(0, 16);
}

function blankLine(): InitialLine {
  return {
    type: "Tùy chỉnh",
    name: "",
    unit: "",
    quantity: "",
    unitPrice: "",
    note: null,
    packageId: null,
    itemId: null,
  };
}

function newOption(index: number): InitialOption {
  return { name: `Phương án ${index + 1}`, description: null, note: null, items: [blankLine()] };
}

export function QuoteEditor(props: EditorProps) {
  const [validUntil, setValidUntil] = useState(toLocalInput(props.validUntil));
  const [options, setOptions] = useState<InitialOption[]>(() =>
    props.initialOptions?.length ? props.initialOptions : [newOption(0)],
  );
  const payload = useMemo(() => JSON.stringify(options.map((option) => ({
    ...option,
    items: option.items.filter((line) => {
      const completelyBlank = !line.name.trim() && !line.unit.trim() && !line.quantity.trim() &&
        !line.unitPrice.trim() && !line.note?.trim() && !line.packageId && !line.itemId;
      return !completelyBlank;
    }),
  }))), [options]);

  function changeOption(index: number, field: "name" | "description" | "note", value: string) {
    setOptions((current) => current.map((option, optionIndex) =>
      optionIndex !== index ? option : field === "name"
        ? { ...option, name: value }
        : field === "description"
          ? { ...option, description: value || null }
          : { ...option, note: value || null },
    ));
  }

  function changeLine(optionIndex: number, lineIndex: number, field: keyof InitialLine, value: string) {
    setOptions((current) => current.map((option, currentOptionIndex) => {
      if (currentOptionIndex !== optionIndex) return option;
      return {
        ...option,
        items: option.items.map((line, currentLineIndex) => {
          if (currentLineIndex !== lineIndex) return line;
          if (field === "type") {
            return { ...blankLine(), type: value as QuoteLineType };
          }
          if (field === "packageId") return { ...line, packageId: value || null };
          if (field === "itemId") return { ...line, itemId: value || null };
          if (field === "note") return { ...line, note: value || null };
          return { ...line, [field]: value };
        }),
      };
    }));
  }

  function addOption() {
    if (options.length >= 8) return;
    setOptions((current) => [...current, newOption(current.length)]);
  }

  function addLine(optionIndex: number) {
    if (options[optionIndex]?.items.length >= 50) return;
    setOptions((current) => current.map((option, index) => {
      if (index !== optionIndex || option.items.length >= 50) return option;
      return { ...option, items: [...option.items, blankLine()] };
    }));
  }

  function removeLine(optionIndex: number, lineIndex: number) {
    setOptions((current) => current.map((option, index) => index === optionIndex
      ? { ...option, items: option.items.filter((_, itemIndex) => itemIndex !== lineIndex) }
      : option,
    ));
  }

  function removeOption(optionIndex: number) {
    setOptions((current) => current.length <= 1 ? current : current.filter((_, index) => index !== optionIndex));
  }

  return (
    <form action={saveQuoteDraftAction} className="quote-editor grid gap-5">
      <LoadingFormStatus />
      {props.quoteId ? <input name="ma_bao_gia" type="hidden" value={props.quoteId} /> : null}
      {props.versionId ? <input name="ma_phien_ban" type="hidden" value={props.versionId} /> : null}
      {props.requestId ? <input name="ma_yeu_cau" type="hidden" value={props.requestId} /> : null}
      <input name="options" type="hidden" value={payload} />

      <label className="grid gap-1 text-sm font-medium text-zinc-800 sm:max-w-sm">
        Thời hạn hiệu lực (không bắt buộc)
        <input
          className="ui-field"
          onChange={(event) => setValidUntil(event.target.value)}
          name="thoi_han_hieu_luc"
          type="datetime-local"
          value={validUntil}
        />
      </label>

      {options.map((option, optionIndex) => (
        <fieldset className="grid gap-4 rounded-2xl border border-zinc-200 bg-white p-4 sm:p-5" key={`option-${optionIndex}`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <legend className="text-base font-semibold text-zinc-950">Phương án {optionIndex + 1}</legend>
            {options.length > 1 ? (
              <button className="text-sm font-semibold text-red-700 underline" onClick={() => removeOption(optionIndex)} type="button">
                Xóa phương án
              </button>
            ) : null}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="grid gap-1 text-sm font-medium">
              Tên phương án
              <input className="ui-field" maxLength={200} onChange={(event) => changeOption(optionIndex, "name", event.target.value)} value={option.name} />
            </label>
            <label className="grid gap-1 text-sm font-medium">
              Mô tả ngắn
              <input className="ui-field" maxLength={2000} onChange={(event) => changeOption(optionIndex, "description", event.target.value)} value={option.description ?? ""} />
            </label>
          </div>
          <label className="grid gap-1 text-sm font-medium">
            Ghi chú phương án
            <textarea className="ui-field min-h-20 py-2" maxLength={2000} onChange={(event) => changeOption(optionIndex, "note", event.target.value)} value={option.note ?? ""} />
          </label>

          <div className="grid gap-3">
            {option.items.map((line, lineIndex) => (
              <div className="grid gap-3 rounded-xl border border-zinc-200 bg-zinc-50 p-3" key={`${optionIndex}-${lineIndex}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-semibold">Hạng mục {lineIndex + 1}</p>
                  <button className="text-sm text-red-700 underline" onClick={() => removeLine(optionIndex, lineIndex)} type="button">Xóa hạng mục</button>
                </div>
                <div className="internal-fit-grid">
                  <label className="grid gap-1 text-sm font-medium">
                    Loại hạng mục
                    <select className="ui-field bg-white" onChange={(event) => changeLine(optionIndex, lineIndex, "type", event.target.value)} value={line.type}>
                      {LINE_TYPES.map((type) => <option key={type} value={type}>{type}</option>)}
                    </select>
                  </label>
                  {line.type === "Gói dịch vụ" ? (
                    <label className="grid col-span-full gap-1 text-sm font-medium">
                      Gói dịch vụ
                      <select className="ui-field bg-white" onChange={(event) => changeLine(optionIndex, lineIndex, "packageId", event.target.value)} value={line.packageId ?? ""}>
                        <option value="">Chọn gói</option>
                        {props.packages.map((item) => <option key={item.ma_goi_dich_vu} value={item.ma_goi_dich_vu}>{item.ten_goi}{item.la_goi_cua_yeu_cau ? " · gói theo yêu cầu" : ""}</option>)}
                      </select>
                    </label>
                  ) : null}
                  {line.type === "Hạng mục dịch vụ" ? (
                    <label className="grid col-span-full gap-1 text-sm font-medium">
                      Hạng mục dịch vụ
                      <select className="ui-field bg-white" onChange={(event) => changeLine(optionIndex, lineIndex, "itemId", event.target.value)} value={line.itemId ?? ""}>
                        <option value="">Chọn hạng mục</option>
                        {props.items.map((item) => <option key={item.ma_hang_muc} value={item.ma_hang_muc}>{item.ten_hang_muc} · {item.don_vi_tinh}</option>)}
                      </select>
                    </label>
                  ) : null}
                  {line.type === "Tùy chỉnh" ? (
                    <>
                      <label className="grid gap-1 text-sm font-medium">
                        Tên chi phí
                        <input className="ui-field bg-white" maxLength={200} onChange={(event) => changeLine(optionIndex, lineIndex, "name", event.target.value)} value={line.name} />
                      </label>
                      <label className="grid gap-1 text-sm font-medium">
                        Đơn vị tính
                        <input className="ui-field bg-white" maxLength={100} onChange={(event) => changeLine(optionIndex, lineIndex, "unit", event.target.value)} value={line.unit} />
                      </label>
                    </>
                  ) : null}
                  <label className="grid gap-1 text-sm font-medium">
                    Số lượng
                    <input className="ui-field bg-white" inputMode="decimal" max="999999999.999" min="0.001" onChange={(event) => changeLine(optionIndex, lineIndex, "quantity", event.target.value)} step="0.001" type="number" value={line.quantity} />
                  </label>
                  <label className="grid gap-1 text-sm font-medium">
                    Đơn giá (VND)
                    <input className="ui-field bg-white" inputMode="decimal" max="9999999999999999.99" min="0" onChange={(event) => changeLine(optionIndex, lineIndex, "unitPrice", event.target.value)} step="0.01" type="number" value={line.unitPrice} />
                  </label>
                </div>
                {referenceHint(line, props.packages, props.items) ? <p className="text-xs text-zinc-600">{referenceHint(line, props.packages, props.items)}</p> : null}
                <label className="grid gap-1 text-sm font-medium">
                  Ghi chú hạng mục
                  <input className="ui-field bg-white" maxLength={2000} onChange={(event) => changeLine(optionIndex, lineIndex, "note", event.target.value)} value={line.note ?? ""} />
                </label>
              </div>
            ))}
          </div>
          <button className="ui-button ui-button-secondary justify-self-start bg-white text-sm font-semibold hover:bg-zinc-100" onClick={() => addLine(optionIndex)} type="button">
            Thêm hạng mục
          </button>
        </fieldset>
      ))}

      <p className="rounded-xl border border-sky-200 bg-sky-50 p-3 text-sm text-sky-950">
        Tổng tính theo số lượng × đơn giá, chưa gồm thuế, giảm giá và phụ thu. Hạng mục đã nằm trong gói không cộng riêng. Thành tiền mỗi dòng cần chính xác đến 2 chữ số thập phân.
      </p>
      <div className="ui-actions">
        <button className="ui-button ui-button-primary" type="submit">Lưu bản nháp</button>
        {!props.quoteId && <Link className="ui-button ui-button-secondary" href="/internal/requests">Hủy</Link>}
        {options.length < 8 ? <button className="ui-button ui-button-secondary" onClick={addOption} type="button">Thêm phương án</button> : null}
      </div>
    </form>
  );
}

function referenceHint(
  line: InitialLine,
  packages: QuotePackageChoice[],
  items: QuoteItemChoice[],
) {
  if (line.type === "Gói dịch vụ" && line.packageId) {
    const item = packages.find((choice) => choice.ma_goi_dich_vu === line.packageId);
    return item?.gia_tham_khao == null ? null : `Giá tham khảo: ${formatVnd(item.gia_tham_khao)}`;
  }
  if (line.type === "Hạng mục dịch vụ" && line.itemId) {
    const item = items.find((choice) => choice.ma_hang_muc === line.itemId);
    return item?.gia_tham_khao == null ? null : `Giá tham khảo: ${formatVnd(item.gia_tham_khao)}`;
  }
  return null;
}

function formatVnd(value: number | string) {
  const amount = typeof value === "string" ? Number(value) : value;
  return Number.isFinite(amount) ? new Intl.NumberFormat("vi-VN").format(amount) + " ₫" : "—";
}
