<script lang="ts">
  import { untrack } from 'svelte';
  import * as THREE from 'three';
  import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
  import { flatten, type Params, type Part } from './geometry';

  export interface Visible {
    wall: boolean;
    plate: boolean;
    slats: boolean;
    shelves: boolean;
  }
  let { parts, params, show }: { parts: Part[]; params: Params; show: Visible } = $props();

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x3a3a3a);
  const panel = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial({ color: 0xb8874f, roughness: 0.7 });
  const backing = new THREE.MeshStandardMaterial({ color: 0x8a6a45, roughness: 0.8 });
  const wall = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshStandardMaterial({ color: 0xbdbab4, roughness: 1 }),
  );
  wall.position.z = -1;
  // боковой свет, чтобы читался рельеф
  const sun = new THREE.DirectionalLight(0xffffff, 3.2);
  sun.position.set(-3, 1.5, 0.8);
  scene.add(panel, wall, sun, new THREE.AmbientLight(0xffffff, 0.5));

  // ламель: X контура — вверх, Y контура — от стены, толщина — вдоль ширины панели
  const upright = new THREE.Matrix4().makeBasis(
    new THREE.Vector3(0, 1, 0),
    new THREE.Vector3(0, 0, 1),
    new THREE.Vector3(1, 0, 0),
  );

  // что показывать: геометрия при этом не пересобирается
  function applyVisibility() {
    wall.visible = show.wall;
    panel.children.forEach((mesh) => {
      const kind = mesh.userData.kind as keyof Visible;
      mesh.visible = show[kind];
    });
  }
  $effect(() => {
    show.wall, show.plate, show.slats, show.shelves;
    applyVisibility();
  });

  const add = (geometry: THREE.BufferGeometry, material: THREE.Material, kind: keyof Visible) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.userData.kind = kind;
    panel.add(mesh);
  };

  $effect(() => {
    parts.forEach((part) => {
      if (part.plate) {
        const path = (outline: typeof part.outline) =>
          flatten(outline, 16).map(([x, y]) => new THREE.Vector2(x + part.x - params.width / 2, y + part.start - params.height / 2));
        const plan = new THREE.Shape(path(part.outline));
        part.holes?.forEach((hole) => plan.holes.push(new THREE.Path(path(hole))));
        const geometry = new THREE.ExtrudeGeometry(plan, { depth: part.plateT, bevelEnabled: false });
        geometry.translate(0, 0, part.plateZ ?? 0);
        add(geometry, backing, 'plate');
        return;
      }
      if (part.shelf) {
        const rear = params.back + 3;
        const plan = new THREE.Shape(
          flatten(part.outline).map(([x, y]) => new THREE.Vector2(part.x - x - params.width / 2, y + rear)),
        );
        const board = new THREE.ExtrudeGeometry(plan, { depth: params.thickness, bevelEnabled: false });
        board.rotateX(Math.PI / 2);
        board.translate(0, part.start - params.height / 2, 0);
        add(board, wood, 'shelves');
        return;
      }
      const shape = new THREE.Shape(
        flatten(part.outline).map(([x, y]) => new THREE.Vector2(x, y - (part.base ?? 0))),
      );
      const geometry = new THREE.ExtrudeGeometry(shape, {
        depth: params.thickness,
        bevelEnabled: false,
      });
      geometry.applyMatrix4(upright);
      const left = part.x - params.thickness / 2 - params.width / 2;
      geometry.translate(left, part.start - params.height / 2, 0);
      add(geometry, wood, 'slats');
    });
    wall.position.z = -Math.max(0, ...parts.map((part) => part.base ?? 0)) - 1;
    wall.scale.set(params.width * 1.6, params.height * 1.8, 1);
    untrack(applyVisibility);
    return () => {
      panel.children.forEach((mesh) => (mesh as THREE.Mesh).geometry.dispose());
      panel.clear();
    };
  });

  function view(node: HTMLDivElement) {
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(window.devicePixelRatio);
    node.appendChild(renderer.domElement);
    const camera = new THREE.PerspectiveCamera(35, 1, 10, 50000);
    const controls = new OrbitControls(camera, renderer.domElement);

    const size = Math.max(params.width / 1.6, params.height);
    camera.position.set(size * 1.5, size * 0.45, size * 1.65);
    controls.update();

    const resize = new ResizeObserver(() => {
      renderer.setSize(node.clientWidth, node.clientHeight);
      camera.aspect = node.clientWidth / node.clientHeight;
      camera.zoom = Math.min(1, camera.aspect / 1.6); // на узком экране отъезжаем
      camera.updateProjectionMatrix();
    });
    resize.observe(node);
    renderer.setAnimationLoop(() => renderer.render(scene, camera));

    return {
      destroy() {
        resize.disconnect();
        controls.dispose();
        renderer.dispose();
        renderer.domElement.remove();
      },
    };
  }
</script>

<div use:view></div>

<style>
  div { flex: 1; min-height: 0; overflow: hidden; }
</style>
