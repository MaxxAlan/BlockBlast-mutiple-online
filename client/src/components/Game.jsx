import React, { useState, useEffect, useRef, useCallback } from 'react';
import Board from './Board';
import { moveScore, comboMove } from '../utils/scoring.js';
import { memory } from '../utils/memory';
import Shapes from './Shapes';
import { socket, URL } from '../socket';
import {
  createEmptyBoard,
  getRandomShapes,
  canPlaceShape,
  placeShape,
  checkAndClearLines,
  checkGameOver,
  GRID_SIZE,
} from '../utils/gameLogic';
import { TRAINING_STEPS } from '../utils/trainingLogic';
import { getBestMove } from '../utils/aiLogic';
import {
  playPlaceSound,
  playClearSound,
  playGameOverSound,
  playWinSound,
} from '../utils/sounds';

export default function Game({ roomId, mode, isMobile = false, uid, roomCreator }) {
  const isCoop       = mode === 'coop';
  const isVersus     = mode === 'versus';
  const isPvE        = mode === 'pve';
  const isTraining   = mode === 'training';
  const isMultiplayer = isCoop || isVersus;
  
  const [trainingStepIdx, setTrainingStepIdx] = useState(0);
  const trainingScript = isTraining ? TRAINING_STEPS[trainingStepIdx] : null;

  // ── Game state ──────────────────────────────────────────
  const [board, setBoard]       = useState(() => {
    if (mode === 'solo') {
      const saved = memory.getItem('block_blast_solo_board');
      if (saved) return JSON.parse(saved);
    }
    return createEmptyBoard();
  });
  const [shapes, setShapes]     = useState(() => {
    if (mode === 'solo') {
      const saved = memory.getItem('block_blast_solo_shapes');
      if (saved) {
        try {
          const parsed = JSON.parse(saved);
          if (parsed && parsed.length > 0) return parsed;
        } catch(e) {}
      }
    }
    return [];
  });
  const [score, setScore]       = useState(() => {
    if (mode === 'solo') {
      const saved = memory.getItem('block_blast_solo_score');
      if (saved) return parseInt(saved, 10);
    }
    return 0;
  });
  const [combo, setCombo] = useState(() => mode === 'solo' ? Number(memory.getItem('block_blast_solo_combo')) || 0 : 0);
  const [gameOver, setGameOver] = useState(false);
  const [coopRestarting, setCoopRestarting] = useState(false);
  const [versusRestarting, setVersusRestarting] = useState(false);
  const [scorePopping, setScorePopping] = useState(false);

  // Clear animation: set of "row-col" keys currently flashing
  const [clearingCells, setClearingCells] = useState(new Set());

  // Opponent (Versus / PvE)
  const [opponent, setOpponent]                 = useState(() => ({ board: createEmptyBoard(), score: 0 }));
  const [opponentShapes, setOpponentShapes]     = useState([]);
  const [opponentGameOver, setOpponentGameOver] = useState(false);
  const [opponentLeft, setOpponentLeft]         = useState(false);

  // ── Drag state ───────────────────────────────────────────
  // dragState → React (triggers re-render for floating block matrix/active)
  // Position (x,y) is managed 100% via DOM refs — never in React state
  const [dragState, setDragState] = useState({ active: false, matrix: null, index: null });
  const dragRef = useRef({ active: false, matrix: null, index: null, x: 0, y: 0, boardRect: null, floatWidth: null, floatHeight: null });

  const [previewState, setPreviewState] = useState(null);
  const previewRef = useRef(null);

  // DOM refs
  const floatingRef   = useRef(null);
  const rafRef        = useRef(null);
  const boardRef      = useRef(board);
  const commitDropRef = useRef(null); // always-current commitShapeDrop
  boardRef.current = board;

  // Shapes ref so commitShapeDrop doesn't close over stale shapes
  const shapesRef   = useRef(shapes);
  shapesRef.current = shapes;
  // isMobile ref for mount-time effect closure
  const isMobileRef = useRef(isMobile);
  isMobileRef.current = isMobile;
  const isCoopRef = useRef(isCoop);
  isCoopRef.current = isCoop;
  const roomIdRef = useRef(roomId);
  roomIdRef.current = roomId;
  
  const lastEmitRef = useRef(0);
  const revisionRef = useRef(null);
  const pendingRef = useRef(false);
  const animationRef = useRef(false);
  const [syncReady, setSyncReady] = useState(!isMultiplayer);
  const [online, setOnline] = useState(socket.connected);
  const remoteExpiry = useRef(null);
  
  // Remote drag state for streaming
  const [remoteDrag, setRemoteDrag] = useState(null);
  const remoteDragRef = useRef(null);
  remoteDragRef.current = remoteDrag;

  // ── Init shapes ──────────────────────────────────────────
  useEffect(() => {
    if (isTraining) {
      const ts = TRAINING_STEPS[0];
      setBoard(ts.board || createEmptyBoard());
      setShapes(ts.shapes);
      setTrainingStepIdx(0);
    } else if (isCoop && roomId) {
      // Requested after listeners are installed.
    } else if (!isCoop) {
      if (mode === 'solo') {
        setShapes(prev => {
          if (!prev || prev.length === 0) {
            const loadedScore = parseInt(memory.getItem('block_blast_solo_score') || '0', 10);
            return getRandomShapes(3, loadedScore);
          }
          return prev;
        });
      } else {
        setShapes(getRandomShapes(3, 0));
      }
      if (isPvE) setOpponentShapes(getRandomShapes(3, 0));
    }
  }, [isPvE, isCoop, isTraining, roomId, mode]);

  // ── Temporary Solo State (Page Memory) ───────────────────────────
  useEffect(() => {
    if (mode === 'solo') {
      if (!gameOver && shapes && shapes.length > 0) {
        memory.setItem('block_blast_solo_board', JSON.stringify(board));
        memory.setItem('block_blast_solo_shapes', JSON.stringify(shapes));
        memory.setItem('block_blast_solo_score', score.toString());
        memory.setItem('block_blast_solo_combo', String(combo));
      } else if (gameOver) {
        memory.removeItem('block_blast_solo_board');
        memory.removeItem('block_blast_solo_shapes');
        memory.removeItem('block_blast_solo_score');
        memory.removeItem('block_blast_solo_combo');
      }
    }
  }, [board, shapes, score, combo, mode, gameOver]);

  // ── Score pop animation ──────────────────────────────────
  const prevScore = useRef(score);
  useEffect(() => {
    if (score !== prevScore.current) {
      setScorePopping(true);
      const t = setTimeout(() => setScorePopping(false), 450);
      prevScore.current = score;
      return () => clearTimeout(t);
    }
  }, [score]);


  // ── Socket listeners ─────────────────────────────────────
  useEffect(() => {
    if (!isMultiplayer) return;
    if (isVersus) {
      socket.on('versus_state', data => {
        if (!data?.revision || !data.board || !data.shapes) return;
        revisionRef.current = data.revision;
        pendingRef.current = false;
        boardRef.current = data.board;
        shapesRef.current = data.shapes;
        setBoard(data.board); setShapes(data.shapes); setScore(data.score); setCombo(data.combo ?? 0);
        setGameOver(data.gameOver); setSyncReady(true);
      });
      socket.on('opponent_update', (data) => setOpponent({ board: data.board, score: data.score }));
      socket.on('opponent_game_over', () => setOpponentGameOver(true));
      socket.on('versus_restarting_soon', () => setVersusRestarting(true));
      socket.on('versus_restart_now', () => {
        animationRef.current = false;
        setBoard(createEmptyBoard());
        setScore(0);
        setCombo(0);
        setShapes(getRandomShapes(3));
        setGameOver(false);
        setOpponentGameOver(false);
        setSyncReady(false);
        revisionRef.current = null;
        setVersusRestarting(false);
        setOpponent({ board: createEmptyBoard(), score: 0 });
      });
    }
    if (isCoop) {
      const applySnapshot = data => {
        if (!data || data.roomId !== roomId || !data.revision || !data.board || !data.shapes) return;
        revisionRef.current = data.revision;
        pendingRef.current = false;
        boardRef.current = data.board;
        shapesRef.current = data.shapes;
        setBoard(data.board);
        setScore(data.score ?? 0);
        setCombo(data.combo ?? 0);
        setShapes(data.shapes);
        setGameOver(checkGameOver(data.board, data.shapes));
        setCoopRestarting(false);
        setSyncReady(true);
        clearTimeout(remoteExpiry.current);
        setRemoteDrag(null);
      };
      socket.on('coop_init_state', applySnapshot);
      socket.on('coop_board_update', applySnapshot);
      socket.on('coop_drag_stream', data => {
        if (data.roomId !== roomId || data.revision !== revisionRef.current) return;
        setRemoteDrag(data);
        clearTimeout(remoteExpiry.current);
        remoteExpiry.current = setTimeout(() => setRemoteDrag(null), 1200);
      });
      socket.on('coop_drag_stream_end', () => { clearTimeout(remoteExpiry.current); setRemoteDrag(null); });
      socket.on('coop_restarting_soon', () => {
        setCoopRestarting(true);
      });
    }
    const requestSync = () => {
      setOnline(true);
      setOpponentLeft(false);
      if (isCoop) { setSyncReady(false); socket.emit('coop_request_init', roomId); }
      if (isVersus) { setSyncReady(false); socket.emit('versus_authoritative_ready', roomId); }
    };
    const disconnected = () => { setOnline(false); setSyncReady(false); pendingRef.current = false; setRemoteDrag(null); };
    socket.on('connect', requestSync);
    socket.on('disconnect', disconnected);
    if (socket.connected) requestSync();
    socket.on('opponent_left', () => { setOpponentLeft(true); });
    return () => {
      socket.off('versus_state');
      socket.off('opponent_update');
      socket.off('opponent_game_over');
      socket.off('versus_restarting_soon');
      socket.off('versus_restart_now');
      socket.off('coop_init_state');
      socket.off('coop_board_update');
      socket.off('coop_shapes_update');
      socket.off('coop_restarting_soon');
      socket.off('coop_drag_stream');
      socket.off('coop_drag_stream_end');
      socket.off('opponent_left');
      socket.off('connect', requestSync);
      socket.off('disconnect', disconnected);
      clearTimeout(remoteExpiry.current);
    };
  }, [isMultiplayer, isVersus, isCoop, roomId]);

  // ── AI PvE loop ──────────────────────────────────────────
  useEffect(() => {
    if (!isPvE || opponentGameOver || gameOver) return;
    const timer = setTimeout(() => {
      const move = getBestMove(opponent.board, opponentShapes);
      if (!move) { setOpponentGameOver(true); return; }
      const shapeColor = opponentShapes[move.shapeIndex]?.colorId || 1;
      let newBoard = placeShape(opponent.board, move.matrix, shapeColor, move.row, move.col);
      const { newBoard: cleared, linesCleared } = checkAndClearLines(newBoard);
      const aiCombo = comboMove(move.matrix, linesCleared, opponent.combo ?? 0);
      const newScore = opponent.score + aiCombo.points;
      const ns = [...opponentShapes]; ns.splice(move.shapeIndex, 1);
      const upcoming = ns.length === 0 ? getRandomShapes(3) : ns;
      setOpponent({ board: cleared, score: newScore, combo: aiCombo.streak });
      setOpponentShapes(upcoming);
      if (checkGameOver(cleared, upcoming)) setOpponentGameOver(true);
    }, 2000);
    return () => clearTimeout(timer);
  }, [isPvE, opponent, opponentShapes, opponentGameOver, gameOver]);

  // ── Submit Score to DB ───────────────────────────────────
  // Fetch initial high score from server on mount
  useEffect(() => {
    if (uid && mode && !isTraining) {
      fetch(`${URL}/api/user/${uid}`)
        .then(r => { if (!r.ok) throw new Error('Score API unavailable'); return r.json(); })
        .then(data => {
          if (mode === 'solo') setMaxScore(prev => Math.max(prev, data.solo_high_score || 0));
          if (mode === 'coop') setMaxScore(prev => Math.max(prev, data.coop_high_score || 0));
        })
        .catch(console.error);
    }
  }, [uid, mode]);

  // Real-time tracking so if player closes window, highest score reflects immediately.
  useEffect(() => {
    if (uid && score > 0) {
      if (!isVersus && !isPvE && !isTraining) {
        socket.emit('submit_score', { uid, mode, score });
      }
    }
  }, [score, uid, mode, isVersus, isPvE, isTraining]);

  useEffect(() => {
    if (isVersus && opponentGameOver && uid) {
      socket.emit('submit_score', { uid, mode: 'versus' });
      playWinSound();
    }
  }, [opponentGameOver, isVersus, uid]);

  // Theme based on score (removed) - blocks now keep their classic intrinsic 3D UI colors.

  // ── Drag helpers ─────────────────────────────────────────
  const rotateMatrix = (m) => m[0].map((_, ci) => m.map(row => row[ci]).reverse());

  const handleSoloRestart = () => {
    setBoard(createEmptyBoard());
    setScore(0);
        setCombo(0);
    setShapes(getRandomShapes(3));
    setGameOver(false);
    if (isPvE) {
      setOpponent({ board: createEmptyBoard(), score: 0 });
      setOpponentShapes(getRandomShapes(3));
      setOpponentGameOver(false);
    }
    if (mode === 'solo') {
      memory.removeItem('block_blast_solo_score');
        memory.removeItem('block_blast_solo_combo');
      memory.removeItem('block_blast_solo_board');
      memory.removeItem('block_blast_solo_shapes');
    }
  };

  const moveFloating = (x, y) => {
    const el = floatingRef.current;
    if (!el) return;
    const lift = isMobileRef.current ? 48 : 12;
    el.style.transform = `translate(calc(${x}px - 50%), calc(${y - lift}px - 100%))`;
  };

  useEffect(() => {
    const hitTest = (x, y) => {
      const drag = dragRef.current;
      const grid = document.querySelector('.grid-container:not(.opponent-grid)');
      const first = grid?.querySelector('[data-row="0"][data-col="0"]');
      const second = grid?.querySelector('[data-row="0"][data-col="1"]');
      const below = grid?.querySelector('[data-row="1"][data-col="0"]');
      if (!first || !second || !below || !drag.matrix) return null;
      const cell = first.getBoundingClientRect();
      const dx = second.getBoundingClientRect().left - cell.left;
      const dy = below.getBoundingClientRect().top - cell.top;
      if (dx <= 0 || dy <= 0) return null;
      const lift = isMobileRef.current ? 48 : 12;
      const width = floatingRef.current?.offsetWidth || drag.matrix[0].length * dx;
      const height = floatingRef.current?.offsetHeight || drag.matrix.length * dy;
      const col = Math.round((x - width / 2 - cell.left) / dx);
      const row = Math.round((y - lift - height - cell.top) / dy);
      if (!canPlaceShape(boardRef.current, drag.matrix, row, col)) return null;
      return { matrix: drag.matrix, row, col, colorId: drag.colorId };
    };
    const renderMove = (x, y) => {
      moveFloating(x, y);
      const pr = hitTest(x, y);
      const old = previewRef.current;
      previewRef.current = pr;
      if (old?.row !== pr?.row || old?.col !== pr?.col || old?.matrix !== pr?.matrix) setPreviewState(pr);
      const drag = dragRef.current;
      const now = Date.now();
      if (isCoopRef.current && socket.connected && now - lastEmitRef.current >= 50) {
        lastEmitRef.current = now;
        socket.volatile.emit('coop_drag_move', { roomId: roomIdRef.current, revision: drag.revision, shapeIndex: drag.index, matrix: drag.matrix, previewRow: pr?.row ?? null, previewCol: pr?.col ?? null });
      }
    };
    const onMove = e => {
      const drag = dragRef.current;
      if (!drag.active || e.pointerId !== drag.pointerId) return;
      drag.x = e.clientX; drag.y = e.clientY;
      cancelAnimationFrame(rafRef.current);
      rafRef.current = requestAnimationFrame(() => renderMove(drag.x, drag.y));
    };
    const finish = (e, commit) => {
      const drag = dragRef.current;
      if (!drag.active || (e?.pointerId != null && e.pointerId !== drag.pointerId)) return;
      cancelAnimationFrame(rafRef.current);
      const pr = commit ? hitTest(e.clientX, e.clientY) : null;
      drag.active = false;
      document.body.classList.remove('dragging');
      if (drag.target?.hasPointerCapture?.(drag.pointerId)) drag.target.releasePointerCapture(drag.pointerId);
      setDragState({ active: false, matrix: null, index: null });
      previewRef.current = null; setPreviewState(null);
      if (isCoopRef.current && socket.connected) socket.emit('coop_drag_end', roomIdRef.current);
      if (pr && (!isCoopRef.current || drag.revision === revisionRef.current)) commitDropRef.current?.(drag.matrix, drag.index, pr.row, pr.col);
    };
    const onUp = e => finish(e, true);
    const onCancel = e => finish(e, false);
    const onHidden = () => { if (document.hidden) onCancel(); };
    const onRotate = e => {
      const drag = dragRef.current;
      if (!drag.active || (e.type !== 'contextmenu' && e.code !== 'Space')) return;
      e.preventDefault();
      drag.matrix = rotateMatrix(drag.matrix);
      setDragState(prev => ({ ...prev, matrix: drag.matrix }));
      cancelAnimationFrame(rafRef.current);
      rafRef.current = requestAnimationFrame(() => renderMove(drag.x, drag.y));
    };
    const events = {pointermove:onMove,pointerup:onUp,pointercancel:onCancel,lostpointercapture:onCancel,blur:onCancel,resize:onCancel,contextmenu:onRotate,keydown:onRotate};
    Object.entries(events).forEach(([name,handler])=>window.addEventListener(name,handler));
    document.addEventListener('visibilitychange', onHidden);
    socket.on('disconnect', onCancel);
    return () => {
      onCancel();
      Object.entries(events).forEach(([name,handler])=>window.removeEventListener(name,handler));
      document.removeEventListener('visibilitychange', onHidden);
      socket.off('disconnect', onCancel);
    };
  }, []);

  // ── Drag start ───────────────────────────────────────────
  const handleDragStart = useCallback((e, shape, index) => {
    if (gameOver || dragRef.current.active || animationRef.current || pendingRef.current || e.isPrimary === false || e.button !== 0) return;
    if (isMultiplayer && (!socket.connected || versusRestarting)) return;
    if (isMultiplayer && (!syncReady || coopRestarting || versusRestarting)) return;

    // Prevent text selection and default browser drag if cancelable
    if (e.cancelable) e.preventDefault();
    const matrix = shape.matrix || shape;
    const colorId = shape.colorId || 1;
    document.body.classList.add('dragging');
    const x = e.clientX ?? e.touches?.[0]?.clientX ?? 0;
    const y = e.clientY ?? e.touches?.[0]?.clientY ?? 0;

    // Set ref FIRST (handlers check this synchronously)
    dragRef.current = { active: true, matrix, index, colorId, x, y, pointerId: e.pointerId, target: e.currentTarget, revision: revisionRef.current };
    e.currentTarget.setPointerCapture?.(e.pointerId);
    // Trigger React render (show floating block with correct matrix)
    setDragState({ active: true, matrix, index, colorId });
  }, [gameOver, isMultiplayer, isCoop, syncReady, coopRestarting, versusRestarting]);

  // Once floating block renders, update its position from dragRef if needed
  const setFloatingRef = useCallback((el) => {
    floatingRef.current = el;
    if (el && dragRef.current.active) {
      const { x, y } = dragRef.current;
      moveFloating(x, y);
    }
  }, []);

  // ── Commit shape drop (with clear animation) ─────────────
  const commitShapeDrop = useCallback((shapeMatrix, shapeIndex, startRow, startCol) => {
    if (!shapesRef.current[shapeIndex] || !canPlaceShape(boardRef.current, shapeMatrix, startRow, startCol)) return;
    if (isVersus) {
      if (!socket.connected || pendingRef.current || !revisionRef.current) return;
      pendingRef.current = true;
      socket.timeout(4000).emit('versus_place_block', {roomId, revision:revisionRef.current, shapeIndex, matrix:shapeMatrix, row:startRow, col:startCol}, (err,result) => {
        pendingRef.current = false;
        if (!err && result?.ok) playPlaceSound();
        else if (socket.connected) socket.emit('versus_authoritative_ready', roomId);
      });
      return;
    }
    if (isCoop) {
      if (!socket.connected || pendingRef.current || !revisionRef.current) return;
      pendingRef.current = true;
      socket.timeout(4000).emit('coop_place_block', { roomId, revision: revisionRef.current, shapeIndex, matrix: shapeMatrix, row: startRow, col: startCol }, (err, result) => {
        pendingRef.current = false;
        if (err || !result?.ok) {
          if (socket.connected) { setSyncReady(false); socket.emit('coop_request_init', roomId); }
        } else playPlaceSound();
      });
      return;
    }
    const currentBoard = boardRef.current;
    const colorId = shapesRef.current[shapeIndex]?.colorId || 1;
    let placed = placeShape(currentBoard, shapeMatrix, colorId, startRow, startCol);



    // Find which rows/cols will be cleared BEFORE clearing
    const rowsToClear = [];
    const colsToClear = [];
    for (let r = 0; r < GRID_SIZE; r++) {
      if (placed[r].every(c => c > 0)) rowsToClear.push(r);
    }
    for (let c = 0; c < GRID_SIZE; c++) {
      let full = true;
      for (let r = 0; r < GRID_SIZE; r++) { if (placed[r][c] === 0) { full = false; break; } }
      if (full) colsToClear.push(c);
    }

    const linesCleared = rowsToClear.length + colsToClear.length;

    // Play placement sound
    playPlaceSound();

    if (linesCleared > 0) {
      // Build set of all cells to flash
      const flashSet = new Set();
      rowsToClear.forEach(r => {
        for (let c = 0; c < GRID_SIZE; c++) flashSet.add(`${r}-${c}`);
      });
      colsToClear.forEach(c => {
        for (let r = 0; r < GRID_SIZE; r++) flashSet.add(`${r}-${c}`);
      });

      // Show placed board first (with the new blocks)
      animationRef.current = true;
      setBoard(placed);

      // After 1 frame, start flash animation
      requestAnimationFrame(() => {
        setClearingCells(flashSet);
        playClearSound(linesCleared);

        // After animation completes, apply the actual clear
        setTimeout(() => {
          animationRef.current = false;
          setClearingCells(new Set());
          const { newBoard: cleared } = checkAndClearLines(placed);
          setBoard(cleared);
          
          const nextCombo = comboMove(shapeMatrix, linesCleared, combo);
          const newScoreValue = score + (isTraining ? moveScore(shapeMatrix, linesCleared) : nextCombo.points);
          setCombo(isTraining ? 0 : nextCombo.streak);
          setScore(newScoreValue);
          
          setShapes(prev => {
            let upcoming;
            if (isTraining && trainingScript?.goal !== 'GRADUATE') {
               const stepComplete = (trainingScript.goal === 'DROP_ANY' || (trainingScript.goal === 'CLEAR_LINE' && linesCleared > 0));
               if (stepComplete) {
                  const nextIdx = trainingStepIdx + 1;
                  const nextScript = TRAINING_STEPS[nextIdx];
                  if (nextScript) {
                     setTimeout(() => setTrainingStepIdx(nextIdx), 0);
                     if (nextScript.board) setTimeout(() => setBoard(nextScript.board), 0);
                     upcoming = nextScript.shapes || getRandomShapes(3, newScoreValue);
                  }
               } else {
                  setTimeout(() => setBoard(trainingScript.board), 0);
                  upcoming = trainingScript.shapes;
               }
            } else {
               const nsShapes = [...prev];
               nsShapes.splice(shapeIndex, 1);
               upcoming = nsShapes.length === 0 ? getRandomShapes(3, newScoreValue) : nsShapes;
            }
            
            if (upcoming && upcoming.length > 0 && checkGameOver(cleared, upcoming)) {
              setGameOver(true);
              playGameOverSound();
              socket.emit('log_game_over', { uid, mode, score: newScoreValue });
              if (isVersus) socket.emit('game_over', roomId);
            }
            return upcoming || [];
          });
        }, 380);
      });
    } else {
      // No lines to clear — instant update
      setBoard(placed);
      
      const newScoreValue = score + moveScore(shapeMatrix);
      setCombo(0);
      setScore(newScoreValue);
      
      setShapes(prev => {
        let upcoming;
        if (isTraining && trainingScript?.goal !== 'GRADUATE') {
           const stepComplete = (trainingScript.goal === 'DROP_ANY'); // linesCleared is 0 here
           if (stepComplete) {
              const nextIdx = trainingStepIdx + 1;
              const nextScript = TRAINING_STEPS[nextIdx];
              if (nextScript) {
                 setTimeout(() => setTrainingStepIdx(nextIdx), 0);
                 if (nextScript.board) setTimeout(() => setBoard(nextScript.board), 0);
                 upcoming = nextScript.shapes || getRandomShapes(3, newScoreValue);
              }
           } else {
              setTimeout(() => setBoard(trainingScript.board), 0);
              upcoming = trainingScript.shapes;
           }
        } else {
           const nsShapes = [...prev];
           nsShapes.splice(shapeIndex, 1);
           upcoming = nsShapes.length === 0 ? getRandomShapes(3, newScoreValue) : nsShapes;
        }
        
        if (upcoming && upcoming.length > 0 && checkGameOver(placed, upcoming)) {
          setGameOver(true);
          playGameOverSound();
          socket.emit('log_game_over', { uid, mode, score: newScoreValue });
          if (isVersus) socket.emit('game_over', roomId);
        }
        return upcoming || [];
      });
    }
  }, [isCoop, isVersus, roomId, score, combo, isTraining, trainingScript, trainingStepIdx, uid, mode]);
  // Keep ref in sync so the mount-time useEffect closure can call latest version
  commitDropRef.current = commitShapeDrop;

  // Win sound when opponent loses
  useEffect(() => {
    if (isVersus && opponentGameOver) playWinSound();
  }, [isVersus, opponentGameOver]);

  // ── Labels ───────────────────────────────────────────────
  const myLabel      = isCoop ? '🤝 Bảng Chung (Co-op)' : isTraining ? '🎓 Bảng Khởi Động' : 'Mục Tiêu';
  const opLabel      = isPvE  ? '🤖 BOT AI'              : '⚔️ Đối Thủ';
  const showOpponent = isVersus || isPvE;

  // Track max high score locally for display
  const [maxScore, setMaxScore] = useState(0);
  useEffect(() => { if (score > maxScore) setMaxScore(score); }, [score, maxScore]);

  return (
    <div style={{width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center'}}>
      {/* ── CLASSIC BLOCK BLAST HEADER ── */}
      <div className="game-dynamic-header">
         <div className="game-top-row">
           <div className="crown-score">
             <span role="img" aria-label="crown">👑</span> 
             {maxScore}
           </div>
         </div>
         <div className="center-huge-score">{score}</div>
         {!isTraining && combo > 0 && <div role="status" aria-live="polite" style={{textAlign: "center"}}>Combo ×{combo}</div>}
      </div>

    <div className={`game-area ${isMobile ? 'game-area--mobile' : ''}`}>

      {/* ─── OPPONENT ─── */}
      {showOpponent && (
        <div className="player-section opponent">
          <div className="player-header">
            <span className="player-name">{opLabel}</span>
            <div className="score-board">🏆 <span>{opponent?.score || 0}</span></div>
          </div>
          {opponentGameOver && (
            <div className="game-status-banner game-status-banner--opponent">✅ ĐỐI THỦ ĐÃ THUA!</div>
          )}
          <Board board={opponent?.board || createEmptyBoard()} isOpponent={true} clearingCells={new Set()} />
          {isPvE && !opponentGameOver && !isMobile && (
            <Shapes shapes={opponentShapes} draggedIndex={null} onDragStart={() => {}} isMobile={false} />
          )}
        </div>
      )}

      {/* ─── PLAYER ─── */}
      <div className="player-section" style={{ position: 'relative' }}>
        {isTraining && trainingScript && (
          <div className="training-banner">
            <span className="training-icon">💡</span>
            <span className="training-text">{trainingScript.message}</span>
          </div>
        )}
        {showOpponent && <div style={{color: 'var(--text-muted)', fontSize: '0.9rem', marginBottom: '-0.5rem', alignSelf: 'flex-start'}}>{myLabel}</div>}
        {isCoopRef.current && <div style={{color: 'var(--c-mint)', fontSize: '0.9rem', marginBottom: '-0.5rem', fontWeight: 'bold'}}>🤝 {roomCreator ? `Phòng của ${roomCreator}` : 'Bảng Chiến Dịch Chung'}</div>}
        {isVersus && <div style={{color: 'var(--danger-color)', fontSize: '0.9rem', marginBottom: '-0.5rem', fontWeight: 'bold'}}>⚔️ {roomCreator ? `Phòng của ${roomCreator}` : 'Bảng Thách Đấu'}</div>}

        {gameOver && (
          <div className="game-status-banner game-status-banner--lose" style={{ flexDirection: 'column', gap: '0.5rem', padding: '1rem' }}>
            <div>💥 HẾT CHỖ! {isCoop ? 'ĐỘI BẠN ĐÃ THUA' : 'BẠN ĐÃ THUA'}</div>
            {isCoop && !coopRestarting && (
              <button 
                className="btn btn-primary" 
                style={{ padding: '0.4rem 1rem', fontSize: '0.9rem', marginTop: '0.5rem' }}
                onClick={() => socket.emit('coop_request_restart', roomId)}
              >
                🔄 Chơi Lại Trận Mới
              </button>
            )}
            {isCoop && coopRestarting && (
                <div style={{fontSize: '0.85rem', color: 'var(--c-yellow)', marginTop: '0.2rem'}}>
                  Đồng đội muốn chơi lại, tự động vào trận sau 3s...
                </div>
            )}
            {(!isMultiplayer || isPvE) && (
              <button 
                className="btn btn-primary" 
                style={{ padding: '0.4rem 1rem', fontSize: '0.9rem', marginTop: '0.5rem' }}
                onClick={handleSoloRestart}
              >
                🔄 Chơi Lại Trận Mới
              </button>
            )}
            {isVersus && !versusRestarting && (
              <button 
                className="btn btn-primary" 
                style={{ padding: '0.4rem 1rem', fontSize: '0.9rem', marginTop: '0.5rem' }}
                onClick={() => socket.emit('versus_request_restart', roomId)}
              >
                🔄 Tái Đấu (Chơi Lại)
              </button>
            )}
            {isVersus && versusRestarting && (
                <div style={{fontSize: '0.85rem', color: 'var(--c-yellow)', marginTop: '0.2rem'}}>
                  Đối thủ muốn tái đấu, tự động vào trận sau 3s...
                </div>
            )}
          </div>
        )}

        {isVersus && opponentGameOver && (
          <div className="game-status-banner game-status-banner--win" style={{ flexDirection: 'column', gap: '0.5rem', padding: '1rem' }}>
            <div>🎉 BẠN ĐÃ THẮNG!</div>
            {!versusRestarting && (
              <button 
                className="btn btn-primary" 
                style={{ padding: '0.4rem 1rem', fontSize: '0.9rem', marginTop: '0.5rem' }}
                onClick={() => socket.emit('versus_request_restart', roomId)}
              >
                🔄 Tái Đấu (Chơi Lại)
              </button>
            )}
            {versusRestarting && (
                <div style={{fontSize: '0.85rem', color: 'var(--c-yellow)', marginTop: '0.2rem'}}>
                  Đối thủ muốn tái đấu, tự động vào trận sau 3s...
                </div>
            )}
          </div>
        )}

        {opponentLeft && (
          <div className="game-status-banner game-status-banner--opponent">Đồng đội / Đối thủ đã thoát!</div>
        )}

        {isMultiplayer && (!online || !syncReady) && <div role="status" className="game-status-banner">Đang đồng bộ lại kết nối…</div>}
        <div className="board-and-shapes">
          <Board
            board={board}
            isOpponent={false}
            previewState={
              dragState.active ? previewState : (remoteDrag?.previewRow != null ? { matrix: remoteDrag.matrix, row: remoteDrag.previewRow, col: remoteDrag.previewCol, colorId: remoteDrag.colorId } : null)
            }
            clearingCells={clearingCells}
          />

          {!gameOver && (
            <Shapes
              shapes={shapes}
              onDragStart={handleDragStart}
              draggedIndex={dragState.index}
              isMobile={isMobile}
            />
          )}
        </div>
      </div>

      {/* ─── FLOATING DRAG CLONE ─── */}
      {dragState.active && dragState.matrix && (
        <div
          ref={setFloatingRef}
          className={`floating-block ${isMobile ? 'floating-block--mobile' : ''}`}
          // No style prop here — transform is managed ENTIRELY via DOM in moveFloating()
          // React will never override el.style.transform since it's not in style prop
        >
          {dragState.matrix.map((row, rIdx) => (
            <div key={rIdx} className="shape-row">
              {row.map((cell, cIdx) => (
                <div key={cIdx} className={`floating-cell ${cell === 0 ? 'empty' : `color-${dragState.colorId}`}`} />
              ))}
            </div>
          ))}
        </div>
      )}

      {/* Remote preview uses shared board coordinates. */}
    </div>
    </div>
  );
}
