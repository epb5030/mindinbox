import type { SVGProps } from 'react';

function Icon({ d, ...props }: SVGProps<SVGSVGElement> & { d: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
      <path d={d} />
    </svg>
  );
}

const cls = 'h-4 w-4';
export const PinIcon = () => <Icon className={cls} d="M9 4h6l-1 5 3 3v2H7v-2l3-3-1-5zM12 14v6" />;
export const ArchiveIcon = () => <Icon className={cls} d="M4 7h16M5 7l1 12h12l1-12M9 11h6M3 4h18v3H3z" />;
export const EditIcon = () => <Icon className={cls} d="M4 20h4L19 9l-4-4L4 16v4zM14 6l4 4" />;
export const TrashIcon = () => <Icon className={cls} d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />;
export const BellIcon = () => <Icon className="h-3.5 w-3.5" d="M6 16V11a6 6 0 1112 0v5l2 2H4l2-2zM10 20a2 2 0 004 0" />;
export const SearchIcon = () => <Icon className={cls} d="M11 18a7 7 0 100-14 7 7 0 000 14zM20 20l-4-4" />;
export const ChevronIcon = ({ open }: { open: boolean }) => (
  <Icon className={`h-3 w-3 transition ${open ? 'rotate-90' : ''}`} d="M9 6l6 6-6 6" />
);
export const DotsIcon = () => <Icon className={cls} d="M5 12h.01M12 12h.01M19 12h.01" />;
