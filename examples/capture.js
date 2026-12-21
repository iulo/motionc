// Run inside Figma with an animation root. Use one static tree for all pages.
/** @param {FrameNode} root */
function capture(root, start = 0, limit = Infinity) {
  /** @param {SceneNode} node */
  const animated = (node) =>
    "animations" in node &&
    !!node.animations &&
    Object.keys(node.animations).length > 0;
  const nodes = [root, ...root.findAll(animated)].filter(animated);
  const ids = new Set(nodes.map((n) => n.id));
  return {
    total: nodes.length,
    nodes: nodes.slice(start, start + limit).map((n) => {
      let parent = n === root ? null : n.parent;
      while (parent && !ids.has(parent.id)) {
        parent = parent === root ? null : parent.parent;
      }
      return {
        id: n.id,
        name: n.name,
        parentId: parent ? parent.id : null,
        animations: "animations" in n ? n.animations : undefined,
      };
    }),
  };
}

// For small selections. Large selections can assemble the same envelope
// outside Figma from consecutive capture(root, start, limit) batches.
/**
 * @param {FrameNode} root
 * @param {{duration:number,loop:boolean,rotation:string,easingAt:string,beforeFirst:string}} options
 */
function captureSnapshot(
  root,
  { duration, loop, rotation, easingAt, beforeFirst },
) {
  return {
    snapshot: 2,
    duration,
    loop,
    rotation,
    easingAt,
    beforeFirst,
    nodes: capture(root).nodes,
  };
}
