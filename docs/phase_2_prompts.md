# Phase 2 Prompts - Attendance Tracker & Leave Approvals

This document contains precise, highly detailed developer prompts designed to build out Phase 2 of the **Deep Impression** Employee Self-Service system, focusing strictly on the Attendance and Leave Management features visible in the provided reference designs.

---

## ⏱️ Attendance Dashboard (Employee View)

```markdown
Act as a Senior UI/UX Engineer. Implement the 'My Attendance' page UI located at `src/app/(portal)/attendance/page.tsx` ensuring a 100% match with the provided Phase 2 visual design. Use Tailwind CSS, Lucide icons, and Shadcn UI (or similar headless primitives) for structure.

### 1. Page Header
- **Title Block**: Render an `h1` reading "My Attendance" with a subtext "Track your work hours and presence records."
- **Action Button**: Add an "Export CSV" button (with a download icon) floating on the right side of the header.

### 2. Daily Metric Cards (Glassmorphism / Bordered Cards)
Create two primary side-by-side cards (responsive flex or grid layout):
- **Clock-In Card**:
  - Show "Today's Date" dynamically formatted (e.g., "Monday, Oct 23, 2023").
  - Show a small pill badge indicating the current presence status (e.g., `<Badge className="bg-status-present/20 text-status-present">Present</Badge>`).
  - Render the exact "Clocked In At" time in large, bold primary brand color (e.g., `#4F46E5`).
  - Next to it, show "Total Hours" calculating live.
  - Implement a massive, bold purple CTA button spanning the bottom: "Clock Out Now" (with a timer/clock icon).
- **Monthly Attendance Calendar**:
  - Implement a custom lightweight grid calendar for the current month.
  - Days should have subtle colored dots underneath them based on status:
    - Green dot: Present (`bg-status-present`)
    - Red dot: Absent (`bg-status-absent`)
    - Yellow dot: Late (`bg-[#D97706]`)
    - Blue dot: Holiday (`bg-status-holiday`)
  - Include a legend at the bottom mapping dots to their respective statuses.

### 3. Summary Statistics Bar
- Below the top cards, place a horizontal strip (border-rounded card) displaying flex-spaced numeric metrics:
  - Working Days (e.g., 21)
  - Present (e.g., 18)
  - Absent (e.g., 1 - colored red)
  - Late In (e.g., 1 - colored yellow/orange)
  - Avg. Hours (e.g., 8h 12m)

### 4. Attendance Log Table
- Create a detailed data table titled "Attendance Log".
- Include a right-aligned filter dropdown labeled "Filter by Status".
- Render headers: DATE, CLOCK IN, CLOCK OUT, HOURS, STATUS, REMARKS.
- Map mocked data rows carefully rendering status columns as colored pill badges.
```

---

## 🏖️ Leave Management & Balances

```markdown
Act as a Senior Frontend Developer. Implement the 'Leave Management' view. This includes balance cards, a tabbed interface for "My Leaves" and "Apply Leave", and a complex team visibility calendar.

### 1. Leave Balance Cards
- Create a top row of metric cards indicating allowance and usage:
  - **Annual Leave**: Show a circular progress or line progress bar with fractions (e.g., "18 / 24 days"). Include an icon box (purple umbrella).
  - **Sick Leave**: Show fractions (e.g., "10 / 12 days") with a green medical bag icon.
  - **Casual Leave**: Show fractions (e.g., "4 / 8 days") with an orange calendar icon.
  - **Remaining Summary**: A highlight card showing "32 Total Days" with small text reading "Includes carry-over credits".
- Provide a prominent "Request Time Off" primary button at the top right, next to a secondary "Download Report" button.

### 2. My Leaves Tab (Data Table)
- Implement a tabs primitive containing `My Leaves` and `Apply Leave`.
- In `My Leaves`, render a structured table displaying active and past requests.
- **Columns**:
  - `LEAVE TYPE`: Show a small colored dot next to the text (e.g., purple dot for Earned Leave).
  - `DURATION`: Formatted string (e.g., "5 Days").
  - `DATES`: Range (e.g., "Oct 12 - Oct 17, 2024").
  - `REASON`: Truncated text (e.g., "Family vacation...").
  - `STATUS`: Pill badge (Approved in green, Pending in yellow/orange).
  - `ACTIONS`: A vertical ellipsis `...` menu icon for editing/canceling pending leaves.

### 3. Apply Leave Form (Zod + React Hook Form)
- In the `Apply Leave` tab (or modal triggered by the "Request Time Off" button), build a rigorous Zod-validated form.
- **Fields**:
  - Select dropdown for `Leave Type`.
  - Date Range picker (From - To).
  - Textarea for `Reason` (minimum 10 characters).
  - Optional file upload dropzone for medical certificates (if Sick Leave is selected).
```

---

## 📅 Team Leave Calendar (Gantt View)

```markdown
Act as a Senior React Engineer. Implement the "Team Leave Calendar" component at the bottom of the Leave Management view.

### 1. Horizontal Timeline Layout
- Create a custom horizontal calendar mapping timeline view for the selected month (e.g., "November 2024" with left/right toggle arrows).
- The top axis should represent days of the month (01, 02, 03... spacing out dynamically).

### 2. User Timeline Rows
- Render rows for each team member (e.g., "Alex Rivera", "Sarah Chen") displaying their Avatar and Name on the left frozen column.
- Render horizontally spanning colored bars matching the duration of their approved leaves.
  - Map bar colors to Leave Types (e.g., Sick leave = soft green bar, Earned leave = soft purple bar).
- Ensure bars span across the correct calendar dates proportionately.
- Include a color legend at the bottom left mapping bar colors to Leave Types.
```

---

## ⚙️ Backend & API Integration (Server Actions)

```markdown
Act as a Next.js Server Actions expert. Wire up the Attendance and Leave forms to the Prisma database established in Phase 1.

### 1. Attendance Actions (`src/app/actions/attendance.ts`)
- `clockIn()`: Look up the current user's session, create a new `Attendance` record for today's date, record `clockIn` timestamp and `type` (OFFICE/WFH). Handle timezone conversions using `date-fns-tz` to normalize to UTC before saving.
- `clockOut()`: Find the open attendance record for today and update the `clockOut` timestamp.

### 2. Leave Actions (`src/app/actions/leaves.ts`)
- `submitLeaveRequest(data)`: Parse the form data using Zod. Create a `Leave` record with status `PENDING`. Trigger a background process (or simple async function) to send an email notification to the `managerId` via Resend API.
- `getLeaveBalances(userId)`: Query the database to calculate total used days against hardcoded (or DB-stored) yearly allowances for the specific user.
```
