import { create } from 'zustand';

/** App-wide transient UI: toasts and confirm dialogs. Callable from anywhere via `toast()` / `confirm()`. */

export type ToastTone = 'default' | 'success' | 'danger';

type Toast = { id: number; message: string; tone: ToastTone };

export type ConfirmOptions = {
  title: string;
  body?: string;
  emoji?: string;
  confirmLabel: string;
  cancelLabel?: string;
  destructive?: boolean;
  onConfirm: () => void;
};

type UiState = {
  toast: Toast | null;
  dialog: ConfirmOptions | null;
  closeDialog: () => void;
};

export const useUi = create<UiState>((set) => ({
  toast: null,
  dialog: null,
  closeDialog: () => set({ dialog: null }),
}));

let toastTimer: ReturnType<typeof setTimeout> | undefined;

export function toast(message: string, tone: ToastTone = 'default') {
  if (toastTimer) clearTimeout(toastTimer);
  useUi.setState({ toast: { id: Date.now(), message, tone } });
  toastTimer = setTimeout(() => useUi.setState({ toast: null }), 2600);
}

export function confirm(options: ConfirmOptions) {
  useUi.setState({ dialog: options });
}
