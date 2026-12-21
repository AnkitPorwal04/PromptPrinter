"use client";

import { createContext, useContext } from "react";

// The access to the toasts, separate from toast.tsx: whoever only reports doesn't load the display with mascot and motion, also not
// on public pages that have no ToastProvider.

export type ToastVariant = "default" | "success" | "error";

export type ToastInput = { title: string; description?: string; variant?: ToastVariant };

export type ToastContextValue = { toast: (t: ToastInput) => void };

export const ToastContext = createContext<ToastContextValue | null>(null);

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used within <ToastProvider>");
  return ctx;
}

/** Like useToast, but null without provider: for building blocks that also stand on public pages. */
export function useOptionalToast(): ToastContextValue | null {
  return useContext(ToastContext);
}
