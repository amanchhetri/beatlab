/* Solid, square-cut icons drawn on a 16px grid to match the sleeve lettering. */

type IconProps = { size?: number };

function Svg({ size = 16, children }: IconProps & { children: React.ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

export function PlayIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M3 1.5v13l11-6.5z" />
    </Svg>
  );
}

export function StopIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M2.5 2.5h11v11h-11z" />
    </Svg>
  );
}

export function CloseIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M3.4 2 8 6.6 12.6 2 14 3.4 9.4 8l4.6 4.6-1.4 1.4L8 9.4 3.4 14 2 12.6 6.6 8 2 3.4z" />
    </Svg>
  );
}

export function ArrowIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M9 2.2 14.8 8 9 13.8l-1.4-1.4L11 9H1.5V7H11L7.6 3.6z" />
    </Svg>
  );
}

export function ArrowOutIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M5 2.5h8.5V11h-2V5.9l-7.3 7.3-1.4-1.4 7.3-7.3H5z" />
    </Svg>
  );
}

/** Theme switch: a sheet, half paper and half ink. */
export function ThemeIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M1.5 1.5h13v13h-13zM3.5 3.5v9H8v-9z" fillRule="evenodd" />
    </Svg>
  );
}
