import { create } from "zustand";

// Whether the online payment modal (./index.jsx, mounted once in ContainerV2) is showing.
// Open it from anywhere with useRenewPlan.getState().show().
// Kept in its own file so index.jsx exports only a component and hot-reloads cleanly in development.
export const useRenewPlan = create((set) => ({
  open: false,
  show: () => set({ open: true }),
  close: () => set({ open: false }),
}));
