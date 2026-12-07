// The size of the workspace: the 0..width and 0..height area that frames, texts and arrows live in,
// and that the camera may pan over. It is a bound for coordinates, not an element that is drawn.
// Saved layouts keep their positions when it grows, because everything is measured from the top left.
export const extent = Object.freeze({ width: 80000, height: 45000 });
