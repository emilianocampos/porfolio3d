import { type RefObject, useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';

const emoteTextureCache = new Map<string, THREE.CanvasTexture>();

function getEmoteBubbleTexture(emoji: string): THREE.CanvasTexture {
  const cached = emoteTextureCache.get(emoji);
  if (cached) return cached;

  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 128, 128);

    // Speech bubble circle + small bottom pointer
    ctx.fillStyle = 'rgba(15, 23, 42, 0.94)';
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.85)';
    ctx.lineWidth = 5;

    ctx.beginPath();
    ctx.arc(64, 56, 46, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Small triangle tail at bottom
    ctx.beginPath();
    ctx.moveTo(52, 99);
    ctx.lineTo(76, 99);
    ctx.lineTo(64, 118);
    ctx.closePath();
    ctx.fill();

    // Big crisp emoji centered
    ctx.font = '56px "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(emoji, 64, 59);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  emoteTextureCache.set(emoji, tex);
  return tex;
}

/** Lightweight 3D billboard emoji bubble that always faces the camera cleanly */
export function EmoteBubble3D({
  emote,
}: {
  emote: { emoji: string; key: number } | null | undefined;
}) {
  const spriteRef = useRef<THREE.Sprite>(null);
  const texture = useMemo(
    () => (emote ? getEmoteBubbleTexture(emote.emoji) : null),
    [emote?.emoji]
  );

  useFrame((state) => {
    if (!spriteRef.current || !emote) return;
    const age = (Date.now() - emote.key) * 0.001;
    const pop = Math.min(1, age * 7.5);
    const scale = (0.75 + pop * 0.45) + Math.sin(state.clock.elapsedTime * 6) * 0.04;
    spriteRef.current.scale.set(scale, scale, 1);
    spriteRef.current.position.y = 3.05 + Math.sin(state.clock.elapsedTime * 5) * 0.08;
  });

  if (!emote || !texture) return null;

  return (
    <sprite ref={spriteRef} position={[0, 3.05, 0]} scale={[1.15, 1.15, 1]}>
      <spriteMaterial map={texture} transparent depthTest={false} />
    </sprite>
  );
}

function createChatBubbleTexture(text: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 148;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // Split text into up to 2 crisp lines
    ctx.font = '700 28px "Inter", "Segoe UI", system-ui, sans-serif';
    const words = text.trim().split(/\s+/);
    const lines: string[] = [];
    let current = '';
    const maxW = 440;
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (ctx.measureText(candidate).width <= maxW) {
        current = candidate;
      } else {
        if (current) lines.push(current);
        current = word;
        if (lines.length === 1) break;
      }
    }
    if (current && lines.length < 2) lines.push(current);
    if (lines.length === 2 && words.join(' ').length > lines.join(' ').length) {
      while (lines[1].length > 3 && ctx.measureText(`${lines[1]}…`).width > maxW) {
        lines[1] = lines[1].slice(0, -1);
      }
      lines[1] = `${lines[1]}…`;
    }

    const textW = Math.max(
      140,
      ...lines.map((l) => Math.min(maxW, ctx.measureText(l).width))
    );
    const boxW = Math.min(492, textW + 52);
    const boxH = lines.length > 1 ? 94 : 64;
    const x = (canvas.width - boxW) / 2;
    const y = 114 - boxH;
    const r = 24;

    ctx.fillStyle = 'rgba(15, 23, 42, 0.94)';
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.9)';
    ctx.lineWidth = 4;

    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + boxW - r, y);
    ctx.quadraticCurveTo(x + boxW, y, x + boxW, y + r);
    ctx.lineTo(x + boxW, y + boxH - r);
    ctx.quadraticCurveTo(x + boxW, y + boxH, x + boxW - r, y + boxH);
    ctx.lineTo(x + r, y + boxH);
    ctx.quadraticCurveTo(x, y + boxH, x, y + boxH - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Small pointer tail
    ctx.beginPath();
    ctx.moveTo(canvas.width / 2 - 14, y + boxH - 1);
    ctx.lineTo(canvas.width / 2 + 14, y + boxH - 1);
    ctx.lineTo(canvas.width / 2, y + boxH + 18);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#f8fafc';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (lines.length === 1) {
      ctx.fillText(lines[0], canvas.width / 2, y + boxH / 2 + 1);
    } else {
      ctx.fillText(lines[0], canvas.width / 2, y + boxH * 0.34);
      ctx.fillText(lines[1], canvas.width / 2, y + boxH * 0.7);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Lightweight 3D billboard chat speech bubble above a robot (60fps, zero DOM) */
export function ChatBubble3D({
  bubble,
  hasEmote = false,
}: {
  bubble: { text: string; key: number } | null | undefined;
  hasEmote?: boolean;
}) {
  const spriteRef = useRef<THREE.Sprite>(null);
  const texture = useMemo(
    () => (bubble ? createChatBubbleTexture(bubble.text) : null),
    [bubble?.text, bubble?.key]
  );

  useEffect(() => {
    return () => {
      texture?.dispose();
    };
  }, [texture]);

  useFrame((state) => {
    if (!spriteRef.current || !bubble) return;
    const age = (Date.now() - bubble.key) * 0.001;
    const pop = Math.min(1, age * 8);
    const sx = (2.6 + pop * 0.65);
    const sy = sx * (148 / 512);
    spriteRef.current.scale.set(sx, sy, 1);
    const baseY = hasEmote ? 3.85 : 3.25;
    spriteRef.current.position.y = baseY + Math.sin(state.clock.elapsedTime * 3.5) * 0.05;
  });

  if (!bubble || !texture) return null;

  return (
    <sprite ref={spriteRef} position={[0, hasEmote ? 3.85 : 3.25, 0]} scale={[3.2, 0.92, 1]}>
      <spriteMaterial map={texture} transparent depthTest={false} />
    </sprite>
  );
}

export interface RobotColorTheme {
  torso: string;
  arms: string;
  glow: string;
  backpack: string;
}

/**
 * Deterministic join-order palette:
 * 1st user in the office = original signature Blue robot
 * 2nd user = Red copy, 3rd = Emerald, 4th = Purple, etc.
 */
export const ROBOT_PALETTE: RobotColorTheme[] = [
  { torso: '#3b82f6', arms: '#60a5fa', glow: '#38bdf8', backpack: '#f59e0b' }, // 1. Blue (original)
  { torso: '#ef4444', arms: '#f87171', glow: '#fca5a5', backpack: '#facc15' }, // 2. Red
  { torso: '#10b981', arms: '#34d399', glow: '#6ee7b7', backpack: '#f59e0b' }, // 3. Emerald
  { torso: '#8b5cf6', arms: '#a78bfa', glow: '#c4b5fd', backpack: '#ec4899' }, // 4. Purple
  { torso: '#f97316', arms: '#fb923c', glow: '#fdba74', backpack: '#38bdf8' }, // 5. Orange
  { torso: '#ec4899', arms: '#f472b6', glow: '#f9a8d4', backpack: '#facc15' }, // 6. Pink
  { torso: '#06b6d4', arms: '#22d3ee', glow: '#67e8f9', backpack: '#f97316' }, // 7. Cyan
  { torso: '#eab308', arms: '#facc15', glow: '#fde047', backpack: '#6366f1' }, // 8. Yellow
];

export function getRobotThemeByColor(torsoColor?: string): RobotColorTheme {
  if (!torsoColor) return ROBOT_PALETTE[0];
  return (
    ROBOT_PALETTE.find((t) => t.torso === torsoColor) ?? {
      torso: torsoColor,
      arms: torsoColor,
      glow: torsoColor,
      backpack: '#f59e0b',
    }
  );
}

interface RobotModelProps {
  color: string;
  bodyRef?: RefObject<THREE.Group | null>;
  leftArmRef?: RefObject<THREE.Mesh | null>;
  rightArmRef?: RefObject<THREE.Mesh | null>;
  leftLegRef?: RefObject<THREE.Mesh | null>;
  rightLegRef?: RefObject<THREE.Mesh | null>;
}

export function RobotModel({
  color,
  bodyRef,
  leftArmRef,
  rightArmRef,
  leftLegRef,
  rightLegRef,
}: RobotModelProps) {
  const theme = getRobotThemeByColor(color);

  return (
    <group ref={bodyRef}>
      {/* Torso */}
      <mesh position={[0, 1.05, 0]} castShadow>
        <boxGeometry args={[0.66, 0.72, 0.42]} />
        <meshStandardMaterial color={theme.torso} roughness={0.45} />
      </mesh>

      {/* Backpack */}
      <mesh position={[0, 1.08, -0.3]} castShadow>
        <boxGeometry args={[0.46, 0.52, 0.24]} />
        <meshStandardMaterial color={theme.backpack} roughness={0.5} />
      </mesh>

      {/* Head */}
      <mesh position={[0, 1.72, 0]} castShadow>
        <boxGeometry args={[0.56, 0.54, 0.52]} />
        <meshStandardMaterial color="#f8fafc" roughness={0.35} />
      </mesh>

      {/* Glowing Visor / Eyes */}
      <mesh position={[0, 1.74, 0.27]}>
        <boxGeometry args={[0.42, 0.2, 0.04]} />
        <meshStandardMaterial
          color="#0f172a"
          emissive={theme.glow}
          emissiveIntensity={1.2}
          roughness={0.2}
        />
      </mesh>

      {/* Antenna */}
      <mesh position={[0, 2.12, 0]} castShadow>
        <cylinderGeometry args={[0.025, 0.025, 0.28, 8]} />
        <meshStandardMaterial color="#94a3b8" metalness={0.5} roughness={0.3} />
      </mesh>
      <mesh position={[0, 2.28, 0]}>
        <sphereGeometry args={[0.075, 12, 12]} />
        <meshStandardMaterial
          color={theme.glow}
          emissive={theme.glow}
          emissiveIntensity={1.6}
        />
      </mesh>

      {/* Arms */}
      <mesh ref={leftArmRef} position={[-0.45, 1.04, 0]} castShadow>
        <boxGeometry args={[0.2, 0.62, 0.22]} />
        <meshStandardMaterial color={theme.arms} roughness={0.45} />
      </mesh>
      <mesh ref={rightArmRef} position={[0.45, 1.04, 0]} castShadow>
        <boxGeometry args={[0.2, 0.62, 0.22]} />
        <meshStandardMaterial color={theme.arms} roughness={0.45} />
      </mesh>

      {/* Legs */}
      <mesh ref={leftLegRef} position={[-0.18, 0.38, 0]} castShadow>
        <boxGeometry args={[0.24, 0.68, 0.26]} />
        <meshStandardMaterial color="#1e293b" roughness={0.6} />
      </mesh>
      <mesh ref={rightLegRef} position={[0.18, 0.38, 0]} castShadow>
        <boxGeometry args={[0.24, 0.68, 0.26]} />
        <meshStandardMaterial color="#1e293b" roughness={0.6} />
      </mesh>
    </group>
  );
}
