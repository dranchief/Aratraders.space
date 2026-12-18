import { useState } from 'react';

export function MiniSparkline({
  data,
  positive,
  width = 64,
  height = 24,
}: {
  data: number[];
  positive: boolean;
  width?: number;
  height?: number;
}) {
  if (data.length < 2) return null;
  const min = Math.min(...data);
  const max = Math.max(...data);
  const range = max - min || 1;
  const points = data
    .map((v, i) => {
      const x = (i / (data.length - 1)) * width;
      const y = height - ((v - min) / range) * (height - 4) - 2;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="overflow-visible shrink-0">
      <polyline
        fill="none"
        stroke={positive ? '#05B169' : '#EF4444'}
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={points}
      />
    </svg>
  );
}

export function InteractivePriceChart({
  points,
  positive,
  onHoverPrice,
}: {
  points: { label: string; price: number }[];
  positive: boolean;
  onHoverPrice?: (price: number | null) => void;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  if (points.length < 2) return null;

  const width = 520;
  const height = 180;
  const prices = points.map((p) => p.price);
  const min = Math.min(...prices);
  const max = Math.max(...prices);
  const range = max - min || 1;

  const coords = points.map((p, i) => ({
    x: (i / (points.length - 1)) * width,
    y: height - 16 - ((p.price - min) / range) * (height - 32),
    price: p.price,
  }));

  const linePath = coords.map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(' ');
  const areaPath = `${linePath} L ${width} ${height} L 0 ${height} Z`;
  const strokeColor = positive ? '#05B169' : '#EF4444';

  const handleMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const idx = Math.round(relX * (coords.length - 1));
    setHoverIdx(idx);
    onHoverPrice?.(coords[idx]?.price ?? null);
  };

  const handleLeave = () => {
    setHoverIdx(null);
    onHoverPrice?.(null);
  };

  const activePoint = hoverIdx !== null ? coords[hoverIdx] : null;

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="w-full h-44 cursor-crosshair select-none touch-none"
      onMouseMove={handleMove}
      onMouseLeave={handleLeave}
    >
      <defs>
        <linearGradient id={`chartGrad-${positive ? 'up' : 'down'}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={strokeColor} stopOpacity="0.22" />
          <stop offset="100%" stopColor={strokeColor} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={areaPath} fill={`url(#chartGrad-${positive ? 'up' : 'down'})`} />
      <path d={linePath} fill="none" stroke={strokeColor} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      {activePoint && (
        <>
          <line
            x1={activePoint.x}
            y1={0}
            x2={activePoint.x}
            y2={height}
            stroke="currentColor"
            strokeOpacity="0.2"
            strokeDasharray="3 3"
          />
          <circle cx={activePoint.x} cy={activePoint.y} r="5" fill={strokeColor} stroke="white" strokeWidth="2" />
        </>
      )}
    </svg>
  );
}
