import * as THREE from "three";
import { describe, expect, it } from "vitest";

import { mergeStaticGroup } from "../batch";

function meshesIn(root: THREE.Object3D): THREE.Mesh[] {
  const result: THREE.Mesh[] = [];
  root.traverse((node) => {
    if ((node as THREE.Mesh).isMesh === true) result.push(node as THREE.Mesh);
  });
  return result;
}

function linesIn(root: THREE.Object3D): THREE.LineSegments[] {
  const result: THREE.LineSegments[] = [];
  root.traverse((node) => {
    if ((node as THREE.LineSegments).isLineSegments === true) {
      result.push(node as THREE.LineSegments);
    }
  });
  return result;
}

function positionCount(geometry: THREE.BufferGeometry): number {
  const position = geometry.getAttribute("position") as THREE.BufferAttribute;
  return position.count;
}

function nonIndexedVertexCount(geometry: THREE.BufferGeometry): number {
  if (geometry.index) return geometry.toNonIndexed().getAttribute("position").count;
  return positionCount(geometry);
}

describe("mergeStaticGroup", () => {
  it("merges static meshes sharing a material into one combined mesh", () => {
    const root = new THREE.Group();
    const material = new THREE.MeshStandardMaterial({ color: 0xffffff });
    const a = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material);
    const b = new THREE.Mesh(new THREE.SphereGeometry(1, 8, 6), material);
    b.position.set(2, 0, 0);
    root.add(a, b);

    const expectedVertices =
      nonIndexedVertexCount(a.geometry) + nonIndexedVertexCount(b.geometry);
    const stats = mergeStaticGroup(root);

    expect(stats.originalMeshes).toBe(2);
    expect(stats.mergedMeshes).toBe(1);

    const meshes = meshesIn(root);
    expect(meshes).toHaveLength(1);
    expect(meshes[0]!.material).toBe(material);
    expect(positionCount(meshes[0]!.geometry)).toBe(expectedVertices);
    expect(meshes[0]!.castShadow).toBe(true);
    expect(meshes[0]!.receiveShadow).toBe(true);

    const geometry = meshes[0]!.geometry;
    expect(geometry.getAttribute("normal")).toBeDefined();
    expect(geometry.getAttribute("uv")).toBeDefined();
    expect(material.dispose).toBeDefined();
  });

  it("merges static LineSegments by material into one LineSegments", () => {
    const root = new THREE.Group();
    const material = new THREE.LineBasicMaterial({ color: 0x2a1f18 });
    const a = new THREE.LineSegments(
      new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(1, 0, 0),
      ]),
      material
    );
    const b = new THREE.LineSegments(
      new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(0, 1, 0),
        new THREE.Vector3(0, 1, 1),
      ]),
      material
    );
    b.position.set(3, 0, 0);
    root.add(a, b);

    const stats = mergeStaticGroup(root);

    expect(stats.originalLines).toBe(2);
    expect(stats.mergedLines).toBe(1);

    const lines = linesIn(root);
    expect(lines).toHaveLength(1);
    expect(lines[0]!.material).toBe(material);
    expect(positionCount(lines[0]!.geometry)).toBe(4);
  });

  it("leaves dynamic nodes and descendants untouched", () => {
    const root = new THREE.Group();
    const staticMat = new THREE.MeshStandardMaterial({ color: 0xffffff });
    const dynamicMat = new THREE.MeshStandardMaterial({ color: 0xff0000 });

    const staticMesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), staticMat);
    const dynamicMesh = new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 1),
      dynamicMat
    );
    dynamicMesh.userData.dynamic = true;
    dynamicMesh.position.set(4, 0, 0);

    const dynamicGroup = new THREE.Group();
    dynamicGroup.userData.dynamic = true;
    const childMesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), dynamicMat);
    childMesh.position.set(0, 2, 0);
    dynamicGroup.add(childMesh);

    root.add(staticMesh, dynamicMesh, dynamicGroup);

    const stats = mergeStaticGroup(root);

    expect(stats.originalMeshes).toBe(1);
    expect(stats.mergedMeshes).toBe(1);

    const meshes = meshesIn(root);
    expect(meshes).toHaveLength(3);
    expect(meshes).not.toContain(staticMesh);
    expect(meshes).toContain(dynamicMesh);
    expect(meshes).toContain(childMesh);
    expect(dynamicMesh.parent).toBe(root);
    expect(dynamicGroup.parent).toBe(root);
    expect(childMesh.parent).toBe(dynamicGroup);
    expect(dynamicMesh.position.x).toBe(4);
  });

  it("reports accurate before/after counts across materials and dynamic nodes", () => {
    const root = new THREE.Group();
    const matA = new THREE.MeshStandardMaterial();
    const matB = new THREE.MeshStandardMaterial();
    const ink = new THREE.LineBasicMaterial();

    root.add(
      new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), matA),
      new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), matA),
      new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), matB)
    );
    root.add(
      new THREE.LineSegments(
        new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(),
          new THREE.Vector3(1, 0, 0),
        ]),
        ink
      ),
      new THREE.LineSegments(
        new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(),
          new THREE.Vector3(0, 1, 0),
        ]),
        ink
      )
    );

    const dynamic = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), matA);
    dynamic.userData.dynamic = true;
    root.add(dynamic);

    const stats = mergeStaticGroup(root);

    expect(stats).toEqual({
      originalMeshes: 3,
      mergedMeshes: 2,
      originalLines: 2,
      mergedLines: 1,
    });
    expect(meshesIn(root)).toHaveLength(3);
    expect(linesIn(root)).toHaveLength(1);
  });

  it("splits mixed castShadow batches so non-casters stay out of the shadow pass", () => {
    const root = new THREE.Group();
    const material = new THREE.MeshStandardMaterial({ color: 0xffffff });
    const caster = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material);
    caster.castShadow = true;
    caster.receiveShadow = true;
    const nonCaster = new THREE.Mesh(new THREE.BoxGeometry(2, 1, 1), material);
    nonCaster.castShadow = false;
    nonCaster.receiveShadow = true;
    nonCaster.position.set(3, 0, 0);
    root.add(caster, nonCaster);

    const casterVertices = nonIndexedVertexCount(caster.geometry);
    const nonCasterVertices = nonIndexedVertexCount(nonCaster.geometry);
    const stats = mergeStaticGroup(root, { respectMeshShadowFlags: true });

    expect(stats.originalMeshes).toBe(2);
    expect(stats.mergedMeshes).toBe(2);
    const meshes = meshesIn(root);
    expect(meshes).toHaveLength(2);
    const casting = meshes.find((mesh) => mesh.castShadow);
    const nonCasting = meshes.find((mesh) => !mesh.castShadow);
    expect(casting?.receiveShadow).toBe(true);
    expect(nonCasting?.receiveShadow).toBe(true);
    expect(positionCount(casting!.geometry)).toBe(casterVertices);
    expect(positionCount(nonCasting!.geometry)).toBe(nonCasterVertices);
  });

  it("splits mixed receiveShadow batches only when flags differ", () => {
    const root = new THREE.Group();
    const material = new THREE.MeshStandardMaterial({ color: 0xffffff });
    const receiverA = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material);
    receiverA.castShadow = true;
    receiverA.receiveShadow = true;
    const receiverB = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material);
    receiverB.castShadow = true;
    receiverB.receiveShadow = true;
    receiverB.position.set(2, 0, 0);
    const noReceive = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material);
    noReceive.castShadow = true;
    noReceive.receiveShadow = false;
    noReceive.position.set(4, 0, 0);
    root.add(receiverA, receiverB, noReceive);

    const homogeneous = mergeStaticGroup(root, {
      respectMeshShadowFlags: true,
    });
    expect(homogeneous.mergedMeshes).toBe(2);
    const meshes = meshesIn(root);
    expect(meshes.filter((mesh) => mesh.castShadow)).toHaveLength(2);
    expect(meshes.find((mesh) => mesh.receiveShadow)).toBeDefined();
    expect(meshes.find((mesh) => !mesh.receiveShadow)).toBeDefined();

    // A homogeneous batch stays one draw call per material.
    const homogeneousRoot = new THREE.Group();
    homogeneousRoot.add(
      new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material),
      new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material)
    );
    for (const mesh of meshesIn(homogeneousRoot)) {
      mesh.castShadow = true;
      mesh.receiveShadow = false;
    }
    const homogeneousStats = mergeStaticGroup(homogeneousRoot, {
      respectMeshShadowFlags: true,
    });
    expect(homogeneousStats.mergedMeshes).toBe(1);
    expect(homogeneousRoot.children[0]).toMatchObject({
      castShadow: true,
      receiveShadow: false,
    });
  });

  it("collapses flag splits when the material itself disables shadows", () => {
    const root = new THREE.Group();
    const material = new THREE.MeshStandardMaterial({ color: 0xffffff });
    material.userData["castShadow"] = false;
    material.userData["receiveShadow"] = false;
    const a = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material);
    a.castShadow = true;
    a.receiveShadow = true;
    const b = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material);
    b.castShadow = false;
    b.receiveShadow = false;
    root.add(a, b);

    const stats = mergeStaticGroup(root, { respectMeshShadowFlags: true });
    expect(stats.mergedMeshes).toBe(1);
    const mesh = meshesIn(root)[0]!;
    expect(mesh.castShadow).toBe(false);
    expect(mesh.receiveShadow).toBe(false);
  });
});
