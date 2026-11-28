"use client";

import { useLayoutEffect, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { useLoading } from "./loading-provider";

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
