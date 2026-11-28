"use client";

import NextLink from "next/link";
import { useSearchParams } from "next/navigation";
import { useRef, type ComponentProps } from "react";
import { useLoading } from "./loading-provider";

export function LoadingLink({ onNavigate, replace, scroll, transitionTypes, ...props }: ComponentProps<typeof NextLink>) {
  const loading = useLoading();
  const anchor = useRef<HTMLAnchorElement>(null);
  return (
    <NextLink
      {...props}
      ref={anchor}
      replace={replace}
      scroll={scroll}
      transitionTypes={transitionTypes}
      onNavigate={(event) => {
        let cancelled = false;
        onNavigate?.({ preventDefault: () => {
          cancelled = true;
          event.preventDefault();
        } });
        if (!cancelled && anchor.current && loading?.navigate(anchor.current.href, { replace, scroll, transitionTypes })) {
          event.preventDefault();
        }
      }}
    />
  );
}

export function LoadingSearchForm({ onSubmit, ...props }: ComponentProps<"form">) {
  const loading = useLoading();
  const queryKey = useSearchParams().toString();
  return (
    <form
      {...props}
      key={queryKey}
      onSubmit={(event) => {
        onSubmit?.(event);
        const form = event.currentTarget;
        if (event.defaultPrevented || form.method !== "get" || (form.target && form.target !== "_self")) return;
        const destination = new URL(form.action);
        const query = new URLSearchParams();
        for (const [key, value] of new FormData(form, (event.nativeEvent as SubmitEvent).submitter)) {
          query.append(key, typeof value === "string" ? value : value.name);
        }
        destination.search = query.toString();
        if (loading?.navigate(destination.href, { scroll: true })) event.preventDefault();
      }}
    />
  );
}
