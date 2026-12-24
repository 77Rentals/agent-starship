import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { ROOMS } from "../layout";
import { SIGN_H, signOpacity, signPlacement, signScale, zoomRatio, type ZoomView } from "../closeup";
import { signAtlas } from "../textures";

type Sign = { geometry: THREE.BufferGeometry; pos: [number, number, number] };

function buildSigns(): { texture: THREE.Texture; material: THREE.MeshBasicMaterial; signs: Sign[] } {
  const atlas = signAtlas(ROOMS.map((r) => ({ name: r.name, accent: r.accent })));
  const n = ROOMS.length;
  const signs = ROOMS.map((room, i) => {
    const { u, aspect } = atlas.rows[i];
    const g = new THREE.PlaneGeometry(SIGN_H * aspect, SIGN_H);
    g.translate(0, SIGN_H / 2, 0);
    const uv = g.attributes.uv as THREE.BufferAttribute;
    for (let k = 0; k < uv.count; k++) uv.setXY(k, u[0] + uv.getX(k) * (u[1] - u[0]), 1 - (i + 1) / n + uv.getY(k) / n);
    return { geometry: g, pos: signPlacement(room).pos };
  });
  const material = new THREE.MeshBasicMaterial({
    map: atlas.texture,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    toneMapped: false,
  });
  return { texture: atlas.texture, material, signs };
}

/**
 * A name sign over each room's door, shown only up close (see signOpacity). The signs turn to
 * face the camera and grow a little when it is far, so the names stay readable on a phone.
 * Hidden signs are skipped entirely, so the start view costs nothing.
 */
export default function RoomSigns({ view }: { view: ZoomView }) {
  const built = useMemo(buildSigns, []);
  useEffect(
    () => () => {
      built.signs.forEach((s) => s.geometry.dispose());
      built.material.dispose();
      built.texture.dispose();
    },
    [built],
  );

  const group = useRef<THREE.Group>(null);
  const last = useRef({ opacity: 0, yaw: Number.NaN, scale: Number.NaN });

  useFrame(({ camera }) => {
    const g = group.current;
    if (!g) return;
    const l = last.current;
    const opacity = signOpacity(zoomRatio(camera.zoom, view));
    if (opacity !== l.opacity) {
      l.opacity = opacity;
      built.material.opacity = opacity;
      g.visible = opacity > 0;
    }
    if (opacity === 0) return;
    // The camera's back axis, flattened: every sign turns square to the view. Read from the
    // quaternion, which is already this frame's, not from matrixWorld, which is last frame's.
    const { x, y, z, w } = camera.quaternion;
    const yaw = Math.atan2(2 * (x * z + w * y), 1 - 2 * (x * x + y * y));
    const scale = signScale(camera.zoom);
    if (Math.abs(yaw - l.yaw) < 1e-4 && Math.abs(scale - l.scale) < 1e-3) return;
    l.yaw = yaw;
    l.scale = scale;
    for (let i = 0; i < g.children.length; i++) {
      g.children[i].rotation.y = yaw;
      g.children[i].scale.setScalar(scale);
    }
  });

  return (
    <group ref={group} visible={false}>
      {built.signs.map((s, i) => (
        <mesh key={ROOMS[i].key} geometry={s.geometry} material={built.material} position={s.pos} renderOrder={3} />
      ))}
    </group>
  );
}
