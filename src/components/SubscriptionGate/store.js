import { create } from "zustand";

// Whether work is locked and whether the window over it is showing.
export const useSubscriptionGate = create((set) => ({
  locked: false,
  dismissed: false, // the window was closed
  refusals: 0, // 402 answers from the API, so the gate knows to refresh
  setLocked: (locked) =>
    set((state) => (state.locked === locked ? state : { locked, dismissed: false })),
  show: () => set({ dismissed: false }),
  close: () => set({ dismissed: true }),
  refused: () => set((state) => ({ refusals: state.refusals + 1 })),
}));

/** `body` is the response JSON, or its text. PLAN_REQUIRED is not a lock: a free lab keeps working. */
export function reportRefusal(status, body) {
  if (status !== 402) return;
  let data = body;
  if (typeof body === "string") {
    try {
      data = JSON.parse(body);
    } catch {
      return;
    }
  }
  if (data?.code === "SUBSCRIPTION_EXPIRED") useSubscriptionGate.getState().refused();
}
