import type { Session } from '../auth/session';

export interface NavItem { to: string; label: string; icon: string; show(s: Session): boolean }
export interface NavSection { title: string | null; items: NavItem[] }

const staff = (s: Session) => !s.isStudent;
const student = (s: Session) => s.isStudent;

// Icons are 24x24 stroke paths. The menu only hides what the API would refuse anyway.
const NAV: NavSection[] = [
  {
    title: null,
    items: [
      { to: '/home', label: 'Home', icon: 'M4 11l8-7 8 7 M6 9.5V20h12V9.5 M10 20v-6h4v6', show: staff },
      { to: '/exams', label: 'Exams', icon: 'M5 4h14v16H5z M9 9h6 M9 13h6 M9 17h4', show: () => true },
      { to: '/results', label: 'Results', icon: 'M12 3l2.5 5.3 5.8.7-4.3 4 1.1 5.8L12 16l-5.1 2.8L8 13 3.7 9l5.8-.7z', show: student },
      { to: '/schedule', label: 'Schedule', icon: 'M4 6h16v14H4z M4 10h16 M8 3v4 M16 3v4', show: staff },
      { to: '/questions', label: 'Question bank', icon: 'M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z M5 17a3 3 0 0 1 3-3h11 M9 8h6', show: s => s.has('ManageQuestionBank') },
      { to: '/analytics', label: 'Analytics', icon: 'M4 20h16 M7 20v-7 M12 20V6 M17 20v-10', show: s => s.has('ViewResults') },
    ],
  },
  {
    title: 'Manage',
    items: [
      { to: '/people', label: 'People', icon: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z M3 20a6 6 0 0 1 12 0 M16 4.5a3.5 3.5 0 0 1 0 6.5 M17.5 14.5A6 6 0 0 1 21 20', show: s => s.has('ManageUsers') || s.has('AssignRoles') },
      { to: '/roles', label: 'Roles', icon: 'M12 3l8 3v6c0 4.5-3.2 7.8-8 9-4.8-1.2-8-4.5-8-9V6z M9 12l2 2 4-4', show: s => s.has('ManageRoles') },
      { to: '/college', label: 'College setup', icon: 'M3 20h18 M5 20V10 M19 20V10 M9 20v-6h6v6 M3 10l9-6 9 6z', show: s => s.has('ManageMasters') || s.has('ManageSettings') },
      { to: '/audit', label: 'Audit log', icon: 'M12 21a9 9 0 1 0-9-9 M3 7v5h5 M12 7v5l3 2', show: s => s.has('ViewAudit') },
    ],
  },
  {
    title: null,
    items: [
      { to: '/settings', label: 'Settings', icon: 'M4 7h9 M17 7h3 M15 5v4 M4 17h3 M11 17h9 M9 15v4', show: () => true },
    ],
  },
];

export const navFor = (s: Session): NavSection[] =>
  NAV.map(section => ({ ...section, items: section.items.filter(i => i.show(s)) })).filter(section => section.items.length > 0);
