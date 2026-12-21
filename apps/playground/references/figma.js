// Run in the Plugin API sandbox of an empty Figma Design draft only.
// One second, 320 x 192, no fonts, external assets or existing nodes.
function makePresetBoard() {
  const page = figma.currentPage;
  if (page.children.length || figma.root.children.length !== 1)
    throw Error("Use a fresh empty Design file");
  /** @type {[string, Record<string,string | number>][]} */
  const specs = [
    ["Position", { type: "slide_in", direction: "left", distance: 32 }],
    ["Scale", { type: "scaleIn", amount: 40 }],
    ["Rotation", { type: "rotateIn", direction: "clockwise", amount: 90 }],
    ["Opacity", { type: "fadeIn", amount: 0 }],
  ];
  const available = figma.motion.figmaAnimationStyles();
  for (const [style] of specs)
    if (!available.some((s) => s.styleId === style))
      throw Error("Missing preset " + style);
  const root = figma.createFrame();
  try {
    root.name = "motionc · Presets";
    root.resize(320, 192);
    root.fills = [figma.util.solidPaint("#14213D")];
    for (let row = 0; row < 3; row++) {
      for (let col = 0; col < 4; col++) {
        const [style, props] = specs[col];
        const tile = figma.createFrame();
        root.appendChild(tile);
        tile.name = style + "-" + row;
        tile.resize(36, 36);
        tile.x = 48 + 66 * col;
        tile.y = 26 + 52 * row;
        tile.cornerRadius = 10;
        tile.fills = [
          figma.util.solidPaint(
            ["#67E8C9", "#9CB4FF", "#FFBC74", "#FE91BC"][col],
          ),
        ];
        const mark = figma.createEllipse();
        tile.appendChild(mark);
        mark.resize(10, 10);
        mark.x = 19;
        mark.y = 7;
        mark.fills = root.fills;
        const id = tile.applyAnimationStyle(style, {
          duration: 0.5,
          timelineOffset: row * 0.25,
          props: {
            ...props,
            delay: 0,
            duration: 0.5,
            easing: { type: "LINEAR" },
          },
        });
        if (
          !tile.animationStyles.some((s) => s.id === id && s.styleId === style)
        )
          throw Error("Preset readback failed: " + style);
      }
    }
    const [timeline] = root.timelines;
    if (!timeline) throw Error("No root timeline");
    root.setTimelineDuration(timeline.id, 1);
    page.selection = [root];
    figma.viewport.scrollAndZoomIntoView([root]);
    return root.id;
  } catch (error) {
    root.remove();
    throw error;
  }
}
makePresetBoard();
