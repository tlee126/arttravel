"use client";

import { WarningCircleIcon } from "@phosphor-icons/react";
import { useEffect, useId, useRef, useState, type ComponentPropsWithoutRef } from "react";
import { EMAIL_ERROR, PHONE_ERROR, normalizePhone, validEmail } from "@/lib/contact-validation";
import styles from "./contact-validation-form.module.css";

const contactNames = ["phone", "so_dien_thoai", "email"];

type Props = ComponentPropsWithoutRef<"form"> & {
  error?: string | null;
  submitError?: string;
};

function fieldValidationMessage(field: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement) {
  if (field.name === "email") return EMAIL_ERROR;
  if (field.name === "phone" || field.name === "so_dien_thoai") return PHONE_ERROR;

  const { validity } = field;
  const label = (field.getAttribute("aria-label") || field.labels?.[0]?.textContent)
    ?.trim().replace(/\s*\*+\s*$/, "");
  if (validity.valueMissing) return label ? `Vui lòng nhập ${label.toLocaleLowerCase("vi")}.` : "Vui lòng điền ô bắt buộc.";
  if (validity.tooShort && "minLength" in field) return `Vui lòng nhập ít nhất ${field.minLength} ký tự.`;

  if (field instanceof HTMLInputElement) {
    if (validity.rangeUnderflow && field.type === "date") {
      return field.getAttribute("aria-label") === "Ngày bắt đầu"
        ? "Ngày bắt đầu phải từ hôm nay theo giờ Việt Nam."
        : "Ngày kết thúc phải từ ngày bắt đầu trở đi.";
    }
    if (validity.rangeUnderflow) return `Vui lòng nhập giá trị từ ${field.min} trở lên.`;
    if (validity.rangeOverflow) return `Vui lòng nhập giá trị tối đa ${field.max}.`;
    if (validity.stepMismatch && field.name === "ngan_sach_du_kien") return "Ngân sách chỉ được có tối đa 2 chữ số thập phân.";
    if (validity.stepMismatch && (field.step === "" || field.step === "1")) return "Vui lòng nhập số nguyên.";
    if (validity.badInput && field.type === "number") return "Vui lòng nhập một số hợp lệ.";
  }

  return "Vui lòng kiểm tra định dạng của ô vừa nhập.";
}

export function ContactValidationForm({ children, error, submitError, onSubmit, ...props }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const invalidField = useRef<HTMLElement | null>(null);
  const [message, setMessage] = useState("");
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    if (error && !dialog.current?.open) dialog.current?.showModal();
  }, [error]);

  function showError(text: string, field?: HTMLElement) {
    if (!dialog.current || dialog.current.open) return;
    invalidField.current = field ?? null;
    setMessage(text);
    dialog.current.showModal();
  }

  return (
    <>
      <form
        {...props}
        onInvalid={(event) => {
          event.preventDefault();
          const field = event.target;
          if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement || field instanceof HTMLSelectElement) {
            showError(fieldValidationMessage(field), field);
          }
        }}
        onSubmit={(event) => {
          setMessage("");
          for (const name of contactNames) {
            const field = event.currentTarget.elements.namedItem(name);
            if (!(field instanceof HTMLInputElement) || field.disabled || field.readOnly) continue;
            const value = field.value.trim();
            if (!value && !field.required) continue;
            const isEmail = name === "email";
            if (isEmail ? !validEmail(value) : !normalizePhone(value)) {
              event.preventDefault();
              showError(isEmail ? EMAIL_ERROR : PHONE_ERROR, field);
              return;
            }
          }
          if (submitError) {
            event.preventDefault();
            showError(submitError);
            return;
          }
          onSubmit?.(event);
        }}
      >
        {children}
      </form>
      <dialog
        ref={dialog}
        className={styles.dialog}
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        onClose={() => {
          invalidField.current?.focus();
          invalidField.current = null;
        }}
      >
        <span className={styles.icon}><WarningCircleIcon size={27} aria-hidden="true" /></span>
        <h2 className={styles.title} id={titleId}>Kiểm tra thông tin</h2>
        <p className={styles.description} id={descriptionId}>{message || error}</p>
        <button className={styles.button} type="button" onClick={() => dialog.current?.close()}>
          Đã hiểu
        </button>
      </dialog>
    </>
  );
}
