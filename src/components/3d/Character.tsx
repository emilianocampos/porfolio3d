import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import {
  BOX_OBSTACLES,
  type InteractiveZone,
  OFFICE_BOUNDS,
  SPAWN_PORTAL,
  TRAMPOLINE,
  ZONES,
  type ZoneId,
} from '../../data/portfolioData';
import {
  characterState,
  mobileInput,
  navigationState,
} from '../../state/inputState';
import { ChatBubble3D, EmoteBubble3D, RobotModel } from './RobotModel';
import { cinemaClock } from './CinemaCamera';

interface CharacterProps {
  disabled: boolean;
  cinemaMode?: boolean;
  color: string;
  localEmote: { emoji: string; key: number } | null;
  localChatBubble: { text: string; key: number } | null;
  onZoneChange: (zone: InteractiveZone | null) => void;
  onNearCVChange: (near: boolean) => void;
  onNearAssistantChange: (near: boolean) => void;
  onArriveAutoWalk: (zoneId: ZoneId) => void;
}

const MOVE_SPEED = 6.2;
const RUN_MULTIPLIER = 1.55;
const JUMP_VELOCITY = 8.6;
const GRAVITY = 22;
const CHARACTER_RADIUS = 0.55;

export function Character({
  disabled,
  cinemaMode = false,
  color,
  localEmote,
  localChatBubble,
  onZoneChange,
  onNearCVChange,
  onNearAssistantChange,
  onArriveAutoWalk,
}: CharacterProps) {
  const groupRef = useRef<THREE.Group>(null);
  const bodyRef = useRef<THREE.Group>(null);
  const leftLegRef = useRef<THREE.Mesh>(null);
  const rightLegRef = useRef<THREE.Mesh>(null);
  const leftArmRef = useRef<THREE.Mesh>(null);
  const rightArmRef = useRef<THREE.Mesh>(null);

  const keys = useRef<Record<string, boolean>>({});
  const velocityY = useRef(0);
  const isGrounded = useRef(true);
  const walkCycle = useRef(0);
  const currentZoneId = useRef<string | null>(null);
  const nearCVRef = useRef(false);
  const nearAssistantRef = useRef(false);

  const { camera, gl, size } = useThree();
  const cameraTarget = useRef(new THREE.Vector3(0, 1, -5.4));
  const desiredCameraTarget = useRef(new THREE.Vector3(0, 1, -5.4));
  const desiredCameraPos = useRef(new THREE.Vector3(0, 3.4, 4.8));

  // Orbit camera state (starts at eye-level behind robot facing the wall sign & spawn pad)
  const cameraYaw = useRef(0);
  const cameraPitch = useRef(0.24);
  const cameraDist = useRef(10.5);

  // When exiting cinema/intro mode, place the robot cleanly back on the Oscars spawn pad
  const prevCinemaRef = useRef(cinemaMode);
  useEffect(() => {
    if (prevCinemaRef.current && !cinemaMode && groupRef.current) {
      groupRef.current.position.set(0, 0, -5.4);
      groupRef.current.rotation.y = 0;
      velocityY.current = 0;
      isGrounded.current = true;
      characterState.x = 0;
      characterState.y = 0;
      characterState.z = -5.4;
      characterState.vx = 0;
      characterState.vz = 0;
      characterState.rotY = 0;
      cameraYaw.current = 0;
      cameraPitch.current = 0.24;
      cameraDist.current = 10.5;
    }
    prevCinemaRef.current = cinemaMode;
  }, [cinemaMode]);

  useEffect(() => {
    const dom = gl.domElement;
    dom.style.touchAction = 'none';

    const pointers = new Map<number, { x: number; y: number }>();
    let lastPinchDist: number | null = null;

    const getPinchDist = () => {
      const pts = Array.from(pointers.values());
      if (pts.length < 2) return null;
      return Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
    };

    const handlePointerDown = (e: PointerEvent) => {
      if (disabled) return;
      try {
        dom.setPointerCapture(e.pointerId);
      } catch {
        // ignore if pointer cannot be captured
      }
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 2) {
        lastPinchDist = getPinchDist();
      }
    };

    const handlePointerMove = (e: PointerEvent) => {
      if (disabled || !pointers.has(e.pointerId)) return;
      const prev = pointers.get(e.pointerId)!;
      const dx = e.clientX - prev.x;
      const dy = e.clientY - prev.y;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (pointers.size === 2) {
        // Two-finger pinch-to-zoom on mobile
        const nextDist = getPinchDist();
        if (nextDist !== null && lastPinchDist !== null) {
          const deltaPinch = lastPinchDist - nextDist;
          cameraDist.current = Math.max(
            8.5,
            Math.min(28, cameraDist.current + deltaPinch * 0.035)
          );
        }
        lastPinchDist = nextDist;
      } else if (pointers.size === 1) {
        // Single-finger / mouse drag to orbit camera smoothly in all directions
        cameraYaw.current -= dx * 0.008;
        cameraPitch.current = Math.max(
          0.06,
          Math.min(1.56, cameraPitch.current + dy * 0.006)
        );
      }
    };

    const handlePointerUp = (e: PointerEvent) => {
      pointers.delete(e.pointerId);
      try {
        if (dom.hasPointerCapture(e.pointerId)) {
          dom.releasePointerCapture(e.pointerId);
        }
      } catch {
        // ignore
      }
      if (pointers.size < 2) {
        lastPinchDist = null;
      }
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (!disabled) {
        e.preventDefault();
      }
    };

    const handleWheel = (e: WheelEvent) => {
      if (disabled) return;
      cameraDist.current = Math.max(
        8.5,
        Math.min(28, cameraDist.current + e.deltaY * 0.01)
      );
    };

    dom.addEventListener('pointerdown', handlePointerDown);
    dom.addEventListener('pointermove', handlePointerMove);
    dom.addEventListener('pointerup', handlePointerUp);
    dom.addEventListener('pointercancel', handlePointerUp);
    dom.addEventListener('lostpointercapture', handlePointerUp);
    dom.addEventListener('touchmove', handleTouchMove, { passive: false });
    dom.addEventListener('wheel', handleWheel, { passive: true });

    return () => {
      dom.removeEventListener('pointerdown', handlePointerDown);
      dom.removeEventListener('pointermove', handlePointerMove);
      dom.removeEventListener('pointerup', handlePointerUp);
      dom.removeEventListener('pointercancel', handlePointerUp);
      dom.removeEventListener('lostpointercapture', handlePointerUp);
      dom.removeEventListener('touchmove', handleTouchMove);
      dom.removeEventListener('wheel', handleWheel);
    };
  }, [gl, disabled]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }
      keys.current[e.code] = true;
    };
    const handleKeyUp = (e: KeyboardEvent) => {
      keys.current[e.code] = false;
    };
    const handleBlur = () => {
      keys.current = {};
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', handleBlur);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleBlur);
    };
  }, []);

  useFrame((state, rawDelta) => {
    const delta = Math.min(rawDelta, 0.05);
    const char = groupRef.current;
    if (!char) return;

    if (cinemaMode) {
      // Fast, action-packed 3.5s opening:
      // 0.0-1.6s: sprint & smash "EMI CAMPOS" (z=11.4)
      // 1.6-2.7s: huge heroic jump right into the flying PatrolDrone at z=6.2 -> BOOM!
      const ct = cinemaClock.elapsed;
      const prevX = char.position.x;
      const prevZ = char.position.z;

      if (ct < 1.55) {
        // Hold 1.55s with "EMI CAMPOS" completely intact before sprinting & smashing!
        char.position.set(0, 0, 15.2);
        char.rotation.y = Math.PI;
        velocityY.current = 0;
        isGrounded.current = true;
        if (leftLegRef.current) leftLegRef.current.rotation.x = 0;
        if (rightLegRef.current) rightLegRef.current.rotation.x = 0;
        if (leftArmRef.current) leftArmRef.current.rotation.x = 0;
        if (rightArmRef.current) rightArmRef.current.rotation.x = 0;
        if (bodyRef.current) {
          bodyRef.current.position.y = Math.sin(state.clock.elapsedTime * 2.6) * 0.035;
        }
      } else if (ct < 4.25) {
        const runProgress = (ct - 1.55) / 2.7;
        char.position.x = Math.sin(runProgress * Math.PI * 2) * 0.35;
        char.position.z = THREE.MathUtils.lerp(15.2, 3.6, runProgress);
        char.rotation.y = Math.PI;

        // Big jump timed right after smashing EMI CAMPOS to hit the drone at z ≈ 6.2!
        if (ct >= 2.95 && ct <= 3.85) {
          const jumpP = (ct - 2.95) / 0.9;
          char.position.y = Math.sin(jumpP * Math.PI) * 1.85;
        } else {
          char.position.y = 0;
        }

        walkCycle.current += delta * 17;
        const swing = Math.sin(walkCycle.current) * 0.82;
        if (leftLegRef.current) leftLegRef.current.rotation.x = swing;
        if (rightLegRef.current) rightLegRef.current.rotation.x = -swing;
        if (leftArmRef.current) leftArmRef.current.rotation.x = -swing * 0.9;
        if (rightArmRef.current) rightArmRef.current.rotation.x = swing * 0.9;
        if (bodyRef.current) {
          bodyRef.current.position.y = Math.abs(Math.sin(walkCycle.current)) * 0.11;
        }
      } else {
        // Quick heroic turn toward camera on the red carpet
        char.position.y = 0;
        let angleDiff = 0 - char.rotation.y;
        while (angleDiff > Math.PI) angleDiff -= Math.PI * 2;
        while (angleDiff < -Math.PI) angleDiff += Math.PI * 2;
        char.rotation.y += angleDiff * Math.min(1, delta * 8);

        const damp = Math.min(1, delta * 12);
        if (leftLegRef.current) leftLegRef.current.rotation.x *= 1 - damp;
        if (rightLegRef.current) rightLegRef.current.rotation.x *= 1 - damp;
        if (leftArmRef.current) leftArmRef.current.rotation.x *= 1 - damp;
        if (rightArmRef.current) rightArmRef.current.rotation.x *= 1 - damp;
        if (bodyRef.current) {
          bodyRef.current.position.y = Math.sin(state.clock.elapsedTime * 2.6) * 0.035;
        }
      }

      // Publish live position & impact velocity so PhysicsProps + PatrolDrone react naturally!
      characterState.x = char.position.x;
      characterState.y = char.position.y;
      characterState.z = char.position.z;
      characterState.rotY = char.rotation.y;
      characterState.vx = (char.position.x - prevX) / Math.max(delta, 0.001);
      characterState.vz = (char.position.z - prevZ) / Math.max(delta, 0.001);
      return;
    }

    let moveX = 0;
    let moveZ = 0;
    let wantSprint = false;

    if (!disabled) {
      if (keys.current['KeyW'] || keys.current['ArrowUp']) moveZ -= 1;
      if (keys.current['KeyS'] || keys.current['ArrowDown']) moveZ += 1;
      if (keys.current['KeyA'] || keys.current['ArrowLeft']) moveX -= 1;
      if (keys.current['KeyD'] || keys.current['ArrowRight']) moveX += 1;

      // Merge virtual joystick input
      if (mobileInput.moveX !== 0 || mobileInput.moveZ !== 0) {
        moveX += mobileInput.moveX;
        moveZ += mobileInput.moveZ;
        if (mobileInput.sprint) wantSprint = true;
      }

      // Cancel auto-walk if user manually moves
      const manualInputLen = Math.hypot(moveX, moveZ);
      if (manualInputLen > 0.08) {
        navigationState.autoWalkTarget = null;
        // Rotate manual movement relative to current camera yaw so "up" always goes forward
        const cosYaw = Math.cos(cameraYaw.current);
        const sinYaw = Math.sin(cameraYaw.current);
        const worldX = moveX * cosYaw + moveZ * sinYaw;
        const worldZ = -moveX * sinYaw + moveZ * cosYaw;
        moveX = worldX;
        moveZ = worldZ;
      } else if (navigationState.autoWalkTarget) {
        const target = navigationState.autoWalkTarget;
        const dx = target.x - char.position.x;
        const dz = target.z - char.position.z;
        const dist = Math.hypot(dx, dz);
        if (dist < 0.85) {
          const arrivedId = target.zoneId;
          navigationState.autoWalkTarget = null;
          onArriveAutoWalk(arrivedId);
        } else {
          moveX = dx / dist;
          moveZ = dz / dist;
          wantSprint = dist > 4.5;
        }
      }

      if (keys.current['ShiftLeft'] || keys.current['ShiftRight']) {
        wantSprint = true;
      }

      if ((keys.current['Space'] || mobileInput.jumpRequested) && isGrounded.current) {
        velocityY.current = JUMP_VELOCITY;
        isGrounded.current = false;
      }
      mobileInput.jumpRequested = false;
    }

    const prevX = char.position.x;
    const prevZ = char.position.z;

    const inputLen = Math.hypot(moveX, moveZ);
    const isMoving = inputLen > 0.05;
    const isRunning = isMoving && wantSprint;
    const analogScale = Math.min(1, inputLen);
    const speed = MOVE_SPEED * (isRunning ? RUN_MULTIPLIER : 1) * analogScale;

    if (isMoving) {
      moveX /= inputLen;
      moveZ /= inputLen;

      let nextX = char.position.x + moveX * speed * delta;
      let nextZ = char.position.z + moveZ * speed * delta;

      // Resolve horizontal collisions with furniture ONLY when below the tabletop
      for (const box of BOX_OBSTACLES) {
        if (char.position.y >= box.topY - 0.18) continue;

        const closestX = Math.max(box.minX, Math.min(nextX, box.maxX));
        const closestZ = Math.max(box.minZ, Math.min(nextZ, box.maxZ));
        const dx = nextX - closestX;
        const dz = nextZ - closestZ;
        const distSq = dx * dx + dz * dz;

        if (distSq < CHARACTER_RADIUS * CHARACTER_RADIUS) {
          const dist = Math.sqrt(distSq);
          if (dist > 0.0001) {
            const push = CHARACTER_RADIUS - dist;
            nextX += (dx / dist) * push;
            nextZ += (dz / dist) * push;
          } else {
            nextZ = box.maxZ + CHARACTER_RADIUS;
          }
        }
      }

      // Clamp to rectangular office walls
      nextX = Math.max(
        OFFICE_BOUNDS.minX + CHARACTER_RADIUS,
        Math.min(OFFICE_BOUNDS.maxX - CHARACTER_RADIUS, nextX)
      );
      nextZ = Math.max(
        OFFICE_BOUNDS.minZ + CHARACTER_RADIUS,
        Math.min(OFFICE_BOUNDS.maxZ - CHARACTER_RADIUS, nextZ)
      );

      char.position.x = nextX;
      char.position.z = nextZ;

      // Smoothly rotate character toward movement direction
      const targetAngle = Math.atan2(moveX, moveZ);
      let angleDiff = targetAngle - char.rotation.y;
      while (angleDiff > Math.PI) angleDiff -= Math.PI * 2;
      while (angleDiff < -Math.PI) angleDiff += Math.PI * 2;
      char.rotation.y += angleDiff * Math.min(1, delta * 12);
    }

    // Compute walkable support height (floor = 0, trampoline mat, or tabletop of any desk/sofa under player)
    const prevY = char.position.y;
    let supportY = 0;
    const onTrampoline =
      Math.hypot(char.position.x - TRAMPOLINE.x, char.position.z - TRAMPOLINE.z) <=
      TRAMPOLINE.radius;
    if (onTrampoline && prevY >= TRAMPOLINE.topY - 0.35) {
      supportY = Math.max(supportY, TRAMPOLINE.topY);
    }
    for (const box of BOX_OBSTACLES) {
      const overX =
        char.position.x >= box.minX - 0.18 && char.position.x <= box.maxX + 0.18;
      const overZ =
        char.position.z >= box.minZ - 0.18 && char.position.z <= box.maxZ + 0.18;
      if (overX && overZ && prevY >= box.topY - 0.22) {
        supportY = Math.max(supportY, box.topY);
      }
    }

    // Vertical jump, landing on tables, trampoline 2.4x super-bounce, and walking off edges
    if (char.position.y > supportY || velocityY.current > 0) {
      isGrounded.current = false;
      velocityY.current -= GRAVITY * delta;
      char.position.y += velocityY.current * delta;
      if (char.position.y <= supportY) {
        char.position.y = supportY;
        if (onTrampoline) {
          // 1.55x velocity yields 2.4x jump height (v^2 / 2g)
          velocityY.current = JUMP_VELOCITY * 1.55;
          isGrounded.current = false;
        } else {
          velocityY.current = 0;
          isGrounded.current = true;
        }
      }
    } else {
      char.position.y = supportY;
      if (onTrampoline) {
        velocityY.current = JUMP_VELOCITY * 1.55;
        isGrounded.current = false;
      } else {
        velocityY.current = 0;
        isGrounded.current = true;
      }
    }

    // Procedural limb & body animation
    const t = state.clock.elapsedTime;
    if (isMoving && isGrounded.current) {
      walkCycle.current += delta * (isRunning ? 15 : 10);
      const swing = Math.sin(walkCycle.current) * (isRunning ? 0.75 : 0.52);
      if (leftLegRef.current) leftLegRef.current.rotation.x = swing;
      if (rightLegRef.current) rightLegRef.current.rotation.x = -swing;
      if (leftArmRef.current) leftArmRef.current.rotation.x = -swing * 0.85;
      if (rightArmRef.current) rightArmRef.current.rotation.x = swing * 0.85;
      if (bodyRef.current) {
        bodyRef.current.position.y = Math.abs(Math.sin(walkCycle.current)) * 0.1;
      }
    } else {
      // Smoothly return limbs to idle
      const damp = Math.min(1, delta * 10);
      if (leftLegRef.current) leftLegRef.current.rotation.x *= 1 - damp;
      if (rightLegRef.current) rightLegRef.current.rotation.x *= 1 - damp;
      if (leftArmRef.current) leftArmRef.current.rotation.x *= 1 - damp;
      if (rightArmRef.current) rightArmRef.current.rotation.x *= 1 - damp;
      if (bodyRef.current) {
        bodyRef.current.position.y = Math.sin(t * 2.6) * 0.035;
      }
    }

    // Teleport back to the Oscars red carpet spawn pad when stepping into the Spawn Portal
    if (
      Math.hypot(char.position.x - SPAWN_PORTAL.x, char.position.z - SPAWN_PORTAL.z) <=
      SPAWN_PORTAL.radius
    ) {
      char.position.set(0, 0.35, -5.4);
      char.rotation.y = 0;
      velocityY.current = 2.4;
      isGrounded.current = false;
      navigationState.autoWalkTarget = null;
    }

    // Publish live position, rotation & velocity for PhysicsProps & Realtime broadcast
    characterState.x = char.position.x;
    characterState.y = char.position.y;
    characterState.z = char.position.z;
    characterState.rotY = char.rotation.y;
    characterState.vx = (char.position.x - prevX) / Math.max(delta, 0.001);
    characterState.vz = (char.position.z - prevZ) / Math.max(delta, 0.001);

    // Check interactive zone proximity
    let foundZone: InteractiveZone | null = null;
    for (const zone of ZONES) {
      const dist = Math.hypot(
        char.position.x - zone.position[0],
        char.position.z - zone.position[2]
      );
      if (dist <= zone.radius) {
        foundZone = zone;
        break;
      }
    }
    const nextZoneId = foundZone ? foundZone.id : null;
    if (nextZoneId !== currentZoneId.current) {
      currentZoneId.current = nextZoneId;
      onZoneChange(foundZone);
    }

    // Check proximity to the white pillar CV display ([3.6, 0, -1.65])
    const distToCV = Math.hypot(char.position.x - 3.6, char.position.z - -1.65);
    const isNearCV = distToCV <= 3.35;
    if (isNearCV !== nearCVRef.current) {
      nearCVRef.current = isNearCV;
      onNearCVChange(isNearCV);
    }

    // Check proximity to the AI Secretary Robot ([-4.55, 0, -9.85])
    const distToAI = Math.hypot(char.position.x - -4.55, char.position.z - -9.85);
    const isNearAI = distToAI <= 3.45;
    if (isNearAI !== nearAssistantRef.current) {
      nearAssistantRef.current = isNearAI;
      onNearAssistantChange(isNearAI);
    }

    if (cinemaMode) return;

    // Smooth spherical follow camera controlled by finger/mouse drag
    const isPortrait = size.height > size.width;
    const dist = isPortrait ? cameraDist.current * 1.16 : cameraDist.current;
    const horiz = Math.cos(cameraPitch.current) * dist;
    const vert = Math.sin(cameraPitch.current) * dist;

    desiredCameraPos.current.set(
      char.position.x + Math.sin(cameraYaw.current) * horiz,
      char.position.y + 0.9 + vert,
      char.position.z + Math.cos(cameraYaw.current) * horiz
    );
    camera.position.lerp(desiredCameraPos.current, Math.min(1, delta * 9));

    desiredCameraTarget.current.set(
      char.position.x,
      char.position.y + 0.95,
      char.position.z
    );
    cameraTarget.current.lerp(desiredCameraTarget.current, Math.min(1, delta * 10));
    camera.lookAt(cameraTarget.current);
  });

  return (
    <group ref={groupRef} position={[0, 0, -5.4]}>
      {/* Floating 3D emoji & chat speech bubbles above your robot */}
      <EmoteBubble3D emote={localEmote} />
      <ChatBubble3D bubble={localChatBubble} hasEmote={Boolean(localEmote)} />

      {/* Ground contact shadow disc */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0]}>
        <circleGeometry args={[0.55, 24]} />
        <meshBasicMaterial color="#0f172a" transparent opacity={0.28} />
      </mesh>

      <RobotModel
        color={color}
        bodyRef={bodyRef}
        leftArmRef={leftArmRef}
        rightArmRef={rightArmRef}
        leftLegRef={leftLegRef}
        rightLegRef={rightLegRef}
      />
    </group>
  );
}
