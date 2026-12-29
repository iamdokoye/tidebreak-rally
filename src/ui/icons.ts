import type { Item } from '../race/items';

const svg = (body: string) => `<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

/** One plain shape per item, readable at thumb size. */
export const ITEM_ICONS: Record<Item, string> = {
  none: '',
  emp: svg('<circle cx="16" cy="16" r="3" fill="currentColor"/><path d="M9 9a10 10 0 0 0 0 14M23 9a10 10 0 0 1 0 14M4.5 5a16 16 0 0 0 0 22M27.500 5a16 16 0 0 1 0 22"/>'),
  decoy: svg('<path d="M4 21h15l-3-8H8z"/><path d="M15 9h6l3 8h4" stroke-dasharray="3 5"/><circle cx="8" cy="25" r="2.500"/><circle cx="16" cy="25" r="2.500"/>'),
  shield: svg('<path d="M16 3l11 6.500v13L16 29 5 22.500v-13z"/><path d="M16 10l5 3v6l-5 3-5-3v-6z"/>'),
  disc: svg('<ellipse cx="16" cy="14" rx="12" ry="6.5"/><ellipse cx="16" cy="13" rx="4" ry="1.800" fill="currentColor"/><path d="M7 25h12M23 25h3"/>'),
  mine: svg('<circle cx="16" cy="17" r="7.500"/><path d="M16 9.500V4M23.500 17H29M3 17h5.500M21.500 11.500l3.500-4M10.500 11.500L7 7.500M16 24.500V29"/>'),
  drone: svg('<path d="M4 9h9M19 9h9M8.500 9l5 7M23.500 9l-5 7"/><circle cx="16" cy="19" r="5"/><circle cx="16" cy="19" r="1" fill="currentColor"/>'),
};
