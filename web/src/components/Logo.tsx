import { useId } from 'react';

export function LogoMark({ size = 38 }: { size?: number }) {
  const gradientId = useId();
  return (
    <svg
      className="logo-mark"
      width={size}
      height={size}
      viewBox="0 0 512 512"
      role="img"
      aria-label="Ремонтик"
    >
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#FBE1E8" />
          <stop offset="1" stopColor="#E4D6F4" />
        </linearGradient>
      </defs>
      <rect width="512" height="512" rx="112" fill={`url(#${gradientId})`} />
      <circle cx="256" cy="262" r="178" fill="#FFFFFF" opacity="0.36" />
      <rect x="310" y="164" width="34" height="86" rx="12" fill="#C8B4E6" />
      <rect x="168" y="234" width="176" height="146" rx="28" fill="#FFFDFB" />
      <path
        d="M128 256 256 150l128 106"
        fill="none"
        stroke="#E797AC"
        strokeWidth="42"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M256 342C214 313 196 288 196 266C196 245 212 232 231 232C243 232 252 238 256 249C260 238 269 232 281 232C300 232 316 245 316 266C316 288 298 313 256 342Z"
        fill="#D96F8D"
      />
      <circle cx="234" cy="258" r="9" fill="#FFFFFF" opacity="0.5" />
      <path d="M112 142l6 18 18 6-18 6-6 18-6-18-18-6 18-6z" fill="#FFFFFF" opacity="0.95" />
      <path d="M405 330l5 12 12 5-12 5-5 12-5-12-12-5 12-5z" fill="#FFFFFF" opacity="0.9" />
    </svg>
  );
}

export function Brand() {
  return (
    <div className="brand">
      <LogoMark size={40} />
      <div className="brand__text">
        <span className="brand__name">Ремонтик</span>
        <span className="brand__tagline">уютный план ремонта</span>
      </div>
    </div>
  );
}
