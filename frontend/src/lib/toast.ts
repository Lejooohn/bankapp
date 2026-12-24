import { writable } from 'svelte/store';

// Short confirmations of an action that succeeded. Errors stay next to the form that caused them.
export const toasts = writable<{ id: number; message: string }[]>([]);

let nextId = 0;

export function toast(message: string) {
  const id = ++nextId;
  toasts.update((list) => [...list.slice(-2), { id, message }]);
  setTimeout(() => toasts.update((list) => list.filter((item) => item.id !== id)), 3000);
}
