import test from 'node:test';
import assert from 'node:assert/strict';
import { createPlayerStore } from './db.js';
test('RAM scores reset with a new store; public leaderboard only exposes nickname and score',()=>{
 const s=createPlayerStore(); s.upsertUser('a','Alice'); s.updateHighScore('a','solo',42); s.updateHighScore('a','solo',10); s.addVersusWin('a');
 assert.deepEqual(s.getLeaderboards(),{solo:[{nickname:'Alice',solo_high_score:42}],coop:[],versus:[{nickname:'Alice',versus_wins:1}]});
 assert.equal(createPlayerStore().getUser('a'),undefined);
});
test('store limits and expiration',()=>{let t=0;const s=createPlayerStore({limit:2,ttl:100,now:()=>t});s.upsertUser('a','A');s.upsertUser('b','B');s.upsertUser('c','C');assert.equal(s.getUser('a'),undefined);t=101;s.sweep();assert.equal(s.getUser('c'),undefined);});
test('invalid and unknown scores are ignored',()=>{const s=createPlayerStore();s.upsertUser('a','A');for(const v of [-1,NaN,Infinity,1.5,100000001])s.updateHighScore('a','solo',v);s.updateHighScore('unknown','solo',10);assert.deepEqual(s.getLeaderboards(),{solo:[],coop:[],versus:[]});});

test('team records are order independent, roster specific and expire',()=>{let t=0;const s=createPlayerStore({ttl:100,now:()=>t});assert.equal(s.updateTeamRecord(['a','b'],500),500);assert.equal(s.getTeamRecord(['b','a']),500);assert.equal(s.getTeamRecord(['a','c']),0);assert.equal(s.updateTeamRecord(['a','b'],10),500);assert.equal(s.updateTeamRecord(['a','a'],900),0);t=101;assert.equal(s.getTeamRecord(['a','b']),0);});
