"use client";

import { useCallback, useLayoutEffect, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { useLoading, useLocalLoading } from "./loading-provider";

export function useLoadingInteraction() {
  const loading = useLoading();
  return useCallback((element: HTMLElement | null) => {
    if (!element) return;
    delete element.dataset.loadingInteraction;
    loading?.check();
  }, [loading]);
}

export function LoadingResultsStatus({ children }: { children: ReactNode }) {
  const status = useLocalLoading();
  return (
    <span role="status">
      {status === "idle" ? children : status === "slow" ? "Kết quả đang tải lâu hơn dự kiến…" : "Đang cập nhật danh sách…"}
    </span>
  );
}

export function LoadingBoundary({ children }: { children?: ReactNode }) {
  const loading = useLoading();
  useLayoutEffect(() => loading?.block("content"), [loading]);
  return children;
}

export function LoadingFormStatus() {
  const { pending } = useFormStatus();
  const loading = useLoading();
  useLayoutEffect(() => {
    if (pending) return loading?.block("action");
  }, [loading, pending]);
  return null;
}
