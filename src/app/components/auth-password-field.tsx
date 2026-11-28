"use client";

import { useState, type ComponentProps } from "react";
import { EyeIcon, EyeSlashIcon, LockSimpleIcon } from "@phosphor-icons/react";

export function AuthPasswordField({ label, id, ...input }: ComponentProps<"input"> & { label: string; id: string }) {
  const [visible, setVisible] = useState(false);

  return (
    <div>
      <label htmlFor={id}>{label}</label>
      <div className="customer-login-field customer-login-password">
        <LockSimpleIcon aria-hidden="true" />
        <input {...input} className="ui-field" id={id} type={visible ? "text" : "password"} />
        <button aria-controls={id} aria-label={visible ? "Ẩn mật khẩu" : "Hiện mật khẩu"} className="customer-login-password-toggle" onClick={() => setVisible(!visible)} type="button">
          {visible ? <EyeIcon aria-hidden="true" /> : <EyeSlashIcon aria-hidden="true" />}
        </button>
      </div>
    </div>
  );
}
