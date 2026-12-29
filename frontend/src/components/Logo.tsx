import { Link } from "react-router-dom";

export function Logo() {
  return (
    <Link to="/" className="sv-logo" aria-label="SeatVerse 3D home">
      <svg
        width="26"
        height="26"
        viewBox="0 0 32 32"
        fill="none"
        aria-hidden="true"
        focusable="false"
      >
        <circle cx="16" cy="7.5" r="2.6" fill="#3B82F6" />
        <path
          d="M7.5 14.2a9.8 9.8 0 0 0 17 0"
          stroke="#FAFAFA"
          strokeWidth="1.9"
          strokeLinecap="round"
        />
        <path
          d="M4.2 18a14.4 14.4 0 0 0 23.6 0"
          stroke="#D4D4D8"
          strokeOpacity="0.68"
          strokeWidth="1.9"
          strokeLinecap="round"
        />
        <path
          d="M1.8 22.4a19 19 0 0 0 28.4 0"
          stroke="#71717A"
          strokeOpacity="0.55"
          strokeWidth="1.9"
          strokeLinecap="round"
        />
      </svg>
      <span className="sv-logo-word">
        SeatVerse <em>3D</em>
      </span>
    </Link>
  );
}
