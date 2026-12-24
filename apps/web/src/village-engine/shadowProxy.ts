/**
 * Dedicated low-detail shadow proxy layer.
 *
 * Three.js renders real directional shadows with the same geometry the main
 * camera draws. For hand-drawn sketch meshes that is wasteful: a wobbled box
 * can spend 192 triangles on a silhouette whose shadow is indistinguishable
 * from a coarse 12-triangle proxy at the shadow map's texel size.
 *
 * Shadow proxy meshes live on this non-default layer. The main camera renders
 * only layer 0, while the sun shadow camera is enabled for both layer 0 and
 * this layer, so proxies appear only in the shadow pass. This preserves the
 * visible watercolor geometry while keeping peak shadow-refresh frames cheap.
 */
export const VILLAGE_SHADOW_PROXY_LAYER = 1;

/** Enable the proxy layer on a directional light's shadow camera. */
export function enableVillageShadowProxyLayer(light: {
  shadow: { camera: { layers: { enable(layer: number): unknown } } };
}): void {
  light.shadow.camera.layers.enable(VILLAGE_SHADOW_PROXY_LAYER);
}

/** Put an object subtree exclusively on the shadow proxy layer. */
export function markVillageShadowProxy(root: { traverse(callback: (object: { layers: { set(layer: number): unknown } }) => void): void }): void {
  root.traverse((object) => {
    object.layers.set(VILLAGE_SHADOW_PROXY_LAYER);
  });
}
