/**
 * Index of the card to focus for J/K navigation.
 *
 * Pure so the clamping rules are unit-tested: no card focused starts at the
 * first (J) or last (K) card, and the ends clamp instead of wrapping, which
 * would silently jump across the whole board.
 */
export function nextCardIndex(
  currentIndex: number,
  count: number,
  direction: 1 | -1,
): number {
  if (count <= 0) return -1;
  if (currentIndex < 0) return direction === 1 ? 0 : count - 1;
  return Math.min(count - 1, Math.max(0, currentIndex + direction));
}
