import { create } from "zustand";

// undefined: not checked yet, so no work screen opens. null: this PC's data is this lab's.
// An object { patients, visits, unsent }: the PC holds another lab's data.
export const useSwitchLab = create(() => ({ otherLab: undefined }));
