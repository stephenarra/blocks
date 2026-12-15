import * as T from "three";
import type { CritterGeometryKit } from "./types";

export interface CritterBatchHandle {
  wash: number;
  ink: number;
  shadow: number;
  visible: boolean;
  removed: boolean;
}

const MAX_CRITTER_INSTANCES = 1024;

function sameAttributes(a: T.BufferGeometry, b: T.BufferGeometry): boolean {
  const namesA = Object.keys(a.attributes).sort();
  const namesB = Object.keys(b.attributes).sort();
  if (namesA.length !== namesB.length) return false;
  for (let i = 0; i < namesA.length; i++) {
    const name = namesA[i]!;
    if (name !== namesB[i]) return false;
    const attrA = a.getAttribute(name);
    const attrB = b.getAttribute(name);
    if (
      attrA.itemSize !== attrB.itemSize ||
      attrA.normalized !== attrB.normalized ||
      (attrA as T.InterleavedBufferAttribute).isInterleavedBufferAttribute ||
      (attrB as T.InterleavedBufferAttribute).isInterleavedBufferAttribute
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Packs every procedural critter body part into three BatchedMeshes (wash,
 * sepia ink hull and contact shadow) while the lightweight rig pivots keep
 * animating in the scene graph. On browsers with WEBGL_multi_draw all
 * critters render in a handful of draw calls; without it Three.js falls back
 * to one draw per active part, matching the old per-mesh count.
 */
export class CritterBatch {
  readonly group = new T.Group();
  readonly wash: T.BatchedMesh;
  readonly ink: T.BatchedMesh;
  readonly shadow: T.BatchedMesh;
  private readonly washGeometryIds = new Map<T.BufferGeometry, number>();
  private readonly inkGeometryIds = new Map<T.BufferGeometry, number>();
  private readonly shadowGeometryId: number;
  private layoutGeometry: T.BufferGeometry | null = null;
  private disposed = false;
  private releaseTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    kit: CritterGeometryKit,
    material: T.Material,
    inkMaterial: T.Material
  ) {
    const unique = new Set<T.BufferGeometry>();
    for (const variants of Object.values(kit.species)) {
      for (const parts of variants) {
        for (const geometry of Object.values(parts)) {
          if (geometry) unique.add(geometry);
        }
      }
    }
    for (const geometry of Object.values(kit.props)) unique.add(geometry);

    let totalVertices = 0;
    for (const geometry of unique) {
      totalVertices += geometry.getAttribute("position").count;
    }
    // Keep a small reserve so minor kit additions never overflow the batch.
    totalVertices += 1024;

    this.wash = new T.BatchedMesh(
      MAX_CRITTER_INSTANCES,
      totalVertices,
      totalVertices * 2,
      material
    );
    this.ink = new T.BatchedMesh(
      MAX_CRITTER_INSTANCES,
      totalVertices,
      totalVertices * 2,
      inkMaterial
    );
    const shadowPositions = kit.shadowGeo.getAttribute("position").count;
    const shadowIndices = kit.shadowGeo.index?.count ?? shadowPositions;
    this.shadow = new T.BatchedMesh(
      MAX_CRITTER_INSTANCES,
      shadowPositions,
      shadowIndices,
      kit.shadowMat
    );
    this.shadowGeometryId = this.shadow.addGeometry(kit.shadowGeo);

    for (const mesh of [this.wash, this.ink, this.shadow]) {
      mesh.frustumCulled = false;
      mesh.perObjectFrustumCulled = false;
      mesh.sortObjects = false;
      mesh.raycast = () => null;
    }
    this.wash.castShadow = true;
    this.wash.receiveShadow = true;
    this.ink.castShadow = false;
    this.ink.receiveShadow = false;
    this.shadow.castShadow = false;
    this.shadow.receiveShadow = false;
    this.wash.name = "critter-batch-wash";
    this.ink.name = "critter-batch-ink";
    this.shadow.name = "critter-batch-shadow";
    this.group.name = "village-critters-batched";
    this.group.add(this.wash, this.ink, this.shadow);
  }

  /** Cancel a pending Strict-Mode cleanup when the effect re-attaches. */
  retain(): void {
    if (this.releaseTimer !== null) {
      clearTimeout(this.releaseTimer);
      this.releaseTimer = null;
    }
  }

  /**
   * Schedule disposal so React Strict Mode's mount -> cleanup -> mount cycle
   * can reclaim the same batch via retain(). A real unmount still frees the
   * BatchedMesh buffers and internal textures.
   */
  release(): void {
    if (this.disposed || this.releaseTimer !== null) return;
    this.releaseTimer = setTimeout(() => {
      this.releaseTimer = null;
      this.dispose();
    }, 250);
  }

  private geometryId(
    mesh: T.BatchedMesh,
    cache: Map<T.BufferGeometry, number>,
    geometry: T.BufferGeometry
  ): number {
    const existing = cache.get(geometry);
    if (existing !== undefined) return existing;
    if (this.disposed) return -1;
    const id = mesh.addGeometry(geometry);
    cache.set(geometry, id);
    return id;
  }

  addBody(geometry: T.BufferGeometry, withInk: boolean): CritterBatchHandle {
    const handle: CritterBatchHandle = {
      wash: -1,
      ink: -1,
      shadow: -1,
      visible: false,
      removed: false,
    };
    if (this.disposed) return handle;
    // All body/prop geometries come from Paint and share position/normal/color.
    if (!this.layoutGeometry) this.layoutGeometry = geometry;
    if (!sameAttributes(geometry, this.layoutGeometry)) {
      // Paint contracts guarantee a shared attribute layout; surface any
      // incompatible geometry early in development.
      console.warn("CritterBatch: geometry attributes do not match Paint layout");
      return handle;
    }
    const washGeometry = this.geometryId(this.wash, this.washGeometryIds, geometry);
    if (washGeometry < 0) return handle;
    handle.wash = this.wash.addInstance(washGeometry);
    this.wash.setVisibleAt(handle.wash, false);
    if (withInk) {
      const inkGeometry = this.geometryId(this.ink, this.inkGeometryIds, geometry);
      if (inkGeometry >= 0) {
        handle.ink = this.ink.addInstance(inkGeometry);
        this.ink.setVisibleAt(handle.ink, false);
      }
    }
    return handle;
  }

  addShadow(): CritterBatchHandle {
    const handle: CritterBatchHandle = {
      wash: -1,
      ink: -1,
      shadow: -1,
      visible: false,
      removed: false,
    };
    if (this.disposed) return handle;
    handle.shadow = this.shadow.addInstance(this.shadowGeometryId);
    this.shadow.setVisibleAt(handle.shadow, false);
    return handle;
  }

  setTransform(handle: CritterBatchHandle, matrix: T.Matrix4): void {
    if (handle.removed) return;
    if (handle.wash >= 0) this.wash.setMatrixAt(handle.wash, matrix);
    if (handle.ink >= 0) this.ink.setMatrixAt(handle.ink, matrix);
    if (handle.shadow >= 0) this.shadow.setMatrixAt(handle.shadow, matrix);
  }

  setVisible(handle: CritterBatchHandle, visible: boolean): void {
    if (handle.removed || handle.visible === visible) return;
    handle.visible = visible;
    if (handle.wash >= 0) this.wash.setVisibleAt(handle.wash, visible);
    if (handle.ink >= 0) this.ink.setVisibleAt(handle.ink, visible);
    if (handle.shadow >= 0) this.shadow.setVisibleAt(handle.shadow, visible);
  }

  remove(handle: CritterBatchHandle): void {
    if (handle.removed) return;
    handle.removed = true;
    handle.visible = false;
    if (this.disposed) return;
    if (handle.wash >= 0) this.wash.deleteInstance(handle.wash);
    if (handle.ink >= 0) this.ink.deleteInstance(handle.ink);
    if (handle.shadow >= 0) this.shadow.deleteInstance(handle.shadow);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    // Only the batched scratch buffers are owned here; source geometries
    // belong to the shared critter kit and are disposed by its owner.
    this.wash.dispose();
    this.ink.dispose();
    this.shadow.dispose();
  }
}
