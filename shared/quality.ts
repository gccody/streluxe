// Scope films often omit the black bars, e.g. 3840×1600 instead of 3840×2160.
export function qualityHeight(width: number, height: number): number {
  return width >= 3840 && height >= 1440 ? Math.max(2160, height) : height;
}
