// Icons of the header buttons.
const icon = (d: string) => <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>;

export const ICON = {
  find: icon('M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14M16.2 16.2 21 21'),
  open: icon('M12 21V9M7 13l5-5 5 5M4 4h16'),
  save: icon('M12 3v12M7 11l5 5 5-5M4 20h16'),
  share: icon('M10 14a4.5 4.5 0 0 0 6.4.4l3-3a4.5 4.5 0 0 0-6.4-6.4l-1.2 1.2M14 10a4.5 4.5 0 0 0-6.4-.4l-3 3a4.5 4.5 0 0 0 6.4 6.4l1.2-1.2'),
  help: icon('M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.7M12 17v.01'),
  about: icon('M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M12 11v5.5M12 7.5v.01'),
  light: icon('M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.4 1.4M17.6 17.6 19 19M5 19l1.4-1.4M17.6 6.4 19 5'),
  dark: icon('M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z'),
  auto: icon('M4 5h16v11H4zM9 20h6M12 16v4'),
  restore: icon('M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3'),
  recent: icon('M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M12 7v5l3.5 2'),
  recovery: icon('M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6M10.3 3h3.4l.6 2.6 1.6.9 2.5-.8 1.7 3-1.9 1.8v1.9l1.9 1.8-1.7 3-2.5-.8-1.6.9-.6 2.7h-3.4l-.6-2.7-1.6-.9-2.5.8-1.7-3 1.9-1.8v-1.9L3.9 8.7l1.7-3 2.5.8 1.6-.9z'),
  add: icon('M12 5v14M5 12h14'),
};
