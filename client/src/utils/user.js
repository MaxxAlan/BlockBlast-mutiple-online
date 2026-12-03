// Page-scoped identity: reload/close clears it. No cookies or browser storage.
const uid = 'player_' + (globalThis.crypto?.randomUUID?.() || Math.random().toString(36).slice(2));
let nickname = '';
export const getUID = () => uid;
export const getNickname = () => nickname;
export const setNickname = name => { nickname = String(name).trim().slice(0,15); };
