import { useState, useEffect } from 'react';

export type ToastType = 'success' | 'error' | 'warning' | 'info';

export interface ToastItem {
  id: string;
  title: string;
  description?: string;
  type: ToastType;
  duration?: number;
  createdAt: number;
  exiting?: boolean;
}

type Listener = (toasts: ToastItem[]) => void;

class ToastStore {
  private toasts: ToastItem[] = [];
  private listeners: Set<Listener> = new Set();
  private timers: Map<string, ReturnType<typeof setTimeout>> = new Map();
  private exitTimers: Map<string, ReturnType<typeof setTimeout>> = new Map();

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    listener(this.toasts);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify() {
    this.listeners.forEach(listener => listener([...this.toasts]));
  }

  add(toast: Omit<ToastItem, 'id' | 'createdAt'>): string {
    const id = Math.random().toString(36).substring(2, 9);
    const newToast: ToastItem = {
      ...toast,
      id,
      duration: toast.duration ?? 4500,
      createdAt: Date.now(),
      exiting: false,
    };

    // Keep up to 5 concurrent toasts
    this.toasts = [newToast, ...this.toasts.slice(0, 4)];
    this.notify();

    this.schedule(id, newToast.duration ?? 0);

    return id;
  }

  private schedule(id: string, ms: number) {
    this.clearTimer(id);
    if (!ms || ms <= 0) return;

    this.timers.set(
      id,
      setTimeout(() => this.startExit(id), ms),
    );
  }

  private clearTimer(id: string) {
    const timeoutId = this.timers.get(id);
    if (timeoutId) clearTimeout(timeoutId);
    this.timers.delete(id);
  }

  private clearExitTimer(id: string) {
    const timeoutId = this.exitTimers.get(id);
    if (timeoutId) clearTimeout(timeoutId);
    this.exitTimers.delete(id);
  }

  /** Exit animation duration; keep in sync with the Toast transition. */
  private readonly exitMs = 220;

  private startExit(id: string) {
    this.clearTimer(id);
    this.toasts = this.toasts.map(t => t.id === id ? { ...t, exiting: true } : t);
    this.notify();

    this.clearExitTimer(id);
    // Actually remove after the exit animation completes.
    this.exitTimers.set(id, setTimeout(() => this.dismiss(id), this.exitMs));
  }

  /**
   * Public animated dismissal used by the toast close button.
   * Marks the toast as exiting so the component can play its exit transition
   * before the store removes it.
   */
  beginExit(id: string) {
    const item = this.toasts.find(t => t.id === id);
    if (!item || item.exiting) return;
    this.startExit(id);
  }

  pause(id: string) {
    this.clearTimer(id);
    this.clearExitTimer(id);
  }

  restart(id: string) {
    const item = this.toasts.find(t => t.id === id);
    if (!item) return;

    // If it was exiting, cancel the exit
    if (item.exiting) {
      this.toasts = this.toasts.map(t => t.id === id ? { ...t, exiting: false } : t);
      this.notify();
      this.clearExitTimer(id);
    }

    this.schedule(id, item.duration ?? 0);
  }

  dismiss(id?: string) {
    if (id) {
      this.clearTimer(id);
      this.clearExitTimer(id);
      this.toasts = this.toasts.filter(t => t.id !== id);
    } else {
      this.timers.forEach(timeoutId => clearTimeout(timeoutId));
      this.exitTimers.forEach(timeoutId => clearTimeout(timeoutId));
      this.timers.clear();
      this.exitTimers.clear();
      this.toasts = [];
    }
    this.notify();
  }

  success(title: string, description?: string, options?: Partial<ToastItem>): string {
    return this.add({ title, description, type: 'success', ...options });
  }

  error(title: string, description?: string, options?: Partial<ToastItem>): string {
    return this.add({ title, description, type: 'error', ...options });
  }

  warning(title: string, description?: string, options?: Partial<ToastItem>): string {
    return this.add({ title, description, type: 'warning', ...options });
  }

  info(title: string, description?: string, options?: Partial<ToastItem>): string {
    return this.add({ title, description, type: 'info', ...options });
  }
}

export const toast = new ToastStore();

export function useToasts(): ToastItem[] {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  useEffect(() => {
    return toast.subscribe(setToasts);
  }, []);

  return toasts;
}

