// Temporary state across game views within this page only.
const state = new Map();
export const memory = { getItem: key => state.get(key) ?? null, setItem: (key,value) => state.set(key,String(value)), removeItem: key => state.delete(key) };
