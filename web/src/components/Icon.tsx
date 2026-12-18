const PATHS = {
  shield:
    'M12 3l8 3v6c0 5-3.5 8-8 9-4.500-1-8-4-8-9V6l8-3zM10.500 13.500a2.500 2.500 0 1 1 1.800-4.200 2.500 2.500 0 0 1-1.800 4.200zM12.300 11.700l3.700 3.700m-1.800-1.800l-1.400 1.400',
  play: 'M20 12a8 8 0 1 1-2.500-5.800M20 4v4h-4M10 9l5 3-5 3V9z',
  bank: 'M3 9l9-5 9 5H3zM5 11v7m5-7v7m4-7v7m5-7v7M3 20h18',
  wallet: 'M4 7a2 2 0 0 1 2-2h11v4M4 7v11a1 1 0 0 0 1 1h15V9H6a2 2 0 0 1-2-2zm12 7h.010',
  key: 'M8 19a4 4 0 1 1 0-8 4 4 0 0 1 0 8zm3-7l8-8m-3 3l2.500 2.500M13.500 9.500L16 12',
  restore: 'M4 12a8 8 0 1 0 2.500-5.800M4 4v4h4M12 8v4l3 2',
  inbox: 'M4 13l2-7h12l2 7v5H4v-5zm0 0h5l1 2h4l1-2h5',
  send: 'M21 3L10 14M21 3l-7 18-4-8-8-4 19-6z',
  link: 'M10 14a4 4 0 0 0 5.700 0l3-3a4 4 0 0 0-5.700-5.700l-1 1M14 10a4 4 0 0 0-5.700 0l-3 3A4 4 0 0 0 10 18.700l1-1',
  x: 'M6 6l12 12M18 6L6 18',
  refresh: 'M20 12a8 8 0 1 1-2.300-5.700M20 4v5h-5',
  upload:'M12 16V5m0 0L8 9m4-4l4 4M5 15v4h14v-4',
  check: 'M5 12.500l4.500 4.500L19 7.500',
};

export type IconName = keyof typeof PATHS;

export default function Icon({ name, size = 24 }: { name: IconName; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
