/** An old key hands over to a backup key, which keeps the asset. */
export default function HeroArt() {
  return (
    <svg className="hero-art" viewBox="0 0 440 90" aria-hidden="true">
      <g className="art-net" fill="none">
        <path d="M14 30L60 12L104 52L62 74L14 58L60 12M14 30L62 74M60 12L62 74" />
        <path d="M150 45H190M262 45H318M382 45H430M376 30L404 16H430M376 60L404 74H430" />
      </g>
      <g className="art-dots">
        {[
          [14, 30],
          [60, 12],
          [104, 52],
          [62, 74],
          [14, 58],
          [430, 45],
          [430, 16],
          [430, 74],
        ].map(([x, y]) => (
          <circle key={`${x}-${y}`} cx={x} cy={y} r="2.500" />
        ))}
      </g>
      <g className="art-old" fill="none">
        <circle cx="112" cy="34" r="12" />
        <path d="M121 42L146 62M136 54l-6 7M144 60l-6 7" />
      </g>
      <g className="art-new" fill="none">
        <circle cx="204" cy="45" r="13" />
        <path d="M217 45H258M243 45v11M254 45v9" />
        <circle cx="204" cy="45" r="4" />
      </g>
      <g className="art-coin" fill="none">
        <circle cx="350" cy="45" r="30" />
        <circle cx="350" cy="45" r="23" />
        <path d="M337 45l9 9 17-18" />
      </g>
    </svg>
  );
}
