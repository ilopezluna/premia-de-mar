import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { FLYOVER_STOPS } from './places';
import type { Landmark, NavMode } from './types';

interface FlightAnim {
  startPos: THREE.Vector3;
  endPos: THREE.Vector3;
  startTarget: THREE.Vector3;
  endTarget: THREE.Vector3;
  elapsed: number;
  duration: number;
}

export class CameraController {
  readonly controls: OrbitControls;
  mode: NavMode = 'explore';
  flyoverIndex = 0;
  flyoverPaused = false;

  private keys = new Set<string>();
  private flight: FlightAnim | null = null;
  private flyoverTimer = 0;
  private walkYaw = 0;
  private walkPitch = 0;
  private draggingWalk = false;
  private lastPointer = { x: 0, y: 0 };
  private onFlyoverStop?: (lm: Landmark) => void;
  private heightAt: (x: number, z: number) => number;
  private snapToStreet: (x: number, z: number) => [number, number];

  constructor(
    readonly camera: THREE.PerspectiveCamera,
    readonly domElement: HTMLElement,
    onFlyoverStop?: (lm: Landmark) => void,
    heightAt: (x: number, z: number) => number = () => 0,
    snapToStreet: (x: number, z: number) => [number, number] = (x, z) => [x, z],
  ) {
    this.onFlyoverStop = onFlyoverStop;
    this.heightAt = heightAt;
    this.snapToStreet = snapToStreet;
    this.controls = new OrbitControls(camera, domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.maxPolarAngle = Math.PI * 0.485;
    this.controls.minDistance = 12;
    this.controls.maxDistance = 1900;

    this.bindEvents();
  }

  private bindEvents() {
    window.addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      this.keys.add(e.code);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));

    this.domElement.addEventListener('pointerdown', (e) => {
      this.flight = null;
      if (this.mode === 'walk') {
        this.draggingWalk = true;
        this.lastPointer = { x: e.clientX, y: e.clientY };
      }
    });
    window.addEventListener('pointermove', (e) => {
      if (!this.draggingWalk || this.mode !== 'walk') return;
      const dx = e.clientX - this.lastPointer.x;
      const dy = e.clientY - this.lastPointer.y;
      this.lastPointer = { x: e.clientX, y: e.clientY };
      this.walkYaw -= dx * 0.004;
      this.walkPitch = Math.max(-0.45, Math.min(0.65, this.walkPitch - dy * 0.003));
    });
    window.addEventListener('pointerup', () => {
      this.draggingWalk = false;
    });
  }

  setMode(mode: NavMode) {
    this.mode = mode;
    this.flight = null;

    if (mode === 'walk') {
      this.controls.enabled = false;
      const dir = new THREE.Vector3();
      this.camera.getWorldDirection(dir);
      this.walkYaw = Math.atan2(-dir.x, -dir.z);
      this.walkPitch = 0;
      const [sx, sz] = this.snapToStreet(this.controls.target.x, this.controls.target.z);
      this.camera.position.set(sx, this.heightAt(sx, sz) + 2.1, sz);
    } else if (mode === 'flyover') {
      this.controls.enabled = false;
      this.flyoverPaused = false;
      this.flyoverTimer = 0;
      this.goToFlyoverStop(this.flyoverIndex);
    } else {
      this.controls.enabled = true;
      if (this.camera.position.y < 15) {
        this.camera.position.y = 85;
        this.camera.position.z += 90;
      }
      this.controls.update();
    }
  }

  goToFlyoverStop(index: number) {
    this.flyoverIndex = ((index % FLYOVER_STOPS.length) + FLYOVER_STOPS.length) % FLYOVER_STOPS.length;
    const stop = FLYOVER_STOPS[this.flyoverIndex];
    this.flyoverTimer = 0;
    this.flyToLandmark(stop, 2.2);
    this.onFlyoverStop?.(stop);
  }

  nextFlyoverStop() {
    this.goToFlyoverStop(this.flyoverIndex + 1);
  }

  flyToLandmark(lm: Landmark, duration = 1.4) {
    const gy = this.heightAt(lm.x, lm.z);
    const endTarget = new THREE.Vector3(lm.x, gy + 6, lm.z);
    const endPos =
      this.mode === 'walk'
        ? new THREE.Vector3(lm.x, gy + 1.85, lm.z + 25)
        : new THREE.Vector3(lm.x + lm.camOffset[0], gy + lm.camOffset[1], lm.z + lm.camOffset[2]);
    this.flyTo(endPos, endTarget, duration);
  }

  flyToPoint(x: number, z: number, distance = 150, duration = 1.2) {
    const gy = this.heightAt(x, z);
    const endTarget = new THREE.Vector3(x, gy + 1, z);
    const endPos =
      this.mode === 'walk'
        ? new THREE.Vector3(x, gy + 1.85, z)
        : new THREE.Vector3(x - distance * 0.5, gy + distance * 0.6, z + distance * 0.85);
    this.flyTo(endPos, endTarget, duration);
  }

  flyTo(endPos: THREE.Vector3, endTarget: THREE.Vector3, duration = 1.2) {
    this.flight = {
      startPos: this.camera.position.clone(),
      endPos,
      startTarget: this.controls.target.clone(),
      endTarget,
      elapsed: 0,
      duration,
    };
  }

  faceNorth() {
    const offset = this.camera.position.clone().sub(this.controls.target);
    const horiz = Math.hypot(offset.x, offset.z);
    const endPos = new THREE.Vector3(
      this.controls.target.x,
      this.camera.position.y,
      this.controls.target.z + Math.max(40, horiz),
    );
    this.flyTo(endPos, this.controls.target.clone(), 0.7);
  }

  zoom(factor: number) {
    if (this.mode !== 'explore') return;
    const offset = this.camera.position.clone().sub(this.controls.target);
    const nextLen = Math.max(
      this.controls.minDistance,
      Math.min(this.controls.maxDistance, offset.length() * factor),
    );
    offset.setLength(nextLen);
    this.camera.position.copy(this.controls.target).add(offset);
  }

  getHeadingRadians(): number {
    const dir = new THREE.Vector3();
    this.camera.getWorldDirection(dir);
    return Math.atan2(dir.x, -dir.z);
  }

  update(dt: number) {
    if (this.flight) {
      this.flight.elapsed += dt;
      const t = Math.min(1, this.flight.elapsed / this.flight.duration);
      const ease = 1 - Math.pow(1 - t, 3);
      this.camera.position.lerpVectors(this.flight.startPos, this.flight.endPos, ease);
      this.controls.target.lerpVectors(this.flight.startTarget, this.flight.endTarget, ease);
      this.camera.lookAt(this.controls.target);
      if (t >= 1) {
        this.flight = null;
        if (this.mode === 'walk') {
          const dir = new THREE.Vector3();
          this.camera.getWorldDirection(dir);
          this.walkYaw = Math.atan2(-dir.x, -dir.z);
          this.walkPitch = 0;
        }
      }
      return;
    }

    if (this.mode === 'flyover') {
      if (!this.flyoverPaused) {
        this.flyoverTimer += dt;
        // Gentle orbital drift around current stop
        const offset = this.camera.position.clone().sub(this.controls.target);
        offset.applyAxisAngle(new THREE.Vector3(0, 1, 0), dt * 0.12);
        this.camera.position.copy(this.controls.target).add(offset);
        this.camera.lookAt(this.controls.target);
        if (this.flyoverTimer > 8.5) {
          this.nextFlyoverStop();
        }
      }
      return;
    }

    const boost = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') ? 2.8 : 1;
    const forward = new THREE.Vector3();
    this.camera.getWorldDirection(forward);
    forward.y = 0;
    if (forward.lengthSq() > 0.0001) forward.normalize();
    const right = new THREE.Vector3().crossVectors(forward, new THREE.Vector3(0, 1, 0)).normalize();

    if (this.mode === 'walk') {
      const speed = 14 * boost * dt;
      if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) this.camera.position.addScaledVector(forward, speed);
      if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) this.camera.position.addScaledVector(forward, -speed);
      if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) this.camera.position.addScaledVector(right, speed);
      if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) this.camera.position.addScaledVector(right, -speed);
      this.camera.position.y = this.heightAt(this.camera.position.x, this.camera.position.z) + 1.85;

      const lookDir = new THREE.Vector3(
        -Math.sin(this.walkYaw) * Math.cos(this.walkPitch),
        Math.sin(this.walkPitch),
        -Math.cos(this.walkYaw) * Math.cos(this.walkPitch),
      );
      this.controls.target.copy(this.camera.position).addScaledVector(lookDir, 20);
      this.camera.lookAt(this.controls.target);
      return;
    }

    // Explore keyboard pan/fly
    const speed = Math.max(40, this.camera.position.y * 0.9) * boost * dt;
    const move = new THREE.Vector3();
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) move.addScaledVector(forward, speed);
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) move.addScaledVector(forward, -speed);
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) move.addScaledVector(right, speed);
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) move.addScaledVector(right, -speed);
    if (this.keys.has('KeyE')) move.y += speed * 0.7;
    if (this.keys.has('KeyQ')) move.y -= speed * 0.7;

    if (move.lengthSq() > 0) {
      this.camera.position.add(move);
      this.controls.target.add(move);
      this.camera.position.y = Math.max(8, this.camera.position.y);
      this.controls.target.y = Math.max(0, this.controls.target.y);
    }

    this.controls.update();
  }
}
