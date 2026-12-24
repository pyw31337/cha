import { useLayoutEffect, useRef, type ReactNode } from "react";
import * as THREE from "three";
import { inkOutlineMaterial } from "@/game/theme3d";

type InkifyProps = {
  children: ReactNode;
  /** Skip meshes whose local bounding radius is below this (tiny bolts, badges). */
  minRadius?: number;
  /** Multiplier on the outline thickness. */
  weight?: number;
};

function isSkipped(mat: THREE.Material) {
  if (mat.transparent) return true;
  if (mat.blending === THREE.AdditiveBlending) return true;
  if (mat.side === THREE.DoubleSide) return true;
  if (mat.userData?.noInk) return true;
  return false;
}

function thicknessFor(radius: number, weight: number) {
  const base = radius > 6 ? 0.16 : radius > 2.4 ? 0.095 : radius > 0.7 ? 0.055 : radius > 0.3 ? 0.04 : 0.028;
  return base * weight;
}

/**
 * Wraps a procedural model and adds bold inverted-hull ink outlines to every
 * opaque mesh inside it (webtoon / comic-book silhouette). The hulls share the
 * source geometry and are attached as children so they follow every animation.
 */
export function Inkify({ children, minRadius = 0.12, weight = 1 }: InkifyProps) {
  const root = useRef<THREE.Group>(null);

  useLayoutEffect(() => {
    const g = root.current;
    if (!g) return;
    const hulls: THREE.Mesh[] = [];

    g.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      if ((obj as unknown as { isInstancedMesh?: boolean }).isInstancedMesh) return;
      if (mesh.userData.__inkHull) return;
      const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
      if (!mat) return;
      if (Array.isArray(mat)) {
        if (mat.every(isSkipped)) return;
      } else if (isSkipped(mat)) {
        return;
      }
      const geo = mesh.geometry as THREE.BufferGeometry | undefined;
      if (!geo || !geo.getAttribute("normal")) return;
      if (!geo.boundingSphere) geo.computeBoundingSphere();
      const radius = geo.boundingSphere?.radius ?? 0.5;
      if (radius < minRadius) return;

      const hull = new THREE.Mesh(geo, inkOutlineMaterial(thicknessFor(radius, weight)));
      hull.userData.__inkHull = true;
      hull.castShadow = false;
      hull.receiveShadow = false;
      hull.frustumCulled = mesh.frustumCulled;
      hull.renderOrder = mesh.renderOrder;
      mesh.add(hull);
      hulls.push(hull);
    });

    return () => {
      for (const h of hulls) h.removeFromParent();
    };
  }, [minRadius, weight]);

  return <group ref={root}>{children}</group>;
}
