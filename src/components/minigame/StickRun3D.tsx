import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import {
  ArrowDown,
  ArrowUp,
  Download,
  LogOut,
  Play,
  RotateCcw,
  Smartphone,
  Square,
  Trophy,
  Video,
  X,
} from 'lucide-react';
import type {
  RobotRunAccount,
  RobotRunScore,
} from '../../hooks/useRobotRunLeaderboard';

interface StickRun3DProps {
  account: RobotRunAccount | null;
  topScores: RobotRunScore[];
  videoShowcaseMode?: boolean;
  autoRecord?: boolean;
  verticalVideo?: boolean;
  onAuth: (
    mode: 'register' | 'login',
    playerName: string,
    password: string
  ) => Promise<{ ok: boolean; error?: string; account?: RobotRunAccount }>;
  onLogout: () => void;
  onSubmitScore: (score: number) => void;
  onClose: () => void;
}

type ObstacleKind =
  | 'spike'
  | 'double_spike'
  | 'high'
  | 'high_tall'
  | 'double'
  | 'step_low'
  | 'step_high';
type GamePhase = 'ready' | 'playing' | 'gameover';

interface ObstacleSlot {
  active: boolean;
  kind: ObstacleKind;
  x: number;
  width: number;
  minY: number;
  maxY: number;
  platformTopY: number | null;
  platformHalfW: number;
  passed: boolean;
}

interface GameHudRefs {
  scoreEl: HTMLSpanElement | null;
  speedEl: HTMLSpanElement | null;
}

interface RunnerControls {
  jumpQueued: boolean;
  duckHeld: boolean;
}

const BEST_SCORE_KEY = 'portfolio_robotrun_best_v1';
const PLAYER_NAME_KEY = 'portfolio_robotrun_player_name_v1';
const POOL_SIZE = 18;
const LEVEL_SEED = 20261129;
const INITIAL_SPAWN_DIST = 9.5;
const RUNNER_X = -4.2;
const GRAVITY = 38;
const JUMP_VY = 13.8;
const DOUBLE_JUMP_VY = 13.2;

/** Deterministic PRNG (Mulberry32) so every player gets the exact same course */
function createSeededRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function readBestScore(): number {
  if (typeof window === 'undefined') return 0;
  try {
    return Number(window.localStorage.getItem(BEST_SCORE_KEY) || '0') || 0;
  } catch {
    return 0;
  }
}

function saveBestScore(score: number) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(BEST_SCORE_KEY, String(Math.floor(score)));
  } catch {
    // ignore storage errors
  }
}

function readSavedPlayerName(): string {
  if (typeof window === 'undefined') return '';
  try {
    return window.localStorage.getItem(PLAYER_NAME_KEY) || '';
  } catch {
    return '';
  }
}

function savePlayerName(name: string) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PLAYER_NAME_KEY, name.trim());
  } catch {
    // ignore storage errors
  }
}

interface RunnerWorldProps {
  phase: GamePhase;
  runKey: number;
  videoShowcaseMode?: boolean;
  controlsRef: React.MutableRefObject<RunnerControls>;
  hudRefs: React.MutableRefObject<GameHudRefs>;
  manualOverrideRef: React.MutableRefObject<boolean>;
  onGameOver: (finalScore: number) => void;
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function RunnerWorld({
  phase,
  runKey,
  videoShowcaseMode = false,
  controlsRef,
  hudRefs,
  manualOverrideRef,
  onGameOver,
}: RunnerWorldProps) {
  const runnerGroupRef = useRef<THREE.Group>(null);
  const bodyPivotRef = useRef<THREE.Group>(null);
  const leftLegRef = useRef<THREE.Mesh>(null);
  const rightLegRef = useRef<THREE.Mesh>(null);
  const leftArmRef = useRef<THREE.Mesh>(null);
  const rightArmRef = useRef<THREE.Mesh>(null);
  const jumpRingRef = useRef<THREE.Mesh>(null);

  const stripeRefs = useRef<Array<THREE.Mesh | null>>([]);
  const pillarRefs = useRef<Array<THREE.Group | null>>([]);
  const endCardRef = useRef<THREE.Group>(null);

  const endCardTexture = useMemo(() => {
    if (!videoShowcaseMode || typeof document === 'undefined') return null;
    const c = document.createElement('canvas');
    c.width = 1024;
    c.height = 576;
    const ctx = c.getContext('2d');
    if (ctx) {
      const grad = ctx.createLinearGradient(0, 0, 1024, 576);
      grad.addColorStop(0, 'rgba(9, 14, 30, 0.96)');
      grad.addColorStop(1, 'rgba(15, 23, 42, 0.96)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 1024, 576);

      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 10;
      ctx.strokeRect(18, 18, 988, 540);

      ctx.fillStyle = 'rgba(56, 189, 248, 0.18)';
      ctx.fillRect(292, 58, 440, 50);
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2;
      ctx.strokeRect(292, 58, 440, 50);
      ctx.fillStyle = '#7dd3fc';
      ctx.font = '800 24px "Inter", "Segoe UI", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('DESARROLLO WEB & SISTEMAS', 512, 84);

      ctx.fillStyle = '#ffffff';
      ctx.font = '900 58px "Inter", "Segoe UI", system-ui, sans-serif';
      ctx.fillText('¿NECESITÁS UN SOFTWARE', 512, 195);
      ctx.fillStyle = '#38bdf8';
      ctx.fillText('PARA TU NEGOCIO?', 512, 268);

      ctx.fillStyle = '#facc15';
      ctx.font = '800 40px "Inter", "Segoe UI", system-ui, sans-serif';
      ctx.fillText('Contactame y lo armamos 🚀', 512, 360);

      ctx.fillStyle = 'rgba(16, 185, 129, 0.2)';
      ctx.fillRect(190, 428, 644, 76);
      ctx.strokeStyle = '#34d399';
      ctx.lineWidth = 3;
      ctx.strokeRect(190, 428, 644, 76);
      ctx.fillStyle = '#f8fafc';
      ctx.font = '800 30px "Inter", "Segoe UI", system-ui, sans-serif';
      ctx.fillText('Emiliano Campos · WhatsApp 280 419-8600', 512, 467);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }, [videoShowcaseMode]);

  useEffect(() => {
    return () => {
      endCardTexture?.dispose();
    };
  }, [endCardTexture]);

  const obstacleRefs = useRef<Array<THREE.Group | null>>([]);
  const spikeMeshRefs = useRef<Array<THREE.Group | null>>([]);
  const doubleSpikeMeshRefs = useRef<Array<THREE.Group | null>>([]);
  const highMeshRefs = useRef<Array<THREE.Group | null>>([]);
  const highTallMeshRefs = useRef<Array<THREE.Group | null>>([]);
  const doubleMeshRefs = useRef<Array<THREE.Group | null>>([]);
  const stepLowMeshRefs = useRef<Array<THREE.Group | null>>([]);
  const stepHighMeshRefs = useRef<Array<THREE.Group | null>>([]);

  const stateRef = useRef({
    y: 0,
    vy: 0,
    jumpsUsed: 0,
    ducking: false,
    crouchJump: false,
    flipAngle: 0,
    ringAge: 99,
    walkCycle: 0,
    elapsed: 0,
    speed: 11.0,
    score: 0,
    nextSpawnDist: INITIAL_SPAWN_DIST,
    rng: createSeededRng(LEVEL_SEED),
    scrollOffset: 0,
    dead: false,
    obstacles: Array.from({ length: POOL_SIZE }, (): ObstacleSlot => ({
      active: false,
      kind: 'spike',
      x: 30,
      width: 0.86,
      minY: 0,
      maxY: 0.94,
      platformTopY: null,
      platformHalfW: 0,
      passed: false,
    })),
  });

  useEffect(() => {
    const s = stateRef.current;
    s.y = 0;
    s.vy = 0;
    s.jumpsUsed = 0;
    s.ducking = false;
    s.crouchJump = false;
    s.flipAngle = 0;
    s.ringAge = 99;
    s.walkCycle = 0;
    s.elapsed = 0;
    s.speed = 11.0;
    s.score = 0;
    s.nextSpawnDist = INITIAL_SPAWN_DIST;
    s.rng = createSeededRng(LEVEL_SEED);
    s.scrollOffset = 0;
    s.dead = false;
    for (let i = 0; i < POOL_SIZE; i++) {
      s.obstacles[i].active = false;
      s.obstacles[i].x = 30;
      const g = obstacleRefs.current[i];
      if (g) g.visible = false;
    }
    if (hudRefs.current.scoreEl) hudRefs.current.scoreEl.textContent = '0';
    if (hudRefs.current.speedEl) hudRefs.current.speedEl.textContent = '1.0x';
  }, [runKey, hudRefs]);

  useFrame((threeState, rawDelta) => {
    const dt = Math.min(rawDelta, 0.045);
    const s = stateRef.current;
    const ctrl = controlsRef.current;

    if (phase !== 'playing' || s.dead) {
      if (runnerGroupRef.current && phase === 'ready') {
        runnerGroupRef.current.position.set(RUNNER_X, 0, 0);
        if (bodyPivotRef.current) {
          bodyPivotRef.current.scale.set(1, 1, 1);
          bodyPivotRef.current.rotation.z = 0;
          bodyPivotRef.current.position.y = Math.sin(threeState.clock.elapsedTime * 3) * 0.04;
        }
      }
      ctrl.jumpQueued = false;
      return;
    }

    // 1. Progressive speed & score ramp
    s.elapsed += dt;
    s.speed = Math.min(25.5, 11.0 + s.elapsed * 0.34);
    const speedMult = s.speed / 11.0;
    s.score += dt * (12 + s.elapsed * 0.45);
    s.scrollOffset += s.speed * dt;

    // 1B. Video Showcase Mode: 3s epic 3D cinematic camera -> seamless orbital transition -> real gameplay!
    if (videoShowcaseMode) {
      const cam = threeState.camera as THREE.PerspectiveCamera;
      const t = s.elapsed;
      const aspect = threeState.size.width / Math.max(1, threeState.size.height);
      const gameplayZ = aspect < 1 ? 15.8 : 11.4;
      const gameplayFov = aspect < 1 ? 50 : 42;

      if (t < 2.0) {
        // 0.0s -> 2.0s: Low-angle 3D hero action camera ahead & right of the runner
        const a = easeInOutCubic(t / 2.0);
        cam.position.set(
          THREE.MathUtils.lerp(RUNNER_X + 4.9, RUNNER_X + 3.4, a),
          THREE.MathUtils.lerp(1.45, 2.05, a),
          THREE.MathUtils.lerp(4.0, 5.6, a)
        );
        cam.lookAt(RUNNER_X + 0.75, Math.max(0.85, s.y + 1.0), 0);
        if (Math.abs(cam.fov - 50) > 0.1) {
          cam.fov = 50;
          cam.updateProjectionMatrix();
        }
      } else if (t < 3.0) {
        // 2.0s -> 3.0s: Faithful, seamless orbital transition right into exact side-view gameplay camera
        const a = easeInOutCubic((t - 2.0) / 1.0);
        cam.position.set(
          THREE.MathUtils.lerp(RUNNER_X + 3.4, 0.5, a),
          THREE.MathUtils.lerp(2.05, 2.9, a),
          THREE.MathUtils.lerp(5.6, gameplayZ, a)
        );
        const lookX = THREE.MathUtils.lerp(RUNNER_X + 0.75, 0.5, a);
        const lookY = THREE.MathUtils.lerp(Math.max(0.85, s.y + 1.0), 1.5, a);
        cam.lookAt(lookX, lookY, 0);
        const nextFov = THREE.MathUtils.lerp(50, gameplayFov, a);
        if (Math.abs(cam.fov - nextFov) > 0.05) {
          cam.fov = nextFov;
          cam.updateProjectionMatrix();
        }
      } else {
        // 3.0s+: Locked exact side-view real gameplay camera
        cam.position.set(0.5, 2.9, gameplayZ);
        cam.lookAt(0.5, 1.5, 0);
        if (Math.abs(cam.fov - gameplayFov) > 0.05) {
          cam.fov = gameplayFov;
          cam.updateProjectionMatrix();
        }
      }

      // 11.5s -> 15.0s: Smooth pop-in commercial CTA end-card right in front of the camera
      if (endCardRef.current) {
        if (t >= 11.5) {
          endCardRef.current.visible = true;
          const p = easeInOutCubic(Math.min(1, (t - 11.5) / 0.55));
          const cardScale = (aspect < 1 ? 0.82 : 1.0) * (0.65 + p * 0.35);
          endCardRef.current.scale.setScalar(cardScale);
          endCardRef.current.position.set(0.5, 2.05, gameplayZ - 5.8);
          endCardRef.current.lookAt(cam.position);
        } else {
          endCardRef.current.visible = false;
        }
      }

      // Smart real-physics autopilot while user hasn't taken manual control
      if (!manualOverrideRef.current) {
        let needDuck = false;
        let needJump = false;
        let needDoubleJump = false;
        const lookAhead = Math.max(3.5, s.speed * 0.34);

        for (let i = 0; i < POOL_SIZE; i++) {
          const ob = s.obstacles[i];
          if (!ob.active) continue;
          const dx = ob.x - RUNNER_X;
          if (dx < -ob.width * 0.65 || dx > lookAhead) continue;

          if (ob.kind === 'high' || ob.kind === 'high_tall') {
            if (dx < lookAhead && dx > -ob.width * 0.65) {
              needDuck = true;
            }
          } else if (
            ob.kind === 'spike' ||
            ob.kind === 'double_spike' ||
            ob.kind === 'double' ||
            ob.kind === 'step_low'
          ) {
            const triggerX = Math.max(2.85, s.speed * 0.27);
            if (dx > 0.3 && dx < triggerX) {
              if (s.jumpsUsed === 0 && s.y < 0.2) {
                needJump = true;
              } else if (
                (ob.kind === 'double' || ob.kind === 'double_spike') &&
                s.jumpsUsed === 1 &&
                s.vy < 4.0 &&
                s.y < 1.95
              ) {
                needDoubleJump = true;
              }
            }
          } else if (ob.kind === 'step_high') {
            if (dx > 0.2 && dx < Math.max(2.9, s.speed * 0.26) && s.y < 2.25) {
              if (s.jumpsUsed === 0) needJump = true;
              else if (s.jumpsUsed === 1 && s.vy < 4.0) needDoubleJump = true;
            }
          }
        }

        ctrl.duckHeld = needDuck;
        if (!needDuck && (needJump || needDoubleJump)) {
          ctrl.jumpQueued = true;
        }
      }
    }

    // 2. Jump, Double Jump, Crouch-Jump & Fast-Fall / Duck
    const wantDuck = ctrl.duckHeld;
    if (!wantDuck) {
      s.crouchJump = false;
    }

    if (ctrl.jumpQueued) {
      ctrl.jumpQueued = false;
      if (s.jumpsUsed === 0) {
        s.vy = JUMP_VY;
        s.jumpsUsed = 1;
        s.crouchJump = wantDuck;
        s.ducking = wantDuck;
      } else if (s.jumpsUsed === 1) {
        s.vy = DOUBLE_JUMP_VY;
        s.jumpsUsed = 2;
        s.crouchJump = wantDuck;
        s.ducking = wantDuck;
        s.flipAngle = wantDuck ? 0 : 0.01;
        s.ringAge = 0;
        if (jumpRingRef.current) {
          jumpRingRef.current.position.set(RUNNER_X, s.y + 0.1, 0);
          jumpRingRef.current.visible = true;
        }
      }
    }

    // Compute walkable support height (floor 0 or top of any walkable Geometry Dash block)
    const prevY = s.y;
    let supportY = 0;
    for (let i = 0; i < POOL_SIZE; i++) {
      const ob = s.obstacles[i];
      if (!ob.active || ob.platformTopY === null) continue;
      if (
        Math.abs(RUNNER_X - ob.x) <= ob.platformHalfW + 0.34 &&
        prevY >= ob.platformTopY - 0.38
      ) {
        supportY = Math.max(supportY, ob.platformTopY);
      }
    }

    if (wantDuck && !s.crouchJump && s.y > supportY + 0.04) {
      // Immediate fast-fall slam when pressing duck mid-air after a standing jump
      s.vy = Math.min(s.vy, -26.0);
      s.vy -= GRAVITY * 2.2 * dt;
      s.flipAngle = 0;
    }

    s.vy -= GRAVITY * dt;
    s.y += s.vy * dt;
    if (s.y <= supportY && s.vy <= 0) {
      s.y = supportY;
      s.vy = 0;
      s.jumpsUsed = 0;
      s.crouchJump = false;
      s.flipAngle = 0;
    }
    const isOnGround = s.y <= supportY + 0.04;
    s.ducking = wantDuck && (isOnGround || s.crouchJump);

    // 3. Animate runner body, squash-duck & 360° air flip
    if (runnerGroupRef.current) {
      runnerGroupRef.current.position.set(RUNNER_X, s.y, 0);
    }
    if (bodyPivotRef.current) {
      bodyPivotRef.current.scale.y = THREE.MathUtils.lerp(
        bodyPivotRef.current.scale.y,
        s.ducking ? 0.52 : 1.0,
        Math.min(1, dt * 18)
      );
      bodyPivotRef.current.scale.x = THREE.MathUtils.lerp(
        bodyPivotRef.current.scale.x,
        s.ducking ? 1.18 : 1.0,
        Math.min(1, dt * 18)
      );

      if (s.flipAngle > 0 && !isOnGround) {
        s.flipAngle += dt * 11.5;
        if (s.flipAngle >= Math.PI * 2) s.flipAngle = 0;
        bodyPivotRef.current.rotation.z = -s.flipAngle;
      } else {
        bodyPivotRef.current.rotation.z = THREE.MathUtils.lerp(
          bodyPivotRef.current.rotation.z,
          s.ducking ? -0.18 : -0.06,
          Math.min(1, dt * 14)
        );
      }
      bodyPivotRef.current.position.y =
        isOnGround && !s.ducking ? Math.abs(Math.sin(s.walkCycle)) * 0.09 : 0;
    }

    if (isOnGround) {
      s.walkCycle += dt * (11 + s.speed * 0.45);
      const swing = Math.sin(s.walkCycle) * (s.ducking ? 0.35 : 0.85);
      if (leftLegRef.current) leftLegRef.current.rotation.z = swing;
      if (rightLegRef.current) rightLegRef.current.rotation.z = -swing;
      if (leftArmRef.current) leftArmRef.current.rotation.z = -swing * 0.85;
      if (rightArmRef.current) rightArmRef.current.rotation.z = swing * 0.85;
    } else {
      if (leftLegRef.current) leftLegRef.current.rotation.z = 0.42;
      if (rightLegRef.current) rightLegRef.current.rotation.z = -0.32;
      if (leftArmRef.current) leftArmRef.current.rotation.z = 0.75;
      if (rightArmRef.current) rightArmRef.current.rotation.z = 0.75;
    }

    if (jumpRingRef.current && s.ringAge < 0.38) {
      s.ringAge += dt;
      const p = s.ringAge / 0.38;
      jumpRingRef.current.scale.setScalar(0.5 + p * 1.9);
      const mat = jumpRingRef.current.material as THREE.MeshBasicMaterial;
      mat.opacity = Math.max(0, 1 - p);
      if (s.ringAge >= 0.38) jumpRingRef.current.visible = false;
    }

    // 4. Scroll track stripes & parallax skyline buildings
    for (let i = 0; i < stripeRefs.current.length; i++) {
      const m = stripeRefs.current[i];
      if (!m) continue;
      const span = 32;
      const base = -14 + i * 2.0;
      m.position.x = (((base - s.scrollOffset + 14) % span) + span) % span - 14;
    }
    for (let i = 0; i < pillarRefs.current.length; i++) {
      const p = pillarRefs.current[i];
      if (!p) continue;
      const span = 42;
      const base = -18 + i * 7.0;
      p.position.x = (((base - s.scrollOffset * 0.42 + 18) % span) + span) % span - 18;
    }

    // 5. Speed-calculated Geometry Dash Pattern Spawner (simultaneous combos!)
    const spawnOne = (kind: ObstacleKind, xPos: number) => {
      const slotIdx = s.obstacles.findIndex((o) => !o.active);
      if (slotIdx === -1) return;
      const slot = s.obstacles[slotIdx];
      slot.active = true;
      slot.kind = kind;
      slot.x = xPos;
      slot.passed = false;
      slot.platformTopY = null;
      slot.platformHalfW = 0;

      if (kind === 'spike') {
        slot.width = 0.86;
        slot.minY = 0;
        slot.maxY = 0.94;
      } else if (kind === 'double_spike') {
        slot.width = 1.72;
        slot.minY = 0;
        slot.maxY = 0.94;
      } else if (kind === 'high') {
        slot.width = 1.45;
        slot.minY = 1.12;
        slot.maxY = 2.15;
        slot.platformTopY = 2.31;
        slot.platformHalfW = 0.72;
      } else if (kind === 'high_tall') {
        slot.width = 1.45;
        slot.minY = 1.12;
        slot.maxY = 4.65;
      } else if (kind === 'double') {
        slot.width = 1.05;
        slot.minY = 0;
        slot.maxY = 2.02;
        slot.platformTopY = 2.18;
        slot.platformHalfW = 0.56;
      } else if (kind === 'step_low') {
        slot.width = 2.2;
        slot.minY = 0.85;
        slot.maxY = 1.12;
        slot.platformTopY = 1.28;
        slot.platformHalfW = 1.12;
      } else {
        slot.width = 2.3;
        slot.minY = 1.95;
        slot.maxY = 2.22;
        slot.platformTopY = 2.38;
        slot.platformHalfW = 1.16;
      }

      // Double-jump neon shock ring animation
      if (jumpRingRef.current && s.ringAge < 0.38) {
        s.ringAge += dt;
        const p = s.ringAge / 0.38;
        jumpRingRef.current.scale.setScalar(0.5 + p * 1.9);
        const mat = jumpRingRef.current.material as THREE.MeshBasicMaterial;
        mat.opacity = Math.max(0, 1 - p);
        if (s.ringAge >= 0.38) jumpRingRef.current.visible = false;
      }
      const g = obstacleRefs.current[slotIdx];
      if (g) {
        g.visible = true;
        g.position.set(slot.x, 0, 0);
      }
      if (spikeMeshRefs.current[slotIdx]) {
        spikeMeshRefs.current[slotIdx]!.visible = kind === 'spike';
      }
      if (doubleSpikeMeshRefs.current[slotIdx]) {
        doubleSpikeMeshRefs.current[slotIdx]!.visible = kind === 'double_spike';
      }
      if (highMeshRefs.current[slotIdx]) {
        highMeshRefs.current[slotIdx]!.visible = kind === 'high';
      }
      if (highTallMeshRefs.current[slotIdx]) {
        highTallMeshRefs.current[slotIdx]!.visible = kind === 'high_tall';
      }
      if (doubleMeshRefs.current[slotIdx]) {
        doubleMeshRefs.current[slotIdx]!.visible = kind === 'double';
      }
      if (stepLowMeshRefs.current[slotIdx]) {
        stepLowMeshRefs.current[slotIdx]!.visible = kind === 'step_low';
      }
      if (stepHighMeshRefs.current[slotIdx]) {
        stepHighMeshRefs.current[slotIdx]!.visible = kind === 'step_high';
      }
    };

    while (s.scrollOffset >= s.nextSpawnDist) {
      const overshoot = s.scrollOffset - s.nextSpawnDist;
      const dist = s.nextSpawnDist;
      const jumpReach = s.speed * 0.72;
      const startX = 17.5 - overshoot;
      let patternWidth = 2.0;

      const roll = s.rng();
      if (dist < 26) {
        // Opening fixed warm-up: two clean floor spikes
        const gap = Math.max(5.6, jumpReach * 0.78);
        spawnOne('spike', startX);
        spawnOne('spike', startX + gap);
        patternWidth = gap + 1.5;
      } else if (roll < 0.28) {
        const count = dist > 135 ? 3 : 2;
        const gap = Math.max(5.2, jumpReach * (dist > 195 ? 0.68 : 0.76));
        for (let k = 0; k < count; k++) {
          spawnOne(k === count - 1 && dist > 90 ? 'double_spike' : 'spike', startX + k * gap);
        }
        patternWidth = (count - 1) * gap + 2.0;
      } else if (roll < 0.56) {
        // Ascending Geometry Dash sky-path over floor spikes
        const hopGap = Math.max(3.8, jumpReach * 0.46);
        spawnOne('step_low', startX);
        spawnOne('double_spike', startX + 0.5);
        spawnOne('step_high', startX + hopGap);
        spawnOne('double_spike', startX + hopGap);
        if (dist > 120) {
          spawnOne('step_low', startX + hopGap * 2.05);
          spawnOne('double_spike', startX + hopGap * 2.05);
          patternWidth = hopGap * 2.05 + 2.5;
        } else {
          patternWidth = hopGap + 2.5;
        }
      } else if (roll < 0.78) {
        const gap = Math.max(5.0, jumpReach * 0.66);
        spawnOne('high_tall', startX);
        spawnOne(dist > 105 ? 'double_spike' : 'spike', startX + gap);
        patternWidth = gap + 2.0;
      } else {
        const gap = Math.max(5.6, jumpReach * 0.74);
        spawnOne('double', startX);
        spawnOne(s.rng() < 0.5 ? 'spike' : 'high', startX + gap);
        patternWidth = gap + 2.0;
      }

      const recoveryDist = Math.max(5.5, jumpReach * (dist > 210 ? 0.64 : 0.8));
      s.nextSpawnDist += patternWidth + recoveryDist;
    }

    // 6. Move obstacles & check forgiving AABB collision
    const playerHalfW = 0.34;
    const playerMinY = s.y + 0.06;
    const playerMaxY = s.y + (s.ducking ? 0.92 : 1.74);

    for (let i = 0; i < POOL_SIZE; i++) {
      const ob = s.obstacles[i];
      if (!ob.active) continue;

      ob.x -= s.speed * dt;
      const g = obstacleRefs.current[i];
      if (g) g.position.x = ob.x;

      if (!ob.passed && ob.x + ob.width * 0.5 < RUNNER_X - playerHalfW) {
        ob.passed = true;
        s.score += 15;
      }

      const obHalfW = ob.width * 0.44;
      const hitX =
        RUNNER_X + playerHalfW > ob.x - obHalfW &&
        RUNNER_X - playerHalfW < ob.x + obHalfW;
      const hitY = playerMaxY > ob.minY && playerMinY < ob.maxY;

      if (hitX && hitY) {
        if (videoShowcaseMode && !manualOverrideRef.current) {
          // Showcase autopilot never dies so the trailer plays seamlessly start-to-finish
          if (ob.kind === 'high' || ob.kind === 'high_tall') {
            s.ducking = true;
            s.y = 0;
            s.vy = 0;
          } else {
            s.vy = Math.max(s.vy, JUMP_VY * 0.88);
            s.y = Math.max(s.y, ob.maxY + 0.08);
          }
          continue;
        }
        s.dead = true;
        onGameOver(Math.floor(s.score));
        break;
      }

      if (ob.x < -14.5) {
        ob.active = false;
        if (g) g.visible = false;
      }
    }

    if (hudRefs.current.scoreEl) {
      hudRefs.current.scoreEl.textContent = String(Math.floor(s.score));
    }
    if (hudRefs.current.speedEl) {
      hudRefs.current.speedEl.textContent = `${speedMult.toFixed(1)}x`;
    }
  });

  return (
    <>
      <color attach="background" args={['#162238']} />
      <fog attach="fog" args={['#162238', 24, 58]} />

      <ambientLight intensity={1.05} />
      <hemisphereLight args={['#bae6fd', '#1e293b', 0.85]} />
      <directionalLight position={[6, 12, 8]} intensity={1.45} color="#ffffff" />
      <pointLight position={[-4, 4.5, 5]} intensity={1.4} color="#38bdf8" distance={20} />

      {/* Bright cyber twilight backdrop & glowing horizon */}
      <mesh position={[0, -0.52, -7.5]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[70, 22]} />
        <meshStandardMaterial color="#1e293b" roughness={0.85} />
      </mesh>
      <mesh position={[0, 0.35, -13.5]}>
        <planeGeometry args={[70, 0.22]} />
        <meshBasicMaterial color="#38bdf8" transparent opacity={0.55} />
      </mesh>
      <mesh position={[0, 2.4, -13.8]}>
        <planeGeometry args={[70, 4.2]} />
        <meshBasicMaterial color="#1e3a5f" transparent opacity={0.45} />
      </mesh>

      {/* Bright-slate Runner Track */}
      <mesh position={[0, -0.25, 0]}>
        <boxGeometry args={[38, 0.5, 4.4]} />
        <meshStandardMaterial color="#334155" roughness={0.5} metalness={0.2} />
      </mesh>
      <mesh position={[0, 0.02, 1.6]}>
        <boxGeometry args={[38, 0.06, 0.1]} />
        <meshStandardMaterial color="#38bdf8" emissive="#38bdf8" emissiveIntensity={2.0} />
      </mesh>
      <mesh position={[0, 0.02, -1.6]}>
        <boxGeometry args={[38, 0.06, 0.1]} />
        <meshStandardMaterial color="#c084fc" emissive="#a855f7" emissiveIntensity={1.9} />
      </mesh>

      {/* Scrolling speed stripes */}
      {Array.from({ length: 16 }).map((_, i) => (
        <mesh
          key={`stripe-${i}`}
          ref={(el) => {
            stripeRefs.current[i] = el;
          }}
          position={[-14 + i * 2, 0.016, 0]}
          rotation={[-Math.PI / 2, 0, 0]}
        >
          <planeGeometry args={[0.85, 0.16]} />
          <meshBasicMaterial color="#7dd3fc" transparent opacity={0.68} />
        </mesh>
      ))}

      {/* Parallax cyber skyline buildings */}
      {Array.from({ length: 6 }).map((_, i) => {
        const bHeight = 5.4 + (i % 3) * 1.9;
        const accent = i % 3 === 0 ? '#38bdf8' : i % 3 === 1 ? '#a855f7' : '#34d399';
        return (
          <group
            key={`pillar-${i}`}
            ref={(el) => {
              pillarRefs.current[i] = el;
            }}
            position={[-18 + i * 7, 0, -5.8]}
          >
            <mesh position={[0, bHeight * 0.5 - 0.5, 0]}>
              <boxGeometry args={[2.1, bHeight, 1.4]} />
              <meshStandardMaterial color="#334155" roughness={0.48} metalness={0.35} />
            </mesh>
            <mesh position={[-0.98, bHeight * 0.5 - 0.5, 0.72]}>
              <boxGeometry args={[0.1, bHeight - 0.4, 0.04]} />
              <meshStandardMaterial color={accent} emissive={accent} emissiveIntensity={1.8} />
            </mesh>
            <mesh position={[0.98, bHeight * 0.5 - 0.5, 0.72]}>
              <boxGeometry args={[0.1, bHeight - 0.4, 0.04]} />
              <meshStandardMaterial color={accent} emissive={accent} emissiveIntensity={1.8} />
            </mesh>
            {[1.2, 2.5, 3.8].map((wy, wi) =>
              wy < bHeight - 0.9 ? (
                <mesh key={wi} position={[0, wy, 0.72]}>
                  <planeGeometry args={[1.45, 0.42]} />
                  <meshBasicMaterial color="#bae6fd" transparent opacity={0.52} />
                </mesh>
              ) : null
            )}
          </group>
        );
      })}

      {/* Double-jump neon shock ring */}
      <mesh ref={jumpRingRef} visible={false} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.35, 0.52, 24]} />
        <meshBasicMaterial color="#38bdf8" transparent opacity={0.9} side={THREE.DoubleSide} />
      </mesh>

      {/* 3D Side-View Runner Robot */}
      <group ref={runnerGroupRef} position={[RUNNER_X, 0, 0]}>
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0]}>
          <circleGeometry args={[0.45, 20]} />
          <meshBasicMaterial color="#020617" transparent opacity={0.45} />
        </mesh>

        <group ref={bodyPivotRef}>
          <mesh ref={leftLegRef} position={[0, 0.34, 0.16]}>
            <boxGeometry args={[0.24, 0.68, 0.22]} />
            <meshStandardMaterial color="#0f172a" roughness={0.45} />
          </mesh>
          <mesh ref={rightLegRef} position={[0, 0.34, -0.16]}>
            <boxGeometry args={[0.24, 0.68, 0.22]} />
            <meshStandardMaterial color="#1e293b" roughness={0.45} />
          </mesh>
          <mesh position={[0, 0.96, 0]}>
            <boxGeometry args={[0.52, 0.64, 0.62]} />
            <meshStandardMaterial color="#2563eb" roughness={0.35} metalness={0.15} />
          </mesh>
          <mesh position={[-0.33, 0.98, 0]}>
            <boxGeometry args={[0.18, 0.44, 0.42]} />
            <meshStandardMaterial color="#eab308" roughness={0.4} />
          </mesh>
          <mesh ref={leftArmRef} position={[0, 0.96, 0.41]}>
            <boxGeometry args={[0.2, 0.54, 0.18]} />
            <meshStandardMaterial color="#60a5fa" roughness={0.35} />
          </mesh>
          <mesh ref={rightArmRef} position={[0, 0.96, -0.41]}>
            <boxGeometry args={[0.2, 0.54, 0.18]} />
            <meshStandardMaterial color="#3b82f6" roughness={0.35} />
          </mesh>
          <mesh position={[0, 1.54, 0]}>
            <boxGeometry args={[0.54, 0.5, 0.56]} />
            <meshStandardMaterial color="#f1f5f9" roughness={0.3} />
          </mesh>
          <mesh position={[0.28, 1.56, 0]}>
            <boxGeometry args={[0.04, 0.18, 0.38]} />
            <meshStandardMaterial color="#38bdf8" emissive="#38bdf8" emissiveIntensity={1.4} />
          </mesh>
          <mesh position={[0, 1.88, 0]}>
            <cylinderGeometry args={[0.025, 0.025, 0.22, 8]} />
            <meshStandardMaterial color="#64748b" metalness={0.7} roughness={0.3} />
          </mesh>
          <mesh position={[0, 2.02, 0]}>
            <sphereGeometry args={[0.065, 10, 10]} />
            <meshStandardMaterial color="#38bdf8" emissive="#38bdf8" emissiveIntensity={2.0} />
          </mesh>
        </group>
      </group>

      {/* Recycled Geometry Dash 3D Obstacles Pool */}
      {Array.from({ length: POOL_SIZE }).map((_, i) => (
        <group
          key={`obs-${i}`}
          ref={(el) => {
            obstacleRefs.current[i] = el;
          }}
          visible={false}
          position={[30, 0, 0]}
        >
          {/* 1. SINGLE SPIKE */}
          <group
            ref={(el) => {
              spikeMeshRefs.current[i] = el;
            }}
          >
            <mesh position={[0, 0.56, 0]} rotation={[0, Math.PI / 4, 0]}>
              <coneGeometry args={[0.58, 1.12, 4]} />
              <meshStandardMaterial
                color="#0f172a"
                emissive="#ef4444"
                emissiveIntensity={0.55}
                roughness={0.25}
                metalness={0.4}
              />
            </mesh>
            <mesh position={[0, 0.05, 0]}>
              <boxGeometry args={[0.88, 0.1, 0.88]} />
              <meshStandardMaterial color="#f43f5e" emissive="#f43f5e" emissiveIntensity={1.6} />
            </mesh>
          </group>

          {/* 2. DOUBLE SPIKE */}
          <group
            ref={(el) => {
              doubleSpikeMeshRefs.current[i] = el;
            }}
          >
            {[-0.46, 0.46].map((sx, si) => (
              <group key={si} position={[sx, 0, 0]}>
                <mesh position={[0, 0.56, 0]} rotation={[0, Math.PI / 4, 0]}>
                  <coneGeometry args={[0.56, 1.12, 4]} />
                  <meshStandardMaterial
                    color="#0f172a"
                    emissive="#f97316"
                    emissiveIntensity={0.65}
                    roughness={0.25}
                    metalness={0.4}
                  />
                </mesh>
                <mesh position={[0, 0.05, 0]}>
                  <boxGeometry args={[0.86, 0.1, 0.86]} />
                  <meshStandardMaterial color="#fb923c" emissive="#f97316" emissiveIntensity={1.6} />
                </mesh>
              </group>
            ))}
          </group>

          {/* 3A. SINGLE OVERHEAD BARRIER */}
          <group
            ref={(el) => {
              highMeshRefs.current[i] = el;
            }}
          >
            <mesh position={[0, 1.72, 0]}>
              <boxGeometry args={[1.45, 1.18, 1.35]} />
              <meshStandardMaterial
                color="#ec4899"
                emissive="#db2777"
                emissiveIntensity={0.42}
                roughness={0.32}
              />
            </mesh>
            <mesh position={[0, 1.14, 0]}>
              <boxGeometry args={[1.5, 0.08, 1.4]} />
              <meshStandardMaterial color="#fde047" emissive="#facc15" emissiveIntensity={1.6} />
            </mesh>
          </group>

          {/* 3B. TALL DOUBLE-BLOCK OVERHEAD BARRIER (MUST DUCK) */}
          <group
            ref={(el) => {
              highTallMeshRefs.current[i] = el;
            }}
          >
            <mesh position={[0, 1.78, 0]}>
              <boxGeometry args={[1.45, 1.32, 1.35]} />
              <meshStandardMaterial
                color="#ec4899"
                emissive="#db2777"
                emissiveIntensity={0.45}
                roughness={0.32}
              />
            </mesh>
            <mesh position={[0, 3.55, 0]}>
              <boxGeometry args={[1.42, 2.15, 1.32]} />
              <meshStandardMaterial
                color="#be185d"
                emissive="#9d174d"
                emissiveIntensity={0.4}
                roughness={0.34}
              />
            </mesh>
            <mesh position={[0, 1.14, 0]}>
              <boxGeometry args={[1.5, 0.08, 1.4]} />
              <meshStandardMaterial color="#fde047" emissive="#facc15" emissiveIntensity={1.7} />
            </mesh>
            <mesh position={[0, 2.46, 0]}>
              <boxGeometry args={[1.48, 0.07, 1.38]} />
              <meshStandardMaterial color="#f472b6" emissive="#ec4899" emissiveIntensity={1.6} />
            </mesh>
          </group>

          {/* 4. DOUBLE CRATE TOWER (Stand on top, crash on front face) */}
          <group
            ref={(el) => {
              doubleMeshRefs.current[i] = el;
            }}
          >
            <mesh position={[0, 0.54, 0]}>
              <boxGeometry args={[1.05, 1.08, 1.15]} />
              <meshStandardMaterial
                color="#dc2626"
                emissive="#b91c1c"
                emissiveIntensity={0.3}
                roughness={0.38}
              />
            </mesh>
            <mesh position={[0, 1.64, 0]}>
              <boxGeometry args={[1.02, 1.08, 1.12]} />
              <meshStandardMaterial
                color="#ef4444"
                emissive="#dc2626"
                emissiveIntensity={0.38}
                roughness={0.35}
              />
            </mesh>
            <mesh position={[0, 1.09, 0]}>
              <boxGeometry args={[1.09, 0.07, 1.19]} />
              <meshStandardMaterial color="#facc15" emissive="#facc15" emissiveIntensity={1.5} />
            </mesh>
          </group >

          {/* 5A. FLOATING STEP LOW (topY = 1.28) */}
          <group
            ref={(el) => {
              stepLowMeshRefs.current[i] = el;
            }}
          >
            <mesh position={[0, 1.08, 0]}>
              <boxGeometry args={[2.25, 0.38, 1.35]} />
              <meshStandardMaterial
                color="#0ea5e9"
                emissive="#0284c7"
                emissiveIntensity={0.45}
                roughness={0.28}
                metalness={0.25}
              />
            </mesh>
            <mesh position={[0, 1.285, 0]}>
              <boxGeometry args={[2.29, 0.05, 1.38]} />
              <meshStandardMaterial color="#67e8f9" emissive="#38bdf8" emissiveIntensity={2.0} />
            </mesh>
          </group >

          {/* 5B. FLOATING STEP HIGH (topY = 2.38) */}
          <group
            ref={(el) => {
              stepHighMeshRefs.current[i] = el;
            }}
          >
            <mesh position={[0, 2.18, 0]}>
              <boxGeometry args={[2.35, 0.38, 1.35]} />
              <meshStandardMaterial
                color="#6366f1"
                emissive="#4f46e5"
                emissiveIntensity={0.5}
                roughness={0.28}
                metalness={0.25}
              />
            </mesh>
            <mesh position={[0, 2.385, 0]}>
              <boxGeometry args={[2.39, 0.05, 1.38]} />
              <meshStandardMaterial color="#a5b4fc" emissive="#818cf8" emissiveIntensity={2.0} />
            </mesh>
          </group >
        </group >
      ))}

      {/* Commercial CTA End-Card (appears at t=11.5s->15s in videoShowcaseMode, baked right into the MP4) */}
      {videoShowcaseMode && endCardTexture && (
        <group ref={endCardRef} visible={false} position={[0.5, 2.05, 5.6]}>
          <mesh>
            <planeGeometry args={[5.6, 3.15]} />
            <meshBasicMaterial map={endCardTexture} transparent />
          </mesh>
        </group>
      )}
    </>
  );
}

export function StickRun3D({
  account,
  topScores,
  videoShowcaseMode = false,
  autoRecord = false,
  verticalVideo = false,
  onAuth,
  onLogout,
  onSubmitScore,
  onClose,
}: StickRun3DProps) {
  const [phase, setPhase] = useState<GamePhase>(() =>
    videoShowcaseMode ? 'playing' : 'ready'
  );
  const [authMode, setAuthMode] = useState<'register' | 'login'>('register');
  const [playerName, setPlayerName] = useState<string>(
    () => account?.playerName || readSavedPlayerName()
  );
  const [password, setPassword] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);
  const [runKey, setRunKey] = useState(0);
  const [finalScore, setFinalScore] = useState(0);
  const [bestScore, setBestScore] = useState<number>(() =>
    Math.max(account?.bestScore ?? 0, readBestScore())
  );
  const [isNewBest, setIsNewBest] = useState(false);
  const [needsRotate, setNeedsRotate] = useState(false);
  const [isRecordingClip, setIsRecordingClip] = useState(false);
  const [recordSec, setRecordSec] = useState(0);
  const [recordNotice, setRecordNotice] = useState<string | null>(null);

  const controlsRef = useRef<RunnerControls>({
    jumpQueued: false,
    duckHeld: false,
  });
  const manualOverrideRef = useRef(false);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recTimerRef = useRef<number | null>(null);
  const hudRefs = useRef<GameHudRefs>({
    scoreEl: null,
    speedEl: null,
  });

  const CLIP_DURATION_SEC = 15;

  const stopClipRecord = useCallback(() => {
    if (recTimerRef.current !== null) {
      window.clearInterval(recTimerRef.current);
      recTimerRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
  }, []);

  const startClipRecord = useCallback(() => {
    if (isRecordingClip) return;
    const canvas = document.querySelector('.stickrun-canvas canvas') as HTMLCanvasElement | null;
    if (!canvas || typeof canvas.captureStream !== 'function' || typeof MediaRecorder === 'undefined') {
      setRecordNotice('Usá Chrome o Edge para grabar MP4.');
      return;
    }

    const mimeCandidates = [
      'video/mp4;codecs=avc1.42E01E',
      'video/mp4;codecs=h264',
      'video/mp4',
      'video/webm;codecs=vp9',
      'video/webm',
    ];
    const mimeType = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) || '';
    const ext = mimeType.includes('mp4') ? 'mp4' : 'webm';
    const filename = verticalVideo
      ? `robotrun-trailer-9x16.${ext}`
      : `robotrun-trailer-16x9.${ext}`;

    // Restart run from exact t=0 so the 3s cinematic intro + transition + gameplay is captured cleanly
    manualOverrideRef.current = false;
    controlsRef.current.jumpQueued = false;
    controlsRef.current.duckHeld = false;
    setRunKey((k) => k + 1);
    setPhase('playing');
    setRecordNotice(null);
    setRecordSec(0);
    setIsRecordingClip(true);

    const stream = canvas.captureStream(60);
    const chunks: Blob[] = [];
    const recorder = new MediaRecorder(stream, {
      ...(mimeType ? { mimeType } : {}),
      videoBitsPerSecond: 12_000_000,
    });
    recorderRef.current = recorder;

    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) chunks.push(ev.data);
    };

    recorder.onstop = () => {
      if (recTimerRef.current !== null) {
        window.clearInterval(recTimerRef.current);
        recTimerRef.current = null;
      }
      setIsRecordingClip(false);
      const blob = new Blob(chunks, { type: mimeType || 'video/mp4' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 5000);
      setRecordNotice(`¡Descargado ${filename}!`);
    };

    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        if (recorder.state !== 'inactive') return;
        const startedAt = performance.now();
        recorder.start(250);
        recTimerRef.current = window.setInterval(() => {
          const sec = (performance.now() - startedAt) / 1000;
          setRecordSec(Math.min(CLIP_DURATION_SEC, sec));
          if (sec >= CLIP_DURATION_SEC) {
            stopClipRecord();
          }
        }, 80);
      });
    });
  }, [isRecordingClip, verticalVideo, stopClipRecord]);

  useEffect(() => {
    if (!videoShowcaseMode || !autoRecord) return;
    const t = window.setTimeout(() => {
      startClipRecord();
    }, 1200);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    return () => {
      if (recTimerRef.current !== null) window.clearInterval(recTimerRef.current);
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        recorderRef.current.stop();
      }
    };
  }, []);

  useEffect(() => {
    if (account) {
      setPlayerName(account.playerName);
      setBestScore(account.bestScore);
    }
  }, [account]);

  useEffect(() => {
    const checkOrientation = () => {
      const isTouch =
        window.matchMedia('(pointer: coarse)').matches ||
        window.innerWidth <= 900;
      const isPortrait = window.innerHeight > window.innerWidth;
      setNeedsRotate(isTouch && isPortrait);
    };
    checkOrientation();
    window.addEventListener('resize', checkOrientation);
    window.addEventListener('orientationchange', checkOrientation);
    return () => {
      window.removeEventListener('resize', checkOrientation);
      window.removeEventListener('orientationchange', checkOrientation);
    };
  }, []);

  const startRun = useCallback(() => {
    if (!account) {
      setNameError('Creá tu cuenta o iniciá sesión para guardar tu récord.');
      return;
    }
    setNameError(null);
    controlsRef.current.jumpQueued = false;
    controlsRef.current.duckHeld = false;
    setIsNewBest(false);
    setRunKey((k) => k + 1);
    setPhase('playing');
  }, [account]);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (authBusy) return;
    setAuthBusy(true);
    setNameError(null);
    const res = await onAuth(authMode, playerName, password);
    setAuthBusy(false);
    if (!res.ok) {
      setNameError(res.error || 'No se pudo autenticar.');
      return;
    }
    savePlayerName(playerName);
    setPassword('');
    if (res.account) {
      setBestScore(res.account.bestScore);
    }
    controlsRef.current.jumpQueued = false;
    controlsRef.current.duckHeld = false;
    setIsNewBest(false);
    setRunKey((k) => k + 1);
    setPhase('playing');
  };

  const handleGameOver = useCallback(
    (score: number) => {
      setFinalScore(score);
      if (score > bestScore) {
        setBestScore(score);
        saveBestScore(score);
        setIsNewBest(true);
      }
      if (account && score > 0) {
        onSubmitScore(score);
      }
      setPhase('gameover');
    },
    [bestScore, account, onSubmitScore]
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA';

      if (e.code === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }
      if (needsRotate || isTyping) return;

      if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') {
        e.preventDefault();
        e.stopPropagation();
        if (phase !== 'playing') {
          startRun();
        } else if (!e.repeat) {
          manualOverrideRef.current = true;
          controlsRef.current.jumpQueued = true;
        }
      } else if (e.code === 'ArrowDown' || e.code === 'KeyS') {
        e.preventDefault();
        e.stopPropagation();
        manualOverrideRef.current = true;
        controlsRef.current.duckHeld = true;
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'ArrowDown' || e.code === 'KeyS') {
        controlsRef.current.duckHeld = false;
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
    };
  }, [phase, needsRotate, startRun, onClose]);

  return (
    <div
      className="stickrun-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Minijuego RobotRun"
    >
      {needsRotate && !videoShowcaseMode ? (
        <div className="stickrun-rotate">
          <button
            type="button"
            className="stickrun-close-btn"
            onClick={onClose}
            aria-label="Salir del minijuego"
          >
            <X size={20} />
          </button>
          <div className="stickrun-rotate__icon">
            <Smartphone size={52} />
          </div>
          <h2>Girá tu celular en horizontal</h2>
          <p>
            Para jugar <strong>RobotRun</strong> con los controles cómodos de{' '}
            <strong>Saltar / Doble Salto</strong> y <strong>Agacharse</strong>, poné la
            pantalla de costado.
          </p>
          <button type="button" className="btn btn--ghost" onClick={onClose}>
            Volver a la oficina
          </button>
        </div>
      ) : (
        <div className="stickrun-stage">
          <Canvas
            dpr={[1, 1.25]}
            gl={{ antialias: true, powerPreference: 'high-performance' }}
            camera={{ position: [0.5, 2.9, 11.4], fov: 42, near: 0.2, far: 70 }}
            className="stickrun-canvas"
          >
            <RunnerWorld
              phase={phase}
              runKey={runKey}
              videoShowcaseMode={videoShowcaseMode}
              controlsRef={controlsRef}
              hudRefs={hudRefs}
              manualOverrideRef={manualOverrideRef}
              onGameOver={handleGameOver}
            />
          </Canvas>

          {videoShowcaseMode && (
            <div className="cinema-recorder-bar" aria-label="Grabador RobotRun">
              {!isRecordingClip ? (
                <button
                  type="button"
                  className="cinema-recorder-btn"
                  onClick={startClipRecord}
                >
                  <Video size={16} />
                  <span>
                    Grabar Tráiler MP4 ({CLIP_DURATION_SEC}s · {verticalVideo ? '9:16' : '16:9'})
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  className="cinema-recorder-btn cinema-recorder-btn--recording"
                  onClick={stopClipRecord}
                >
                  <Square size={14} fill="currentColor" />
                  <span>
                    Grabando... {recordSec.toFixed(1)}s / {CLIP_DURATION_SEC}s
                  </span>
                </button>
              )}
              {recordNotice && (
                <span className="cinema-recorder-notice">
                  <Download size={14} />
                  {recordNotice}
                </span>
              )}
            </div>
          )}

          {/* Top HUD */}
          <div className="stickrun-hud">
            <div className="stickrun-stats">
              <div className="stickrun-stat">
                <span className="stickrun-stat__label">PUNTOS</span>
                <span
                  ref={(el) => {
                    hudRefs.current.scoreEl = el;
                  }}
                  className="stickrun-stat__value"
                >
                  0
                </span>
              </div>
              <div className="stickrun-stat">
                <span className="stickrun-stat__label">VELOCIDAD</span>
                <span
                  ref={(el) => {
                    hudRefs.current.speedEl = el;
                  }}
                  className="stickrun-stat__value stickrun-stat__value--cyan"
                >
                  1.0x
                </span>
              </div>
              <div className="stickrun-stat">
                <span className="stickrun-stat__label">
                  <Trophy size={12} /> RÉCORD
                </span>
                <span className="stickrun-stat__value stickrun-stat__value--gold">
                  {bestScore}
                </span>
              </div>
            </div>

            <button
              type="button"
              className="stickrun-close-btn"
              onClick={onClose}
              aria-label="Salir del minijuego"
              title="Salir (ESC)"
            >
              <X size={20} />
            </button>
          </div>

          {/* Start / Auth / Game Over Overlay */}
          {phase !== 'playing' && (
            <div className="stickrun-center-card">
              {phase === 'ready' ? (
                <>
                  <span className="stickrun-badge">🤖 MINIJUEGO 3D · TOP 7 EN VIVO</span>
                  <h2>RobotRun</h2>

                  {!account ? (
                    <form className="stickrun-name-form" onSubmit={handleAuthSubmit}>
                      <div className="stickrun-auth-tabs">
                        <button
                          type="button"
                          className={`stickrun-auth-tab ${authMode === 'register' ? 'stickrun-auth-tab--active' : ''
                            }`}
                          onClick={() => {
                            setAuthMode('register');
                            setNameError(null);
                          }}
                        >
                          Crear cuenta
                        </button>
                        <button
                          type="button"
                          className={`stickrun-auth-tab ${authMode === 'login' ? 'stickrun-auth-tab--active' : ''
                            }`}
                          onClick={() => {
                            setAuthMode('login');
                            setNameError(null);
                          }}
                        >
                          Iniciar sesión
                        </button>
                      </div>

                      <input
                        type="text"
                        className="stickrun-name-input"
                        placeholder="Nombre y Apellido (ej: Juan Pérez)"
                        maxLength={40}
                        required
                        value={playerName}
                        onChange={(e) => {
                          setPlayerName(e.target.value);
                          if (nameError) setNameError(null);
                        }}
                      />
                      <input
                        type="password"
                        className="stickrun-name-input"
                        placeholder="Contraseña (mín. 4 caracteres)"
                        minLength={4}
                        maxLength={40}
                        required
                        value={password}
                        onChange={(e) => {
                          setPassword(e.target.value);
                          if (nameError) setNameError(null);
                        }}
                      />
                      {nameError && <span className="stickrun-name-error">{nameError}</span>}
                      <button
                        type="submit"
                        disabled={authBusy}
                        className="btn btn--primary stickrun-play-btn"
                      >
                        <Play size={18} fill="currentColor" />
                        <span>
                          {authBusy
                            ? 'Ingresando...'
                            : authMode === 'register'
                              ? 'Crear cuenta y jugar'
                              : 'Entrar y batir mi récord'}
                        </span>
                      </button>
                    </form>
                  ) : (
                    <div className="stickrun-name-form">
                      <div className="stickrun-account-pill">
                        <span>
                          👤 <strong>{account.playerName}</strong> · Récord:{' '}
                          <strong>{bestScore} pts</strong>
                        </span>
                        <button
                          type="button"
                          className="stickrun-logout-btn"
                          onClick={() => {
                            onLogout();
                            setPassword('');
                            setNameError(null);
                          }}
                          title="Cambiar de cuenta"
                        >
                          <LogOut size={14} />
                          <span>Salir</span>
                        </button>
                      </div>
                      <div className="stickrun-legend">
                        <span>🔺 Pinchos → <strong>Saltar</strong></span>
                        <span>🟦 Plataformas → <strong>Subite arriba</strong></span>
                        <span>🩷 Barrera alta → <strong>Agacharse</strong></span>
                        <span>🔴 Doble caja → <strong>Doble Salto</strong></span>
                      </div>
                      <button
                        type="button"
                        onClick={startRun}
                        className="btn btn--primary stickrun-play-btn"
                      >
                        <Play size={18} fill="currentColor" />
                        <span>¡Jugar RobotRun!</span>
                      </button>
                    </div>
                  )}
                </>
              ) : (
                <>
                  <span className="stickrun-badge stickrun-badge--over">
                    {isNewBest ? '🏆 ¡NUEVO RÉCORD PERSONAL!' : '💥 ¡CHOCASTE!'}
                  </span>
                  <h2>{finalScore} puntos</h2>
                  <p className="stickrun-best-line">
                    <strong>{account?.playerName || playerName.trim()}</strong> · Tu mejor marca:{' '}
                    <strong>{bestScore} pts</strong>
                  </p>
                  {topScores.length > 0 && (
                    <ol className="stickrun-mini-top">
                      {topScores.slice(0, 7).map((row, i) => (
                        <li key={row.id}>
                          <span>
                            {i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : `#${i + 1}`}{' '}
                            {row.player_name}
                          </span>
                          <strong>{row.best_score} pts</strong>
                        </li>
                      ))}
                    </ol>
                  )}
                  <div className="stickrun-over-actions">
                    <button
                      type="button"
                      className="btn btn--primary stickrun-play-btn"
                      onClick={startRun}
                    >
                      <RotateCcw size={17} />
                      <span>Jugar de nuevo</span>
                    </button>
                    <button type="button" className="btn btn--ghost" onClick={onClose}>
                      Ver tabla en la oficina
                    </button>
                  </div>
                </>
              )}
            </div>
          )}

          {/* Touch Controls */}
          {phase === 'playing' && (
            <div className="stickrun-touch-bar">
              <button
                type="button"
                className="stickrun-touch-btn stickrun-touch-btn--duck"
                onPointerDown={(e) => {
                  e.preventDefault();
                  controlsRef.current.duckHeld = true;
                }}
                onPointerUp={() => {
                  controlsRef.current.duckHeld = false;
                }}
                onPointerLeave={() => {
                  controlsRef.current.duckHeld = false;
                }}
                onPointerCancel={() => {
                  controlsRef.current.duckHeld = false;
                }}
              >
                <ArrowDown size={26} />
                <span>Agacharse</span>
              </button>

              <div className="stickrun-pc-hint">
                <span><kbd>Espacio</kbd> / <kbd>↑</kbd> Saltar · 2× Doble salto</span>
                <span><kbd>↓</kbd> / <kbd>S</kbd> Agacharse</span>
              </div>

              <button
                type="button"
                className="stickrun-touch-btn stickrun-touch-btn--jump"
                onPointerDown={(e) => {
                  e.preventDefault();
                  controlsRef.current.jumpQueued = true;
                }}
              >
                <ArrowUp size={26} />
                <span>Saltar · 2×</span>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
