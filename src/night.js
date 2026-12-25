import * as THREE from 'three';

/** Materials whose emissive glow follows the night factor (0 = day, 1 = night). */
export const nightMats = [];

export function nightify(mat, emissive, strength) {
  mat.emissive = new THREE.Color(emissive);
  mat.emissiveIntensity = 0;
  mat.userData.nightK = strength;
  nightMats.push(mat);
  return mat;
}

export function applyNight(night) {
  for (const m of nightMats) m.emissiveIntensity = night * m.userData.nightK;
}
