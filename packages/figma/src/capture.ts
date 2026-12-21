// Keep this function self-contained. The CLI emits its compiled body for
// the Figma Plugin API sandbox. The development plugin imports it directly.
export interface MotionNode {
  readonly id: string;
  readonly name: string;
  readonly children?: readonly MotionNode[];
  readonly animations?: object;
  readonly animationStyles?: readonly { name: string; type: string }[];
  readonly timelines?: readonly { id: string; duration: number }[];
}
export function captureMotion(root: MotionNode, loop = false) {
  const nodes: {
    id: string;
    name: string;
    parentId: string | null;
    animations: object;
  }[] = [];
  const styles: { nodeId: string; name: string; type: string }[] = [];
  let timeline: { id: string; duration: number } | undefined;
  let api = false;
  function visit(node: MotionNode, parentId: string | null) {
    const animations = node.animations;
    if (animations) api = true;
    const active = animations && Object.keys(animations).length;
    for (const style of node.animationStyles || []) {
      if (!active) throw Error(node.id + ": style has no readable keyframes");
      styles.push({ nodeId: node.id, name: style.name, type: style.type });
    }
    if (animations && active) {
      const timelines = node.timelines;
      if (!timelines || timelines.length !== 1)
        throw Error(node.id + ": expected one Motion timeline");
      const current = timelines[0];
      if (
        timeline &&
        (current.id !== timeline.id || current.duration !== timeline.duration)
      )
        throw Error(
          node.id + ": multiple timelines, capture one frame at a time",
        );
      timeline = current;
      nodes.push({ id: node.id, name: node.name, parentId, animations });
      parentId = node.id;
    }
    for (const child of node.children || []) visit(child, parentId);
  }
  visit(root, null);
  if (!api) throw Error("Motion API unavailable on this selection");
  if (!timeline) throw Error("No animated layers in this selection");
  return {
    rootId: root.id,
    rootName: root.name,
    timelineId: timeline.id,
    styles,
    source: {
      snapshot: 2,
      duration: timeline.duration,
      loop,
      rotation: "counterclockwise",
      easingAt: "end",
      beforeFirst: "hold",
      nodes,
    },
  };
}
