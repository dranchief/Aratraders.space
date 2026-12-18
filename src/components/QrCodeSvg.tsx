import { useMemo } from 'react';
import { TrustShieldLogo } from './TokenLogo';

export function QrCodeSvg({ value, size = 200 }: { value: string; size?: number }) {
  const grid = useMemo(() => {
    const dim = 25;
    const matrix: boolean[][] = Array.from({ length: dim }, () => Array(dim).fill(false));

    const drawFinder = (r0: number, c0: number) => {
      for (let r = 0; r < 7; r++) {
        for (let c = 0; c < 7; c++) {
          const isBorder = r === 0 || r === 6 || c === 0 || c === 6;
          const isInner = r >= 2 && r <= 4 && c >= 2 && c <= 4;
          matrix[r0 + r][c0 + c] = isBorder || isInner;
        }
      }
    };

    drawFinder(0, 0);
    drawFinder(0, dim - 7);
    drawFinder(dim - 7, 0);

    let seed = 2166136261;
    for (let i = 0; i < value.length; i++) {
      seed ^= value.charCodeAt(i);
      seed = Math.imul(seed, 16777619);
    }

    for (let r = 0; r < dim; r++) {
      for (let c = 0; c < dim; c++) {
        const inTopLeft = r < 8 && c < 8;
        const inTopRight = r < 8 && c >= dim - 8;
        const inBottomLeft = r >= dim - 8 && c < 8;
        const inCenterLogo = r >= 9 && r <= 15 && c >= 9 && c <= 15;
        if (inTopLeft || inTopRight || inBottomLeft || inCenterLogo) continue;

        if (r === 6 || c === 6) {
          matrix[r][c] = (r + c) % 2 === 0;
          continue;
        }

        seed = Math.imul(seed ^ (r * 31 + c), 1664525) + 1013904223;
        matrix[r][c] = ((seed >>> 16) & 1) === 1;
      }
    }
    return matrix;
  }, [value]);

  const dim = grid.length;
  return (
    <div
      className="relative inline-flex items-center justify-center bg-white p-4 rounded-2xl border border-slate-200"
      style={{ width: size, height: size }}
    >
      <svg viewBox={`0 0 ${dim} ${dim}`} className="w-full h-full" shapeRendering="crispEdges">
        {grid.map((row, r) =>
          row.map((on, c) =>
            on ? <rect key={`${r}-${c}`} x={c} y={r} width={1} height={1} fill="#111827" /> : null
          )
        )}
      </svg>
      <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
        <div className="w-10 h-10 rounded-xl bg-white shadow-sm flex items-center justify-center border border-slate-100">
          <TrustShieldLogo className="w-6 h-6" />
        </div>
      </div>
    </div>
  );
}
