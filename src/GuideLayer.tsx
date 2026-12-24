import { memo } from 'react';
import { isTenMark } from './chartGuides';

type Props = {
  colNumbers: number[]; rowNumbers: number[]; unit: number; rowHeight?: number;
  left: number; top: number; fontSize: number; lanes: number; grid: boolean;
  shownRows?: Set<number>; shownCols?: Set<number>; alternateRows?: boolean; mirrored?:boolean;
};

export const ChartGuides = memo(function ChartGuides({
  colNumbers, rowNumbers, unit, rowHeight = unit, left, top, fontSize, lanes, grid, shownRows, shownCols, alternateRows, mirrored,
}: Props) {
  const right = left + unit * colNumbers.length;
  const bottom = top + rowHeight * rowNumbers.length;
  const laneHeight = fontSize * 1.35;
  return <g className="chart-guides" fontSize={fontSize} dominantBaseline="central" pointerEvents="none">
    {colNumbers.map((number, c) => {
      const x = left + c * unit;
      const edge=mirrored?x+unit:x;
      const offset = 8 + fontSize / 2 + ((colNumbers.length - 1 - c) % lanes) * laneHeight;
      return <g key={c} className={isTenMark(number) ? 'ten-mark' : undefined} textAnchor="middle">
        {grid && <line x1={edge} x2={edge} y1={top} y2={bottom} />}
        {(!shownCols || shownCols.has(c)) && <text x={x + unit / 2} y={top - offset}>{number}</text>}
        {(!shownCols || shownCols.has(c)) && <text x={x + unit / 2} y={bottom + offset}>{number}</text>}
      </g>;
    })}
    {rowNumbers.map((number, r) => {
      const y = top + r * rowHeight;
      const visible = !shownRows || shownRows.has(r);
      return <g key={r} className={isTenMark(number) ? 'ten-mark' : undefined}>
        {grid && <line x1={left} x2={right} y1={y} y2={y} />}
        {visible && (!alternateRows || number % 2 === 0) && <text x={left - 9} y={y + rowHeight / 2} textAnchor="end">{number}</text>}
        {visible && (!alternateRows || number % 2 === 1) && <text x={right + 9} y={y + rowHeight / 2}>{number}</text>}
      </g>;
    })}
    {grid && <path d={`M${mirrored?left:right} ${top} V${bottom} H${mirrored?right:left}`} fill="none" />}
  </g>;
});
