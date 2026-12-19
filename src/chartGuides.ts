// Axes run from high to low. The boundary after counting a stitch/row
// from the bottom right is the left/top edge of that cell.
export function isTenMark(number: number) {
  return number !== 0 && number % 10 === 0;
}

// When a printed axis is crowded, reserve the reading start and the
// highlighted labels first, then fill the remaining space without overlap.
export function labelIndices(numbers: number[], minSpacing: number, interval = 10) {
  const indices = new Set<number>();
  const blocked = new Array<boolean>(numbers.length).fill(false);
  function add(index: number) {
    if (blocked[index]) return;
    indices.add(index);
    blocked.fill(true, Math.max(0, index - minSpacing + 1), index + minSpacing);
  }
  if (numbers.length) add(numbers.length - 1);
  for (let i = numbers.length - 1; i >= 0; i--) if (interval && numbers[i] % interval === 0) add(i);
  // Keep a regular rhythm between tens even on a densely printed chart.
  if (minSpacing > 1) {
    const interval = minSpacing === 2 ? 2 : 5;
    for (let i = numbers.length - 1; i >= 0; i--) if (numbers[i] % interval === 0) add(i);
  }
  for (let i = numbers.length - 1; i >= 0; i--) add(i);
  return indices;
}
