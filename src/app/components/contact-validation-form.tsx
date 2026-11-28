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
          if (!(field instanceof HTMLElement)) return;
          const name = field.getAttribute("name");
          const text = name === "email" ? EMAIL_ERROR :
            name === "phone" || name === "so_dien_thoai" ? PHONE_ERROR :
              "Vui lòng kiểm tra ô được đánh dấu.";
          showError(text, field);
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
