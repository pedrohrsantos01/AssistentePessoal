/** Q118. The threshold is cumulative and rounded to the nearest ten. */
export function xpForLevel(level: number): number {
  return level <= 1 ? 0 : Math.round(10 * level ** 1.5) * 10;
}

export function levelProgress(totalXp: number) {
  const xp = Math.max(0, totalXp);
  let level = Math.max(1, Math.floor((xp / 100) ** (2 / 3)));

  // The inverse uses the raw curve. Adjust at boundaries shifted by rounding.
  if (xp < xpForLevel(level)) level--;
  if (xp >= xpForLevel(level + 1)) level++;

  const base = xpForLevel(level);
  return {level, earned: xp - base, target: xpForLevel(level + 1) - base};
}
