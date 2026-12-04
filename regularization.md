@docs/AGENT_RULES.md

Read rules fully. New feature: Attendance Regularization — employees can raise a 
request to regularize a missed/incorrect attendance entry. Reporting employee 
(reports-to) or ADMIN can approve. On approval, the attendance is corrected and 
treated as a working day for payroll.

---

BUSINESS RULES before starting:

1. An employee can raise a regularization request for any past date where:
   - They have no clock-in record (absent day on a working day Mon-Sat)
   - They clocked in but forgot to clock out
   - They clocked incorrect times (e.g. clocked in late but actually arrived on time)

2. Regularization window: employee can raise request only for dates within 
   the last 30 days. Older dates require ADMIN approval only.

3. Who approves:
   - If the employee has a "reports to" employee assigned: that employee gets 
     the request first. They can approve or reject.
   - If no "reports to" is assigned OR if reports-to employee rejects: 
     ADMIN can still approve.
   - ADMIN can always approve any regularization request directly.

4. On approval:
   - If no attendance record exists for that date: create one with the 
     requested clockIn and clockOut times.
   - If attendance record exists but incomplete (missing clockOut): 
     update with requested times.
   - Create an AttendanceSession record with the regularized times.
   - Mark the session with isRegularized=true so it's visually distinguishable.
   - Recalculate total worked hours for that day.
   - This day now counts as PRESENT for payroll (not absent, not LOP).

5. An employee can have maximum 2 pending regularization requests at a time.
   They must withdraw or wait for resolution before raising more.

6. Regularization does NOT automatically give earned leave. It simply 
   converts an absent day to a present day.

---

TASK 1 — Database

Add to prisma/schema.prisma:

  model AttendanceRegularization {
    id              String                   @id @default(cuid())
    userId          String
    user            User                     @relation("RegularizationRequests", fields: [userId], references: [id])
    date            DateTime                 @db.Date
    requestedClockIn  DateTime              // the time employee claims they started work
    requestedClockOut DateTime?             // the time employee claims they stopped (optional)
    reason          String                  // why they missed clocking in
    regularizationType RegularizationType   // what went wrong
    status          RegularizationStatus    @default(PENDING)

    // Approval chain
    reviewerId      String?                 // the reports-to employee or admin who reviews
    reviewer        User?                   @relation("RegularizationReviewer", fields: [reviewerId], references: [id])
    reviewedAt      DateTime?
    reviewerRemarks String?                 // reason for approval or rejection

    // Admin override (if reviewer rejects, admin can still approve)
    adminId         String?
    admin           User?                   @relation("RegularizationAdmin", fields: [adminId], references: [id])
    adminReviewedAt DateTime?
    adminRemarks    String?

    // Link to attendance record created/updated on approval
    attendanceId    String?
    attendance      Attendance?             @relation(fields: [attendanceId], references: [id])

    createdAt       DateTime @default(now())
    updatedAt       DateTime @updatedAt

    @@unique([userId, date])  // one regularization per employee per date
  }

  enum RegularizationType {
    FORGOT_CLOCK_IN       // never clocked in at all
    FORGOT_CLOCK_OUT      // clocked in but forgot to clock out
    WRONG_TIME            // clocked wrong times
    SYSTEM_ERROR          // portal/system issue caused missed punch
    ON_FIELD_WORK         // was on client site without portal access
    OTHER
  }

  enum RegularizationStatus {
    PENDING             // waiting for reviewer/admin
    APPROVED_BY_REVIEWER  // approved by reports-to employee, still needs admin?
    APPROVED            // fully approved (by reviewer or admin)
    REJECTED            // rejected by reviewer
    REJECTED_BY_ADMIN   // rejected by admin after reviewer rejection
    WITHDRAWN           // employee withdrew the request
  }

Update AttendanceSession model — add isRegularized flag:
  model AttendanceSession {
    ...existing fields...
    isRegularized   Boolean  @default(false)  // true if this session was created via regularization
    regularizationId String?                  // link back to the request
  }

Update Attendance model — add relation:
  model Attendance {
    ...existing fields...
    regularizations AttendanceRegularization[]
  }

Update User model — add relations:
  model User {
    ...existing fields...
    regularizationRequests  AttendanceRegularization[] @relation("RegularizationRequests")
    regularizationsReviewed AttendanceRegularization[] @relation("RegularizationReviewer")
    regularizationsAdminReviewed AttendanceRegularization[] @relation("RegularizationAdmin")
  }

Run: pnpm dlx prisma migrate dev --name attendance_regularization

---

TASK 2 — Utility functions (src/lib/regularization.ts)

  import { differenceInDays, startOfDay, getDay, isWeekend } from 'date-fns'

  // Check if a date is eligible for regularization
  export function isEligibleForRegularization(date: Date): {
    eligible: boolean
    reason?: string
  } {
    const today = startOfDay(new Date())
    const targetDate = startOfDay(date)
    
    // Cannot regularize today or future dates
    if (targetDate >= today) {
      return { eligible: false, reason: 'Cannot regularize today or future dates.' }
    }

    // Cannot regularize Sundays (they are holidays)
    if (getDay(targetDate) === 0) {
      return { eligible: false, reason: 'Sunday is a holiday and cannot be regularized.' }
    }

    // Check within 30 days
    const daysDiff = differenceInDays(today, targetDate)
    if (daysDiff > 30) {
      return { 
        eligible: false, 
        reason: 'Regularization window is 30 days. Contact your admin for older dates.' 
      }
    }

    return { eligible: true }
  }

  // Validate requested times
  export function validateRegularizationTimes(
    clockIn: Date,
    clockOut?: Date
  ): { valid: boolean; reason?: string } {
    if (clockOut && clockOut <= clockIn) {
      return { valid: false, reason: 'Clock out time must be after clock in time.' }
    }
    if (clockOut) {
      const hoursWorked = (clockOut.getTime() - clockIn.getTime()) / (1000 * 60 * 60)
      if (hoursWorked > 16) {
        return { valid: false, reason: 'Claimed working hours cannot exceed 16 hours.' }
      }
    }
    return { valid: true }
  }

  // Get the reviewer for a regularization (reports-to employee or null)
  export async function getRegularizationReviewer(
    userId: string, 
    prisma: PrismaClient
  ): Promise<string | null> {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { managerId: true }  // managerId = reports-to employee id
    })
    return user?.managerId ?? null
  }

  // Apply approved regularization — create/update attendance record
  export async function applyRegularization(
    regularization: AttendanceRegularization,
    prisma: PrismaClient
  ): Promise<void> {
    const { userId, date, requestedClockIn, requestedClockOut, id } = regularization

    // Calculate duration in minutes
    const durationMins = requestedClockOut
      ? Math.round((requestedClockOut.getTime() - requestedClockIn.getTime()) / 60000)
      : null

    // Upsert attendance record for that date
    const attendance = await prisma.attendance.upsert({
      where: { userId_date: { userId, date } },
      create: {
        userId,
        date,
        type: 'OFFICE',
        ipAddress: 'regularized',
      },
      update: {},  // don't overwrite existing attendance metadata
    })

    // Check if there's already a regularized session for this date
    const existingRegSession = await prisma.attendanceSession.findFirst({
      where: { attendanceId: attendance.id, isRegularized: true }
    })

    if (existingRegSession) {
      // Update existing regularized session
      await prisma.attendanceSession.update({
        where: { id: existingRegSession.id },
        data: {
          clockIn: requestedClockIn,
          clockOut: requestedClockOut,
          durationMins,
          regularizationId: id,
        }
      })
    } else {
      // Create new regularized session
      await prisma.attendanceSession.create({
        data: {
          attendanceId: attendance.id,
          clockIn: requestedClockIn,
          clockOut: requestedClockOut ?? null,
          durationMins,
          isRegularized: true,
          regularizationId: id,
        }
      })
    }

    // Link the attendance record to the regularization request
    await prisma.attendanceRegularization.update({
      where: { id },
      data: { attendanceId: attendance.id }
    })
  }

---

TASK 3 — API Routes

── POST /api/attendance/regularization ──
Employee raises a regularization request.

  export async function POST(req: NextRequest) {
    const session = await getServerSession(authOptions)
    if (!session?.user?.id) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    const body = await req.json()

    const schema = z.object({
      date: z.string(),  // ISO date string
      requestedClockIn: z.string(),   // ISO datetime string
      requestedClockOut: z.string().optional(),
      regularizationType: z.enum([
        'FORGOT_CLOCK_IN', 'FORGOT_CLOCK_OUT', 'WRONG_TIME', 
        'SYSTEM_ERROR', 'ON_FIELD_WORK', 'OTHER'
      ]),
      reason: z.string().min(10, 'Please provide a detailed reason (min 10 characters)'),
    })

    const parsed = schema.safeParse(body)
    if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 })

    const targetDate = new Date(parsed.data.date)
    const clockIn = new Date(parsed.data.requestedClockIn)
    const clockOut = parsed.data.requestedClockOut ? new Date(parsed.data.requestedClockOut) : undefined

    // Check eligibility
    const eligibility = isEligibleForRegularization(targetDate)
    if (!eligibility.eligible) {
      return NextResponse.json({ error: eligibility.reason }, { status: 400 })
    }

    // Validate times
    const timeValidation = validateRegularizationTimes(clockIn, clockOut)
    if (!timeValidation.valid) {
      return NextResponse.json({ error: timeValidation.reason }, { status: 400 })
    }

    // Check max pending requests (max 2)
    const pendingCount = await prisma.attendanceRegularization.count({
      where: { userId: session.user.id, status: 'PENDING' }
    })
    if (pendingCount >= 2) {
      return NextResponse.json({ 
        error: 'You already have 2 pending regularization requests. Please wait for them to be resolved before raising new ones.' 
      }, { status: 400 })
    }

    // Check for existing request for this date
    const existing = await prisma.attendanceRegularization.findFirst({
      where: { userId: session.user.id, date: targetDate }
    })
    if (existing && !['REJECTED', 'WITHDRAWN', 'REJECTED_BY_ADMIN'].includes(existing.status)) {
      return NextResponse.json({ 
        error: 'A regularization request already exists for this date.' 
      }, { status: 400 })
    }

    // Find reviewer (reports-to employee)
    const reviewerId = await getRegularizationReviewer(session.user.id, prisma)

    // Create request
    const request = await prisma.attendanceRegularization.create({
      data: {
        userId: session.user.id,
        date: targetDate,
        requestedClockIn: clockIn,
        requestedClockOut: clockOut ?? null,
        regularizationType: parsed.data.regularizationType,
        reason: parsed.data.reason,
        reviewerId,
        status: 'PENDING',
      },
      include: { user: { select: { name: true, email: true } } }
    })

    // Notify reviewer (if exists)
    if (reviewerId) {
      await createNotification(
        reviewerId,
        'REGULARIZATION_REQUEST',
        `${request.user.name} raised an attendance regularization request`,
        `For date: ${format(targetDate, 'dd MMM yyyy')} — ${parsed.data.regularizationType.replace(/_/g, ' ')}`,
        `/approvals?tab=regularization`
      )
    }

    // Always notify ADMIN too
    const admins = await prisma.user.findMany({ 
      where: { role: 'ADMIN', isActive: true }, 
      select: { id: true } 
    })
    for (const admin of admins) {
      await createNotification(
        admin.id,
        'REGULARIZATION_REQUEST',
        `${request.user.name} raised an attendance regularization request`,
        `For date: ${format(targetDate, 'dd MMM yyyy')}`,
        `/approvals?tab=regularization`
      )
    }

    return NextResponse.json({ data: request }, { status: 201 })
  }

── GET /api/attendance/regularization ──
Get current user's regularization requests.
Query params: status, page (25/page), orderBy=createdAt DESC.
Returns requests with reviewer name and admin name.

── DELETE /api/attendance/regularization/[id] ──
Employee withdraws their own PENDING request.
  - Check request belongs to current user.
  - Check status is PENDING.
  - Set status = WITHDRAWN.
  - Return { success: true }

── GET /api/approvals/regularization ──
For reviewer (reports-to employee): their team's PENDING requests where reviewerId = session.user.id.
For ADMIN: all PENDING requests.
Include employee info, date, type, reason, requested times.

── PATCH /api/approvals/regularization/[id]/approve ──
Reviewer or ADMIN approves.

  export async function PATCH(req: NextRequest, { params }) {
    const session = await getServerSession(authOptions)
    const body = await req.json()
    const { remarks } = z.object({ remarks: z.string().optional() }).parse(body)

    const request = await prisma.attendanceRegularization.findUnique({
      where: { id: params.id },
      include: { user: { select: { name: true, email: true, managerId: true } } }
    })

    if (!request) return NextResponse.json({ error: 'Request not found' }, { status: 404 })
    if (!['PENDING', 'APPROVED_BY_REVIEWER'].includes(request.status)) {
      return NextResponse.json({ error: 'This request cannot be approved.' }, { status: 400 })
    }

    const isAdmin = session.user.role === 'ADMIN'
    const isReviewer = request.reviewerId === session.user.id

    if (!isAdmin && !isReviewer) {
      return NextResponse.json({ error: 'You are not authorized to approve this request.' }, { status: 403 })
    }

    // Apply the regularization to attendance
    await applyRegularization(request, prisma)

    // Update request status
    await prisma.attendanceRegularization.update({
      where: { id: params.id },
      data: isAdmin
        ? { status: 'APPROVED', adminId: session.user.id, adminReviewedAt: new Date(), adminRemarks: remarks }
        : { status: 'APPROVED', reviewerId: session.user.id, reviewedAt: new Date(), reviewerRemarks: remarks },
    })

    // Audit log
    await prisma.auditLog.create({
      data: {
        actorId: session.user.id,
        action: 'REGULARIZATION_APPROVED',
        targetId: request.id,
        targetType: 'AttendanceRegularization',
        changes: { date: request.date, approvedBy: session.user.name, remarks }
      }
    })

    // Send email to employee
    await sendRegularizationApprovedEmail({
      to: request.user.email,
      name: request.user.name,
      date: request.date,
      requestedClockIn: request.requestedClockIn,
      requestedClockOut: request.requestedClockOut,
      approvedBy: session.user.name,
    })

    // In-app notification to employee
    await createNotification(
      request.userId,
      'REGULARIZATION_APPROVED',
      'Your attendance regularization was approved',
      `For ${format(request.date, 'dd MMM yyyy')} — approved by ${session.user.name}`,
      '/attendance'
    )

    return NextResponse.json({ success: true, message: 'Regularization approved and attendance updated.' })
  }

── PATCH /api/approvals/regularization/[id]/reject ──
Reviewer or ADMIN rejects.

  Logic:
  - remarks is REQUIRED for rejection (reason must be given).
  - Validate: remarks min 5 chars.
  - If rejector is the reviewer (reports-to): set status = REJECTED (admin can still override).
  - If rejector is ADMIN: set status = REJECTED_BY_ADMIN (final rejection).
  - Notify employee with rejection reason.
  - Send rejection email.

  const isAdmin = session.user.role === 'ADMIN'
  await prisma.attendanceRegularization.update({
    where: { id: params.id },
    data: isAdmin
      ? { status: 'REJECTED_BY_ADMIN', adminId: session.user.id, adminReviewedAt: new Date(), adminRemarks: remarks }
      : { status: 'REJECTED', reviewerId: session.user.id, reviewedAt: new Date(), reviewerRemarks: remarks },
  })

  Notification to employee:
    "Your attendance regularization for [date] was rejected."
    Body: "Reason: [remarks]"
    If rejected by reviewer (not admin): "You can still appeal to your administrator."

---

TASK 4 — Raise Regularization Request UI

Location: src/components/attendance/RegularizationRequestModal.tsx

Trigger points (add these buttons in the attendance module):

TRIGGER 1 — Attendance Calendar (AttendanceCalendar.tsx):
  On hover of an ABSENT day cell (red dot, working day, within last 30 days):
    Show a tooltip with: date + "Absent" + "Raise Regularization →" link/button.
  On click of an absent day cell: open RegularizationRequestModal pre-filled with that date.

TRIGGER 2 — Attendance Log Table (AttendanceLogTable.tsx):
  For rows where Status = "Absent" (working day, within last 30 days):
    Add "Regularize" button in the Actions column (orange outline, ClockIcon, small).
  Click → opens RegularizationRequestModal pre-filled with that date.

TRIGGER 3 — Standalone button on Attendance page:
  Below the ClockInCard, add a text link:
  "Missed a punch? →  Raise Regularization Request" (text-sm text-indigo-600 cursor-pointer underline-offset-2 hover:underline)
  Click → opens modal with empty date (user selects date).

RegularizationRequestModal UI:

Modal: Dialog, max-width 560px, title "Raise Attendance Regularization Request".

Info banner at top:
  bg-amber-50 border border-amber-200 rounded-lg p-3 text-sm text-amber-700:
  "⚠ Regularization is for genuine cases where you worked but could not clock in/out. 
  False requests may be rejected and flagged."

Form fields (React Hook Form + Zod):

1. Date (DatePicker, required):
   - Max date: yesterday.
   - Min date: 30 days ago.
   - Disable Sundays (they are holidays, cannot regularize).
   - Pre-filled if triggered from calendar/table.
   - On date change: fetch existing attendance for that date and show it below:
     If attendance exists: "You have [N] clock-in sessions on this date. Total: [X]h [Y]m"
     If no attendance: amber pill "No attendance record found for this date."

2. Regularization Type (Select, required):
   Options with descriptions:
     "Forgot to Clock In"     — I was present but forgot to punch in
     "Forgot to Clock Out"    — I clocked in but forgot to punch out
     "Wrong Time Recorded"    — I clocked wrong times
     "System/Portal Error"    — Portal was not working
     "On-Field/Client Work"   — I was working at client site
     "Other"                  — Other reason (explain below)

3. Requested Clock In time (TimePicker, required):
   Label: "I started working at"
   Input: time picker (HH:MM, 12-hour format with AM/PM selector).
   Placeholder: "09:00 AM"

4. Requested Clock Out time (TimePicker, optional):
   Label: "I stopped working at (optional if still calculating)"
   Input: time picker.
   Placeholder: "06:00 PM"
   
   When both times are filled: show live calculation below:
   "Claimed working hours: 9h 00m" (green if ≥ 4h, amber if < 4h)
   If > 16h: show red error "Claimed hours exceed 16 hours. Please check the times."

5. Reason (Textarea, required, min 10 chars, max 300 chars):
   Label: "Reason for regularization"
   Placeholder: "I was in a client meeting from 9 AM and forgot to clock in. My manager [name] can verify..."
   Character counter: "45/300" right-aligned below textarea.

Reviewer info (read-only, below form):
  "Your request will be sent to:"
  If reports-to exists: 
    Avatar (24px) + name + designation + "· and all Admins"
  If no reports-to: 
    "All Admins" (list admin names if ≤ 3, else "N admins")

Footer:
  Left: Cancel ghost button.
  Right: "Submit Request" primary indigo button (disabled until form valid, shows spinner on submit).

On success:
  Close modal.
  Show success toast: "Regularization request submitted for [date]. You'll be notified once it's reviewed."
  Update attendance calendar: show the date with a pending indicator (amber dashed border on the day cell).
  Update attendance log table: show status as "Regularization Pending" (amber badge) for that date.

---

TASK 5 — Regularization status in Attendance Calendar & Log

In AttendanceCalendar.tsx:
Add new dot indicator for regularization states:
  Amber dashed border on day cell = "Regularization Pending"
  Green with small ✓ overlay = "Regularization Approved" (present)
  Red outline with ✗ = "Regularization Rejected"

Update calendar data fetch to include regularization status per date.
In the hover tooltip for a regularized-approved day:
  "Clock In: [time] · Clock Out: [time] · Regularized ✓" (show small orange badge)

In AttendanceLogTable.tsx:
Update Status column values and badges:
  Old statuses: Present | Absent | WFH | Half Day | On Leave
  New statuses: add:
    "Regularization Pending" — amber badge (PendingClock icon)
    "Regularized" — green badge with small orange dot (to distinguish from normal present)
    "Regularization Rejected" — red badge

For "Regularized" rows: show a small info icon that on hover shows tooltip:
  "Attendance regularized on [date] · Approved by [name]"

---

TASK 6 — Approvals page update (Regularization tab)

In src/app/(portal)/approvals/page.tsx:
Add a new tab: "Regularization" (with count badge of pending requests).

Tab visible to:
  - ADMIN: always visible.
  - Any employee who is set as "reports to" for at least one other employee: visible.

Regularization approval tab UI:

Filter bar: Status (Pending/Approved/Rejected) | Date range | Employee search.

Card list (same style as leave approvals):
Each card:
  Left section:
    Employee avatar (40px) + name (semibold) + designation (muted 12px).
    "Reports to you" tag if the reviewer is the current user.

  Center section:
    Top row: date chip (e.g. "Wed, 18 Jun 2025") + regularization type badge.
    Type badge colors:
      FORGOT_CLOCK_IN = amber
      FORGOT_CLOCK_OUT = orange  
      WRONG_TIME = blue
      SYSTEM_ERROR = purple
      ON_FIELD_WORK = teal
      OTHER = gray
    
    Requested times row:
      ClockIn icon + "09:00 AM" → ClockOut icon + "06:00 PM" = "9h 00m"
      If no clockOut: "09:00 AM → (no clock out specified)"
    
    Reason text (italic, gray, 2 lines max, "Read more" expand).
    
    "Existing attendance:" info (muted, 12px):
      If no record: "No attendance found for this date"
      If partial record: "Clocked in at 10:30 AM, no clock out"
    
    "Submitted [X] hours ago" (muted small).

  Right section:
    "Approve" green filled button.
    "Reject" red outline button.
    
    Approve → opens small popover with:
      "Approval remarks (optional)" textarea (2 rows).
      "Confirm Approve" green button.
    
    Reject → opens small popover with:
      "Rejection reason (required)" textarea (2 rows, min 5 chars).
      "Confirm Reject" red button.

After approve/reject: optimistic remove from list + toast.

ADMIN additional action: "Override Approve" button on REJECTED cards:
  Allows admin to approve even after reviewer rejection.
  Same flow as approve but calls the same PATCH endpoint (admin check handles it).

---

TASK 7 — My Regularization Requests (Employee view)

In src/app/(portal)/attendance/page.tsx:
Add a new sub-section below the attendance log table:
"My Regularization Requests" (collapsed by default, expand with chevron).

Click to expand → loads the requests list.

Small table inside:
Columns: Date | Type | Requested Time | Reason (truncated) | Status | Submitted | Actions

Status badges:
  Pending = amber (Clock icon)
  Approved = green (CheckCircle icon)
  Rejected = red (XCircle icon) + show rejection reason in tooltip
  Rejected (appeal to admin) = red with amber outline + "Admin can still approve" tooltip
  Withdrawn = gray (MinusCircle icon)

Actions column:
  If PENDING: "Withdraw" button (gray ghost, with ConfirmDialog: "Are you sure you want to withdraw this request?")
  If REJECTED (by reviewer, not admin): "Request Admin Review" link (text-indigo-600, small) → 
    sends notification to all admins that employee is appealing the reviewer's rejection.
  If APPROVED: "View Changes" link → opens modal showing before/after attendance for that date.

Empty state: CalendarCheck icon + "No regularization requests raised." + "Raise a request if you missed a punch." with link.

Also add a "Regularization" tab in the attendance page tab bar:
Tabs: My Attendance | Leave Management | Regularization

The Regularization tab shows the full list with filters.

---

TASK 8 — Email notifications (src/lib/emails/)

Create sendRegularizationSubmittedEmail.ts:
  To: reviewer + all admins
  Subject: "[Employee Name] raised an attendance regularization request"
  Body:
    Employee: [name] ([designation], [department])
    Date: [date in DD MMM YYYY format]
    Type: [Forgot Clock In / etc.]
    Requested: [clockIn time] → [clockOut time]
    Reason: [reason text]
    [View Request] button → links to /approvals?tab=regularization

Create sendRegularizationApprovedEmail.ts:
  To: employee
  Subject: "Your attendance regularization for [date] has been approved ✓"
  Body:
    Your attendance regularization request has been approved.
    Date: [date]
    Attendance recorded: [clockIn] → [clockOut] ([duration])
    Approved by: [approver name]
    [View Attendance] button → /attendance

Create sendRegularizationRejectedEmail.ts:
  To: employee
  Subject: "Your attendance regularization for [date] was rejected"
  Body:
    Your regularization request was rejected.
    Date: [date]
    Rejected by: [rejector name]
    Reason: [remarks]
    [If rejected by reviewer and not admin:]
    "You can appeal to your HR administrator if you believe this is incorrect."
    [Contact Admin] button

All emails: same inline style as other portal emails (white card, indigo header).

---

TASK 9 — Notification types update

In src/lib/notifications.ts and notification type definitions:
Add new notification types:
  'REGULARIZATION_REQUEST'   // sent to reviewer + admins
  'REGULARIZATION_APPROVED'  // sent to employee
  'REGULARIZATION_REJECTED'  // sent to employee
  'REGULARIZATION_APPEAL'    // sent to admins when employee appeals

In NotificationCenter.tsx:
Regularization notifications render with:
  Icon: CalendarClock lucide icon in orange circle (bg-orange-100 text-orange-600)
  REGULARIZATION_REQUEST: "[Name] raised a regularization request"
  REGULARIZATION_APPROVED: "Your regularization for [date] was approved ✓"
  REGULARIZATION_REJECTED: "Your regularization for [date] was rejected"
  Link: navigates to relevant page on click.

---

TASK 10 — Payroll integration

In payroll calculation (src/lib/payroll.ts calculatePayroll function):
When calculating absent days for a month, EXCLUDE dates that have an APPROVED regularization.
Those days must count as PRESENT (paid days), not absent.

Update GET /api/admin/payroll/calculate logic:
  When fetching attendance for a month, also fetch approved regularizations:
  
  const approvedRegularizations = await prisma.attendanceRegularization.findMany({
    where: {
      userId: emp.id,
      status: 'APPROVED',
      date: { gte: monthStart, lte: monthEnd }
    }
  })

  // Days with approved regularization = present days (not absent)
  const regularizedDates = new Set(approvedRegularizations.map(r => r.date.toISOString()))

  // When calculating absent days:
  // A day is absent only if: working day AND no attendance sessions AND not regularized
  const absentDays = workingDaysList.filter(day => 
    !attendanceDates.has(day.toISOString()) && 
    !regularizedDates.has(day.toISOString())
  ).length

In payslip, regularized days show as paid days (not LOP).
No special line item needed in payslip — regularized days just count as normal present days.

---

TASK 11 — AGENT_RULES.md update

Append this to docs/AGENT_RULES.md under Module-Specific Rules:

  ### Attendance Regularization Module
  - Regularization window: last 30 days only. Sundays cannot be regularized (they are holidays).
  - Max 2 pending requests per employee at any time.
  - Reviewer = the employee's "reports to" person (any employee, not a role).
  - ADMIN can always approve/reject any regularization regardless of reviewer decision.
  - On approval: create/update AttendanceSession with isRegularized=true.
  - Regularized days count as PRESENT in payroll — no LOP applied.
  - All regularization sessions must be visually distinguished (orange indicator) in calendar and log table.
  - Rejection by reviewer is NOT final — employee can appeal to admin.
  - Rejection by admin IS final.

---

TASK 12 — Final verification checklist

[ ] Employee can raise request only for past working days (Mon-Sat) within 30 days.
[ ] Sunday dates are disabled in the date picker and return error if sent to API.
[ ] Max 2 pending requests enforced at API level (not just UI).
[ ] Reviewer (reports-to employee) gets notified immediately on request submission.
[ ] ADMIN always gets notified regardless of reviewer assignment.
[ ] Approve flow: applyRegularization() creates/updates AttendanceSession correctly.
[ ] isRegularized=true on the created session.
[ ] Attendance calendar shows amber dashed border for pending regularization dates.
[ ] Attendance calendar shows "Regularized" indicator (distinct from normal present) on approved dates.
[ ] Attendance log table shows correct status badge for each regularization state.
[ ] Payroll calculation: approved regularized dates are NOT counted as absent.
[ ] Employee can withdraw PENDING request. Cannot withdraw APPROVED/REJECTED.
[ ] Employee can appeal reviewer rejection to admin.
[ ] All 3 email types send correctly with right content.
[ ] Approvals page shows Regularization tab to reviewers and admins.
[ ] pnpm tsc --noEmit — zero errors.
[ ] pnpm build — zero errors.

Complete Section 13 checklist from AGENT_RULES.md.