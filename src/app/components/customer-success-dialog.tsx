"use client";

import { useEffect, useId, useRef } from "react";
import { CheckCircleIcon, XIcon } from "@phosphor-icons/react";
import { CustomerCornerOrnament } from "./customer-decorations";
import { LoadingLink } from "./loading-navigation";
import styles from "./customer-success-dialog.module.css";

const corners = ["topLeft", "topRight", "bottomLeft", "bottomRight"] as const;

export function CustomerSuccessDialog({ title, message, reference, link }: {
  title: string;
  message: string;
  reference?: string;
  link?: { href: string; label: string };
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const messageId = useId();

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    element.showModal();
    return () => element.close();
  }, []);

  function close() {
    dialog.current?.close();
  }

  return (
    <dialog aria-describedby={messageId} aria-labelledby={titleId} className={styles.dialog} ref={dialog}>
      {corners.map((corner) => (
        <CustomerCornerOrnament className={`${styles.corner} ${styles[corner]}`} key={corner} />
      ))}
      <button aria-label="Đóng thông báo" className={styles.close} onClick={close} type="button"><XIcon size={20} /></button>
      <CheckCircleIcon aria-hidden="true" className={styles.check} size={42} weight="fill" />
      <h2 id={titleId}>{title}</h2>
      <p id={messageId}>{message}</p>
      {reference && <div className={styles.reference}><span>Mã tham chiếu</span><strong>{reference}</strong></div>}
      <div className={styles.actions}>
        {link && <LoadingLink className="ui-button ui-button-primary" href={link.href} onNavigate={close}>{link.label}</LoadingLink>}
        <button className={`ui-button ${link ? "ui-button-secondary" : "ui-button-primary"}`} onClick={close} type="button">
          {link ? "Đóng" : "Đã hiểu"}
        </button>
      </div>
    </dialog>
  );
}
