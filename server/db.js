// Ephemeral player store. No filesystem, database, IP address or match history.
export function createPlayerStore({ limit = 2000, ttl = 6 * 60 * 60 * 1000, now = Date.now } = {}) {
  const users = new Map();
  const teams = new Map();
  const validId = uid => typeof uid === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(uid);
  const sweep = () => { for (const [id, u] of users) if (now() - u.lastSeen >= ttl) users.delete(id); };
  function getUser(uid) {
    const u = users.get(uid);
    if (!u) return undefined;
    if (now() - u.lastSeen >= ttl) { users.delete(uid); return undefined; }
    return { nickname: u.nickname, solo_high_score: u.solo_high_score, coop_high_score: u.coop_high_score, versus_wins: u.versus_wins };
  }
  function upsertUser(uid, nickname) {
    if (!validId(uid) || typeof nickname !== 'string') return false;
    sweep();
    const u = users.get(uid) || { solo_high_score: 0, coop_high_score: 0, versus_wins: 0, nickname: '' };
    if (!users.has(uid) && users.size >= limit) users.delete(users.keys().next().value);
    u.nickname = nickname.trim().slice(0, 15) || u.nickname || 'Guest';
    u.lastSeen = now();
    users.delete(uid); users.set(uid,u);
    return true;
  }
  function updateHighScore(uid, mode, score) {
    if (!getUser(uid) || !['solo','coop'].includes(mode) || !Number.isSafeInteger(score) || score < 0 || score > 100000000) return;
    const u = users.get(uid);
    const key = mode + '_high_score';
    u[key] = Math.max(u[key], score); u.lastSeen = now();
  }
  function addVersusWin(uid) {
    if (!getUser(uid)) return;
    const u = users.get(uid); u.versus_wins = Math.min(u.versus_wins + 1, 1000000); u.lastSeen = now();
  }
  function getLeaderboards() {
    sweep();
    const rank = key => [...users.values()].filter(u=>u[key]>0).sort((a,b)=>b[key]-a[key]).slice(0,10).map(u=>({nickname:u.nickname,[key]:u[key]}));
    return { solo:rank('solo_high_score'), coop:rank('coop_high_score'), versus:rank('versus_wins') };
  }
  function teamKey(ids) {
    if (!Array.isArray(ids) || ids.length < 2 || ids.length > 8 || !ids.every(validId) || new Set(ids).size !== ids.length) return null;
    return JSON.stringify([...ids].sort());
  }
  function getTeamRecord(ids) {
    const key = teamKey(ids);
    const record = teams.get(key);
    if (!record) return 0;
    if (now() - record.lastSeen >= ttl) { teams.delete(key); return 0; }
    return record.score;
  }
  function updateTeamRecord(ids, score) {
    const key = teamKey(ids);
    if (!key || !Number.isSafeInteger(score) || score < 0 || score > 100000000) return 0;
    const high = Math.max(getTeamRecord(ids), score);
    teams.delete(key);
    if (teams.size >= limit) teams.delete(teams.keys().next().value);
    teams.set(key, { score: high, lastSeen: now() });
    return high;
  }
  return { getUser, upsertUser, updateHighScore, addVersusWin, getLeaderboards, sweep, getTeamRecord, updateTeamRecord };
}
export const { getUser, upsertUser, updateHighScore, addVersusWin, getLeaderboards, sweep, getTeamRecord, updateTeamRecord } = createPlayerStore();
