import test from 'node:test';
import assert from 'node:assert/strict';
import { applyCoopMove } from './coop.js';
import { createEmptyBoard } from '../client/src/utils/gameLogic.js';
const dot = {matrix:[[1]],colorId:1};
const room = () => ({revision:'r1', sharedBoard:createEmptyBoard(),sharedScore:0,sharedShapes:[dot,dot]});
const move = (extra={}) => ({revision:'r1',shapeIndex:0,matrix:[[1]],row:0,col:0,...extra});
test('valid move computes board and score on server',()=>{const r=room();const n=applyCoopMove(r,move());assert.equal(n.sharedBoard[0][0],1);assert.equal(n.sharedScore,10);assert.equal(n.sharedShapes.length,1);assert.equal(r.sharedBoard[0][0],0);});
test('stale concurrent action and duplicate are rejected',()=>{const r=room();Object.assign(r,applyCoopMove(r,move()),{revision:'r2'});assert.equal(applyCoopMove(r,move({row:1})),null);});
test('invalid matrix, slot and occupied cell rejected',()=>{const r=room();r.sharedBoard[0][0]=1;assert.equal(applyCoopMove(r,move()),null);assert.equal(applyCoopMove(r,move({row:1,matrix:[[1,1]]})),null);assert.equal(applyCoopMove(r,move({shapeIndex:9})),null);});
test('line clear and refill are atomic',()=>{const r=room();r.sharedShapes=[dot];r.sharedBoard[0].fill(1);r.sharedBoard[0][0]=0;const n=applyCoopMove(r,move(),()=>[dot,dot,dot]);assert.equal(n.sharedScore,110);assert.deepEqual(n.sharedBoard[0],Array(8).fill(0));assert.equal(n.sharedShapes.length,3);});

test('malformed and oversized matrices are rejected without mutation', () => {
  const r = room();
  const before = JSON.stringify(r);
  for (const matrix of [[], [[]], [null], [[true]], [['1']], [[1], [1,0]], [Array(9).fill(1)], Array.from({length:9},()=>[1])]) {
    assert.equal(applyCoopMove(r, move({matrix})), null);
  }
  assert.equal(JSON.stringify(r), before);
});

test('co-op combo is authoritative and resets on a miss', () => {
  const r = room();
  r.sharedCombo = 9;
  r.sharedBoard[0].fill(1); r.sharedBoard[0][0] = 0;
  const n = applyCoopMove(r, move({combo: 999}));
  assert.equal(n.sharedCombo, 10);
  assert.equal(n.sharedScore, 121);
  Object.assign(r, n, {revision:'r2'});
  const miss = applyCoopMove(r, move({revision:'r2', row:1}));
  assert.equal(miss.sharedCombo, 0);
  assert.equal(miss.sharedScore, 131);
});
