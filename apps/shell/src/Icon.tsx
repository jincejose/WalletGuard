const paths = {
  overview: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  shield: 'M12 3 4 6v6c0 5 8 9 8 9s8-4 8-9V6z M9 12l2 2 4-4',
  ledger:
    'M6 3h12a2 2 0 0 1 2 2v16H6a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3z M6 3v14 M3 17h17 M10 8h6 M10 12h4',
  bell: 'M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9 M10 21h4',
  report: 'M6 3h9l4 4v14H5V3z M14 3v5h5 M9 12h6 M9 16h6',
  arrow: 'M5 12h14 M13 6l6 6-6 6',
  network:
    'M12 3v6 M5 19l4-6 M19 19l-4-6 M9 12a3 3 0 1 0 6 0 3 3 0 0 0-6 0 M10 3a2 2 0 1 0 4 0 2 2 0 0 0-4 0 M2 21a3 3 0 1 0 6 0 3 3 0 0 0-6 0 M16 21a3 3 0 1 0 6 0 3 3 0 0 0-6 0',
  lock: 'M6 10h12v11H6z M8 10V7a4 4 0 0 1 8 0v3 M12 14v3',
  assistant:
    'm12 3 1.6 5.4L19 10l-5.4 1.6L12 17l-1.6-5.4L5 10l5.4-1.6L12 3z M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8L19 15z M5 16l.7 1.8L7.5 18.5l-1.8.7L5 21l-.7-1.8-1.8-.7 1.8-.7L5 16z',
};

export default function Icon({
  name,
  className = '',
}: {
  name: keyof typeof paths;
  className?: string;
}) {
  return (
    <svg
      className={`ui-icon ${className}`}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={paths[name]} />
    </svg>
  );
}
