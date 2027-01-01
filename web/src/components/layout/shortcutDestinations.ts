const readerDestinations = [
  { key: 'h', path: '/', labelKey: 'shortcuts.global.goHome' },
  { key: 'c', path: '/collections', labelKey: 'shortcuts.global.goCollections' },
  { key: 'l', path: '/reading-lists', labelKey: 'shortcuts.global.goReadingLists' },
  { key: 'f', path: '/offline', labelKey: 'layout.sidebar.offlineShelf' },
];
const adminDestinations = [
  ...readerDestinations,
  { key: 'r', path: '/reviews', labelKey: 'shortcuts.global.goReviews' },
  { key: 'o', path: '/ops', labelKey: 'shortcuts.global.goOps' },
  { key: 's', path: '/settings', labelKey: 'shortcuts.global.goSettings' },
];

export function shortcutDestinations(isAdmin: boolean) {
  return isAdmin ? adminDestinations : readerDestinations;
}
