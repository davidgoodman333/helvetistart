// The skiing animation shown over the route while a profile update rebuilds the plan.

import { useEffect, useMemo, useState } from "react";

const SKI_LINES = [
  "Waxing the skis with your new answers",
  "Carving a fresh route through the rules",
  "Checking the official piste map",
  "Dodging the paperwork moguls",
  "Almost down at the valley station",
];

// The mountain from the start page (MatterhornOutline), and the skier's line
// down its right flank, from the summit.
const SKI_RIDGE =
  "M28 570L116 526L174 470L232 436L276 364L320 324L350 252L374 218L396 128L423 57L450 166L476 228L503 260L530 336L574 388L608 462L656 503L733 552";
const SKI_SLOPE = "M423 57L450 166L476 228L503 260L530 336L574 388L608 462L656 503L733 552";

/**
 * Shown over the route while a profile update rebuilds the plan: the start
 * page's mountain, and a skier coming down from its summit, leaving a trail.
 */
export default function SkiUpdate() {
  const [line, setLine] = useState(0);
  const still = useMemo(() => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false, []);
  useEffect(() => {
    const timer = window.setInterval(() => setLine((current) => (current + 1) % SKI_LINES.length), 1600);
    return () => window.clearInterval(timer);
  }, []);
  // The skis turn with each part of the slope; the body stays upright.
  const motion = (turn: boolean) =>
    still ? (
      <animateMotion
        path={SKI_SLOPE}
        keyPoints="0.55;0.55"
        keyTimes="0;1"
        dur="1s"
        fill="freeze"
        rotate={turn ? "auto" : "0"}
      />
    ) : (
      <animateMotion
        path={SKI_SLOPE}
        dur="2.8s"
        repeatCount="indefinite"
        rotate={turn ? "auto" : "0"}
        keyPoints="0;1;1"
        keyTimes="0;0.82;1"
        calcMode="spline"
        keySplines="0.4 0 0.8 1;0 0 1 1"
      />
    );
  return (
    <div className="ski-update" role="status" aria-live="polite">
      <svg className="ski-scene" viewBox="0 30 760 560" aria-hidden="true">
        <path className="ski-mountain" d={SKI_RIDGE} vectorEffect="non-scaling-stroke" />
        <path className="ski-ridge" d="M320 412L372 390L407 332L456 326" vectorEffect="non-scaling-stroke" />
        <path className="ski-snowline" d="M350 252L388 308L407 272L428 246L450 166" vectorEffect="non-scaling-stroke" />
        <path className="ski-trail" d={SKI_SLOPE} pathLength={1} vectorEffect="non-scaling-stroke">
          {!still && (
            <animate
              attributeName="stroke-dashoffset"
              values="1;0;0"
              keyTimes="0;0.82;1"
              dur="2.8s"
              repeatCount="indefinite"
            />
          )}
        </path>
        <g>
          <path className="ski-skis" d="M-36 -8H32Q40 -8 42 -16" vectorEffect="non-scaling-stroke" />
          {motion(true)}
        </g>
        <g>
          {/* A skier pictogram in lines: slightly crouched, facing downhill. */}
          <g transform="translate(0 -10) scale(4)">
            <path
              className="ski-figure"
              d="M0 -0.5L2.6 -4.6L-0.4 -8.2L1.6 -12.6M1.3 -11.6L5.4 -8.6"
              vectorEffect="non-scaling-stroke"
            />
            <circle className="ski-head" cx="2.9" cy="-15.4" r="2" />
          </g>
          {motion(false)}
        </g>
      </svg>
      <div className="ski-copy">
        <p className="eyebrow">Updating your path</p>
        <h3>Skiing down your new details…</h3>
        <p className="ski-line" key={line}>
          {SKI_LINES[line]}
        </p>
      </div>
    </div>
  );
}
