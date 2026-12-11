import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import type { WindCodeResult, WindFace } from '@udomstr/solver';

const faceOrder: WindFace[] = ['X+', 'X−', 'Y+', 'Y−', 'Roof'];
const colorFor = (pressure: number, max: number) => {
  const t = Math.min(1, Math.abs(pressure) / Math.max(max, 1e-9));
  return pressure >= 0 ? new THREE.Color().lerpColors(new THREE.Color('#fff1cf'), new THREE.Color('#df3f36'), t)
    : new THREE.Color().lerpColors(new THREE.Color('#e8f8ff'), new THREE.Color('#1769c2'), t);
};

/** Three.js pressure model: red/yellow pushes into a face; blue suction arrows point out. */
export default function WindPressure3D({ result, section }: { result: WindCodeResult; section: 'none' | 'horizontal' | 'vertical' }) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = host.current;
    if (!element) return;
    const width = Math.max(320, element.clientWidth), height = 370;
    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#071525');
    const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 100);
    camera.position.set(6.5, -8, 5.5); camera.lookAt(0, 0, 1.2);
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.setSize(width, height);
    element.replaceChildren(renderer.domElement);
    scene.add(new THREE.HemisphereLight('#d9f4ff', '#1b2434', 1.8));
    const sun = new THREE.DirectionalLight('#ffffff', 2); sun.position.set(4, -5, 8); scene.add(sun);
    const gx = result.geometry.maxX - result.geometry.minX, gy = result.geometry.maxY - result.geometry.minY;
    const gz = result.geometry.floors.at(-1)!.z - result.geometry.floors[0].z;
    const scale = 3.2 / Math.max(gx, gy, gz);
    const sx = gx * scale, sy = gy * scale, sz = gz * scale;
    const pressure = new Map(result.surfaces.map((surface) => [surface.face, surface.pressure]));
    const maxPressure = Math.max(...result.surfaces.map((surface) => Math.abs(surface.pressure)), 1e-9);
    // BoxGeometry material groups are +X, −X, +Y, −Y, +Z, −Z.
    const materials = [...faceOrder, 'Base' as const].map((face) => new THREE.MeshStandardMaterial({
      color: face === 'Base' ? '#24394c' : colorFor(pressure.get(face) ?? 0, maxPressure),
      transparent: true, opacity: 0.88, roughness: 0.55, metalness: 0.05, side: THREE.DoubleSide,
      clippingPlanes: section === 'horizontal' ? [new THREE.Plane(new THREE.Vector3(0, 0, -1), sz * 0.58)]
        : section === 'vertical' ? [new THREE.Plane(new THREE.Vector3(-1, 0, 0), 0)] : [],
    }));
    renderer.localClippingEnabled = section !== 'none';
    const building = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), materials);
    building.position.z = sz / 2; scene.add(building);
    const edge = new THREE.LineSegments(new THREE.EdgesGeometry(building.geometry), new THREE.LineBasicMaterial({ color: '#e6f3ff', transparent: true, opacity: 0.8 }));
    edge.position.copy(building.position); scene.add(edge);
    const centres: Record<WindFace, THREE.Vector3> = {
      'X+': new THREE.Vector3(sx / 2, 0, sz * 0.55), 'X−': new THREE.Vector3(-sx / 2, 0, sz * 0.55),
      'Y+': new THREE.Vector3(0, sy / 2, sz * 0.55), 'Y−': new THREE.Vector3(0, -sy / 2, sz * 0.55), Roof: new THREE.Vector3(0, 0, sz),
    };
    const normals: Record<WindFace, THREE.Vector3> = {
      'X+': new THREE.Vector3(1, 0, 0), 'X−': new THREE.Vector3(-1, 0, 0),
      'Y+': new THREE.Vector3(0, 1, 0), 'Y−': new THREE.Vector3(0, -1, 0), Roof: new THREE.Vector3(0, 0, 1),
    };
    for (const surface of result.surfaces) {
      const normal = normals[surface.face];
      const direction = surface.pressure >= 0 ? normal.clone().multiplyScalar(-1) : normal.clone();
      const origin = centres[surface.face].clone().addScaledVector(normal, surface.pressure >= 0 ? 0.75 : 0.06);
      const arrow = new THREE.ArrowHelper(direction, origin, 0.62, surface.pressure >= 0 ? 0xffc247 : 0x54c7ff, 0.18, 0.09);
      scene.add(arrow);
    }
    const floor = new THREE.GridHelper(12, 24, '#274861', '#183247'); floor.position.z = 0; scene.add(floor);
    // Animated particles are streamlines in the incoming direction, bent around the envelope and into the wake.
    const count = 260, positions = new Float32Array(count * 3);
    const theta = result.input.angle * Math.PI / 180, flow = new THREE.Vector2(Math.cos(theta), Math.sin(theta));
    const cross = new THREE.Vector2(-flow.y, flow.x);
    const seed = Array.from({ length: count }, (_, i) => ({ u: (i * 0.61803398875) % 1, v: ((i * 37) % count) / count, z: ((i * 83) % count) / count }));
    const updateParticles = (time: number) => {
      for (let i = 0; i < count; i++) {
        const s = seed[i];
        const along = ((s.u + time * (0.035 + 0.02 * s.z)) % 1 - 0.5) * 10;
        let across = (s.v - 0.5) * 7;
        const near = Math.exp(-along * along / 2.2);
        const sign = across >= 0 ? 1 : -1;
        across += sign * near * (0.5 + 0.45 * (1 - s.z));
        if (along > 1.1) across += Math.sin(along * 2.2 + s.v * 12 + time * 4) * Math.exp(-(along - 1.1) / 4) * 0.38;
        positions[i * 3] = flow.x * along + cross.x * across;
        positions[i * 3 + 1] = flow.y * along + cross.y * across;
        positions[i * 3 + 2] = 0.12 + s.z * (sz + 1.3);
      }
    };
    updateParticles(0);
    const particleGeometry = new THREE.BufferGeometry(); particleGeometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const particleMaterial = new THREE.PointsMaterial({ color: '#68d9ff', size: 0.045, transparent: true, opacity: 0.86, depthWrite: false });
    const particles = new THREE.Points(particleGeometry, particleMaterial); scene.add(particles);
    let frame = 0, stopped = false;
    const animate = (now: number) => {
      if (stopped) return;
      updateParticles(now / 1000); particleGeometry.attributes.position.needsUpdate = true;
      building.rotation.z = 0; edge.rotation.z = 0;
      renderer.render(scene, camera); frame = requestAnimationFrame(animate);
    };
    frame = requestAnimationFrame(animate);
    const resize = () => { const w = Math.max(320, element.clientWidth); camera.aspect = w / height; camera.updateProjectionMatrix(); renderer.setSize(w, height); };
    const observer = new ResizeObserver(resize); observer.observe(element);
    return () => { stopped = true; cancelAnimationFrame(frame); observer.disconnect(); renderer.dispose(); building.geometry.dispose(); particleGeometry.dispose(); materials.forEach((m) => m.dispose()); particleMaterial.dispose(); element.replaceChildren(); };
  }, [result, section]);
  return <div className="wind-pressure-3d" ref={host} role="img" aria-label="มุมมองสามมิติของแรงดันลม ลูกศรแรงดันและ suction พร้อม streamlines เคลื่อนไหว" />;
}
