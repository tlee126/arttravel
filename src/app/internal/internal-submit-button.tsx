"use client";

import type { ComponentProps } from "react";
import { useFormStatus } from "react-dom";

export function InternalSubmitButton({ children, ...props }: Omit<ComponentProps<"button">, "type">) {
  const { pending } = useFormStatus();
  return (
    <>
      <button {...props} aria-busy={pending || undefined} type="submit">
        <span className="internal-submit-label">
          <span data-hidden={pending || undefined}>{children}</span>
          <span data-hidden={!pending || undefined}>Đang xử lý…</span>
        </span>
      </button>
      <span className="sr-only" role="status">{pending ? "Đang xử lý yêu cầu" : ""}</span>
    </>
  );
}
