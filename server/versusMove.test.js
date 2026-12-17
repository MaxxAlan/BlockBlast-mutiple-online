import test from 'node:test';
import assert from 'node:assert/strict';
import { createVersusState, applyVersusMove } from './versusMove.js';
const dot = {matrix:[[1]],colorId:1};
const refill = () => [dot,dot,dot];
test('versus derives score and board from server state and rejects replay', () => {
  const state = createVersusState(refill);
  const action = {revision:state.revision,shapeIndex:0,row:0,col:0,matrix:[[1]],score:999999};
  const next = applyVersusMove(state,action,refill);
  assert.equal(next.score,10);
  assert.equal(next.board[0][0],1);
  assert.equal(state.board[0][0],0);
  assert.equal(applyVersusMove(next,action,refill),null);
  assert.equal(applyVersusMove({...state,gameOver:true},action,refill),null);
  assert.equal(applyVersusMove(state,{...action,matrix:[[1,1]]},refill),null);
});
