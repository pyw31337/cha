import * as THREE from "three";

const bands = new Uint8Array([
  150, 150, 150, 255,
  210, 210, 210, 255,
  255, 255, 255, 255,
]);

export const gradientMap = new THREE.DataTexture(bands, 3, 1);
gradientMap.minFilter = THREE.NearestFilter;
gradientMap.magFilter = THREE.NearestFilter;
gradientMap.colorSpace = THREE.NoColorSpace;
gradientMap.needsUpdate = true;

const cache = new Map<string, THREE.MeshToonMaterial>();

export function toon(color: string) {
  let material = cache.get(color);
  if (!material) {
    material = new THREE.MeshToonMaterial({ color, gradientMap });
    cache.set(color, material);
  }
  return material;
}

export const inkShell = new THREE.MeshBasicMaterial({
  color: "#14181c",
  side: THREE.BackSide,
});

export const CAR_COLORS = ["#3aa0ff", "#ffe14a", "#3ddc6e", "#ff5a1f", "#f2f4f7"] as const;
