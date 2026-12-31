/**
 * What the switch shows: a small sky, and in it the knob that is the sun by day
 * and the moon by night. dayNightSwitch.css draws every part from one number.
 */
export function SkyPicture() {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 69 36"
      className="dn-picture"
    >
      <g className="dn-stars">
        <circle cx="40" cy="12" r="1.1" />
        <circle cx="51" cy="22" r="1.4" />
        <circle cx="58" cy="11.5" r="0.9" />
      </g>
      <path
        className="dn-cloud"
        d="M12.5 24.5h13a3.6 3.6 0 0 0 .3-7.2 5.4 5.4 0 0 0-10.1-1.2 4.3 4.3 0 0 0-3.2 8.4Z"
      />
      <g className="dn-knob">
        <g className="dn-face">
          <circle className="dn-plate" r="13.5" />
          <path
            className="dn-rays"
            d="M0-8.6V-10.8M0 8.6V10.8M-8.6 0H-10.8M8.6 0H10.8M-6.1-6.1-7.6-7.6M6.1 6.1 7.6 7.6M-6.1 6.1-7.6 7.6M6.1-6.1 7.6-7.6"
          />
          <circle className="dn-body" r="8" />
          <circle className="dn-shade" r="7" />
        </g>
      </g>
    </svg>
  );
}
