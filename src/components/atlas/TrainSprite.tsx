import { SPRITE_PALETTE, spriteTint, trainSprite } from "@/content/train-sprite";

/** The tour draws at a larger scale, making the two coupled cars legible. */
function TourCar({ color, front }: { color: string; front: boolean }) {
  const end = front ? 1 : -1;
  return <g transform={`translate(${end * 14.5} 0)`} data-tour-car={front ? "front" : "rear"}>
    <path d="M-10 5h5v2h-5zm15 0h5v2H5z" fill={SPRITE_PALETTE.truck} />
    <path d="M-13-4l3-4h20l3 4v8l-2 2h-22l-2-2z" fill={SPRITE_PALETTE.body} stroke={SPRITE_PALETTE.edge} strokeWidth="1.1" />
    <path d="M-10-7.5h20l2.5 3.8h-25z" fill="#f4f8fa" />
    <path d="M-12.5 3.1h25v1l-1.7 1.4h-21.6l-1.7-1.4z" fill={SPRITE_PALETTE.skirt} />
    <path d="M-11.5-4h23" fill="none" stroke={color} strokeWidth="1.7" />
    <path d="M-8-2v5m2-5v5M6-2v5m2-5v5" fill="none" stroke={SPRITE_PALETTE.seam} strokeWidth=".7" />
    <path d="M-11-2h2v3h-2zm7 0h3v3h-3zm5 0h3v3H1zm8 0h2v3H9z" fill="#304b5e" />
    <path d={`M${end * 12}-2v3`} stroke={SPRITE_PALETTE.edge} strokeLinecap="round" />
    <circle cx={end * 11.5} cy="2.5" r="1.05" fill={front ? SPRITE_PALETTE.lamp : SPRITE_PALETTE.tail} />
  </g>;
}

/** Live markers share the vector map's canvas geometry. The tour uses its own consist. */
export default function TrainSprite({ tint, tour = false }: { tint?: string; tour?: boolean }) {
  if (tour) {
    const color = spriteTint(tint);
    return <g className="rail-train-sprite" aria-hidden="true">
      <ellipse cx="0" cy="6.5" rx="29" ry="2.2" fill={SPRITE_PALETTE.shadow} opacity=".45" />
      <path d="M-3 3h6" fill="none" stroke={SPRITE_PALETTE.truck} strokeWidth="2.5" />
      <TourCar color={color} front={false} />
      <TourCar color={color} front />
    </g>;
  }

  return <g className="rail-train-sprite" aria-hidden="true">
    {trainSprite(tint).map((part, index) => part.shape === "rect"
      ? <rect key={index} x={part.x} y={part.y} width={part.w} height={part.h} rx={part.r} fill={part.fill} opacity={part.opacity} stroke={part.stroke} strokeWidth={part.strokeWidth} />
      : <circle key={index} cx={part.cx} cy={part.cy} r={part.r} fill={part.fill} opacity={part.opacity} />)}
  </g>;
}
