// One paid leave for everyone (1.5 days a month, see src/lib/leavePolicy.ts). SICK and CASUAL stay in the list only so
// that old records still show a name; they are called Paid Leave too and are never offered.
export const LEAVE_TYPES = [
  { value: 'EARNED',    label: 'Paid Leave',          color: '#2B246D' },
  { value: 'SICK',      label: 'Paid Leave',          color: '#2B246D' },
  { value: 'CASUAL',    label: 'Paid Leave',          color: '#2B246D' },
  { value: 'LOP',       label: 'Loss of Pay',         color: '#DC2626' },
  { value: 'COMP_OFF',  label: 'Compensatory Off',    color: '#7C3AED' },
  { value: 'MATERNITY', label: 'Maternity Leave',     color: '#0891B2' },
  { value: 'PATERNITY', label: 'Paternity Leave',     color: '#0891B2' },
] as const;

/** What people can apply for and filter by. */
export const LEAVE_TYPE_OPTIONS = LEAVE_TYPES.filter((t) => t.value === 'EARNED' || t.value === 'LOP');

export const leaveTypeLabel = (type: string): string => LEAVE_TYPES.find((t) => t.value === type)?.label ?? type;
export const leaveTypeColor = (type: string): string => LEAVE_TYPES.find((t) => t.value === type)?.color ?? '#6B7280';

export const TASK_STATUSES = [
  { value: 'TO_DO',        label: 'To Do',         color: '#6B7280' },
  { value: 'OPEN',         label: 'Open',          color: '#6B7280' },
  { value: 'IN_PROGRESS',  label: 'In Progress',   color: '#2563EB' },
  { value: 'READY_FOR_QA', label: 'Ready for QA',  color: '#D97706' },
  { value: 'IN_TESTING',   label: 'In Testing',    color: '#0F9B8E' },
  { value: 'DONE',         label: 'Done',          color: '#16A34A' },
  { value: 'VERIFIED',     label: 'Verified',      color: '#16A34A' },
  { value: 'CLOSED',       label: 'Closed',        color: '#9CA3AF' },
] as const;

// Task-only statuses (for TaskForm default status picker)
export const TASK_ONLY_STATUSES = [
  { value: 'TO_DO',        label: 'To Do',        color: '#6B7280' },
  { value: 'IN_PROGRESS',  label: 'In Progress',  color: '#2563EB' },
  { value: 'READY_FOR_QA', label: 'Ready for QA', color: '#D97706' },
  { value: 'IN_TESTING',   label: 'In Testing',   color: '#0F9B8E' },
  { value: 'DONE',         label: 'Done',         color: '#16A34A' },
  { value: 'CLOSED',       label: 'Closed',       color: '#9CA3AF' },
] as const;

// Bug-only statuses
export const BUG_ONLY_STATUSES = [
  { value: 'OPEN',         label: 'Open',         color: '#6B7280' },
  { value: 'IN_PROGRESS',  label: 'In Progress',  color: '#2563EB' },
  { value: 'READY_FOR_QA', label: 'Ready for QA', color: '#D97706' },
  { value: 'IN_TESTING',   label: 'In Testing',   color: '#0F9B8E' },
  { value: 'VERIFIED',     label: 'Verified',     color: '#16A34A' },
  { value: 'CLOSED',       label: 'Closed',       color: '#9CA3AF' },
] as const;

export const PRIORITY_LEVELS = [
  { value: 'P0', label: 'Critical', color: '#DC2626', hint: 'Drop everything, do this now' },
  { value: 'P1', label: 'High',     color: '#D97706', hint: 'Do this today' },
  { value: 'P2', label: 'Medium',   color: '#2563EB', hint: 'Normal, schedule it this week' },
  { value: 'P3', label: 'Low',      color: '#6B7280', hint: 'When there is spare time' },
] as const;

export const DEPARTMENTS = [
  'Engineering',
  'Design',
  'Product',
  'Quality Assurance',
  'Marketing',
  'Sales',
  'Human Resources',
  'Finance',
  'Operations',
  'Technology',
] as const;

export const ATTENDANCE_TYPES = [
  { value: 'OFFICE',   label: 'Office' },
  { value: 'WFH',      label: 'Work From Home' },
  { value: 'HALF_DAY', label: 'Half Day' },
] as const;

export const PAYSLIP_STATUS_LABELS: Record<string, string> = {
  DRAFT:     'Draft',
  PUBLISHED: 'Published',
  VOID:      'Void',
};

export const MONTH_NAMES = [
  'January','February','March','April','May','June',
  'July','August','September','October','November','December',
] as const;
