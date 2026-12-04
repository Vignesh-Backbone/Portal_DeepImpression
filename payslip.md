@docs/AGENT_RULES.md

Read rules fully. New feature: Complete Payroll & Payslip system.

Key business rules before starting:
- Working days: Monday to Saturday (Saturday IS a working day)
- Holiday: Sunday ONLY
- Earned leave: 1 per month (auto-credited on 1st of every month)
- LOP (Loss of Pay): leaves taken beyond earned leave balance
- Payslip template: must match the attached PDF exactly (Befhue style)
- Payslip auto-generates on the 1st of every month for previous month
- Employees can view and download their own payslips anytime
- Only ADMIN can configure salary, run payroll, and publish payslips

---

TASK 1 — Database: Payroll models

Add to prisma/schema.prisma:

  model EmployeeSalary {
    id                  String   @id @default(cuid())
    userId              String   @unique
    user                User     @relation(fields: [userId], references: [id])
    basic               Float    @default(0)
    hra                 Float    @default(0)   // House Rent Allowance
    conveyance          Float    @default(0)
    medicalAllowance    Float    @default(0)
    specialAllowance    Float    @default(0)
    bonus               Float    @default(0)
    incentive           Float    @default(0)
    incomeTax           Float    @default(0)
    providentFund       Float    @default(0)
    esi                 Float    @default(0)
    professionalTax     Float    @default(0)
    otherDeductions     Float    @default(0)
    effectiveFrom       DateTime @default(now())
    createdAt           DateTime @default(now())
    updatedAt           DateTime @updatedAt
  }

  model Payslip {
    id                  String        @id @default(cuid())
    userId              String
    user                User          @relation(fields: [userId], references: [id])
    employeeId          String        // e.g. EMP001
    month               Int           // 1-12
    year                Int
    payPeriod           String        // e.g. "June 2026"
    payDate             DateTime      // date payslip was generated/published

    // Employee snapshot at time of payslip generation
    employeeName        String
    designation         String
    department          String

    // Attendance data for the month
    totalDays           Int           // total calendar days in month
    workingDays         Int           // working days (Mon-Sat, excluding Sundays)
    paidDays            Int           // days actually paid
    lopDays             Float         // Loss of Pay days
    earnedLeaveUsed     Float         // earned leaves consumed this month
    earnedLeaveBalance  Float         // remaining earned leave after this month

    // Earnings (snapshot)
    basic               Float
    hra                 Float
    conveyance          Float
    medicalAllowance    Float
    specialAllowance    Float
    bonus               Float
    incentive           Float
    grossEarnings       Float

    // Deductions (snapshot)
    incomeTax           Float
    providentFund       Float
    esi                 Float
    professionalTax     Float
    otherDeductions     Float
    lopDeduction        Float         // calculated: (basic/workingDays) * lopDays
    totalDeductions     Float

    // Net
    totalNetPay         Float
    amountInWords       String

    status              PayslipStatus @default(DRAFT)
    publishedAt         DateTime?

    createdAt           DateTime @default(now())
    updatedAt           DateTime @updatedAt

    @@unique([userId, month, year])
  }

  model LeaveBalance {
    id              String   @id @default(cuid())
    userId          String
    user            User     @relation(fields: [userId], references: [id])
    year            Int
    earnedLeave     Float    @default(0)   // accumulated earned leaves
    usedEarnedLeave Float    @default(0)   // used earned leaves
    lopDays         Float    @default(0)   // total LOP days this year
    createdAt       DateTime @default(now())
    updatedAt       DateTime @updatedAt

    @@unique([userId, year])
  }

  enum PayslipStatus {
    DRAFT       // generated but not published to employee
    PUBLISHED   // visible to employee
    VOID        // cancelled/corrected
  }

Run: pnpm dlx prisma migrate dev --name payroll_payslip_system

---

TASK 2 — Payroll calculation utilities (src/lib/payroll.ts):

  import { getDaysInMonth, getDay, startOfMonth, endOfMonth, eachDayOfInterval } from 'date-fns'

  // Get total calendar days in a month
  export function getTotalDaysInMonth(month: number, year: number): number {
    return getDaysInMonth(new Date(year, month - 1))
  }

  // Get working days in a month (Mon-Sat only, Sundays excluded)
  // month: 1-12
  export function getWorkingDaysInMonth(month: number, year: number): number {
    const start = startOfMonth(new Date(year, month - 1))
    const end = endOfMonth(new Date(year, month - 1))
    const allDays = eachDayOfInterval({ start, end })
    // getDay() returns 0=Sunday, 1=Monday...6=Saturday
    // Working days: Monday(1) to Saturday(6) — exclude Sunday(0) only
    return allDays.filter(day => getDay(day) !== 0).length
  }

  // Calculate how many Sundays in a month (these are always holidays)
  export function getSundaysInMonth(month: number, year: number): number {
    const total = getTotalDaysInMonth(month, year)
    const working = getWorkingDaysInMonth(month, year)
    return total - working
  }

  // Calculate LOP days for an employee in a given month
  // leaveTaken: total approved leave days taken in the month
  // earnedLeaveAvailable: earned leave balance at start of month
  export function calculateLOP(leaveTaken: number, earnedLeaveAvailable: number): {
    earnedLeaveUsed: number
    lopDays: number
  } {
    if (leaveTaken <= 0) return { earnedLeaveUsed: 0, lopDays: 0 }
    
    const earnedLeaveUsed = Math.min(leaveTaken, earnedLeaveAvailable)
    const lopDays = Math.max(0, leaveTaken - earnedLeaveUsed)
    
    return { earnedLeaveUsed, lopDays }
  }

  // Calculate paid days
  // workingDays: Mon-Sat count for the month
  // lopDays: days without pay
  export function calculatePaidDays(workingDays: number, lopDays: number): number {
    return Math.max(0, workingDays - lopDays)
  }

  // Calculate per-day salary based on working days in month
  export function calculatePerDaySalary(basicSalary: number, workingDays: number): number {
    return basicSalary / workingDays
  }

  // Calculate LOP deduction amount
  export function calculateLOPDeduction(basicSalary: number, workingDays: number, lopDays: number): number {
    const perDay = calculatePerDaySalary(basicSalary, workingDays)
    return parseFloat((perDay * lopDays).toFixed(2))
  }

  // Calculate pro-rated salary component based on paid days
  export function calculateProratedAmount(amount: number, workingDays: number, paidDays: number): number {
    if (workingDays === 0) return 0
    return parseFloat(((amount / workingDays) * paidDays).toFixed(2))
  }

  // Convert number to Indian currency words
  export function numberToWords(amount: number): string {
    const ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
      'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen']
    const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety']

    function convertHundreds(n: number): string {
      if (n === 0) return ''
      if (n < 20) return ones[n] + ' '
      if (n < 100) return tens[Math.floor(n / 10)] + (n % 10 ? ' ' + ones[n % 10] : '') + ' '
      return ones[Math.floor(n / 100)] + ' Hundred ' + convertHundreds(n % 100)
    }

    if (amount === 0) return 'Zero'
    const rupees = Math.floor(amount)
    const paise = Math.round((amount - rupees) * 100)

    let result = ''
    if (rupees >= 10000000) {
      result += convertHundreds(Math.floor(rupees / 10000000)) + 'Crore '
      result += convertHundreds(Math.floor((rupees % 10000000) / 100000))
    } else if (rupees >= 100000) {
      result += convertHundreds(Math.floor(rupees / 100000)) + 'Lakh '
      result += convertHundreds(Math.floor((rupees % 100000) / 1000)) + (Math.floor((rupees % 100000) / 1000) ? 'Thousand ' : '')
      result += convertHundreds(rupees % 1000)
    } else if (rupees >= 1000) {
      result += convertHundreds(Math.floor(rupees / 1000)) + 'Thousand '
      result += convertHundreds(rupees % 1000)
    } else {
      result += convertHundreds(rupees)
    }

    let words = 'Indian Rupee ' + result.trim()
    if (paise > 0) words += ' and ' + convertHundreds(paise).trim() + ' Paise'
    words += ' Only'
    return words
  }

  // Full payroll calculation for one employee for one month
  export function calculatePayroll(params: {
    salary: EmployeeSalaryConfig
    workingDays: number          // Mon-Sat count for the month
    leaveTakenDays: number       // total approved leave days in month
    earnedLeaveBalance: number   // EL available at start of month
  }): PayrollResult {
    const { salary, workingDays, leaveTakenDays, earnedLeaveBalance } = params

    const { earnedLeaveUsed, lopDays } = calculateLOP(leaveTakenDays, earnedLeaveBalance)
    const paidDays = calculatePaidDays(workingDays, lopDays)
    const lopDeduction = calculateLOPDeduction(salary.basic, workingDays, lopDays)

    // Pro-rate all earnings based on paid days
    const proRate = (amount: number) => calculateProratedAmount(amount, workingDays, paidDays)

    const earnings = {
      basic:            proRate(salary.basic),
      hra:              proRate(salary.hra),
      conveyance:       proRate(salary.conveyance),
      medicalAllowance: proRate(salary.medicalAllowance),
      specialAllowance: proRate(salary.specialAllowance),
      bonus:            salary.bonus,      // bonus is not pro-rated
      incentive:        salary.incentive,  // incentive is not pro-rated
    }

    const grossEarnings = Object.values(earnings).reduce((a, b) => a + b, 0)

    const deductions = {
      incomeTax:        salary.incomeTax,
      providentFund:    salary.providentFund,
      esi:              salary.esi,
      professionalTax:  salary.professionalTax,
      otherDeductions:  salary.otherDeductions,
      lopDeduction,
    }

    const totalDeductions = Object.values(deductions).reduce((a, b) => a + b, 0)
    const totalNetPay = parseFloat((grossEarnings - totalDeductions).toFixed(2))

    return {
      workingDays,
      paidDays,
      lopDays,
      earnedLeaveUsed,
      earnedLeaveBalance: Math.max(0, earnedLeaveBalance - earnedLeaveUsed),
      ...earnings,
      grossEarnings: parseFloat(grossEarnings.toFixed(2)),
      ...deductions,
      totalDeductions: parseFloat(totalDeductions.toFixed(2)),
      totalNetPay,
      amountInWords: numberToWords(totalNetPay),
    }
  }

---

TASK 3 — API Routes

POST /api/admin/payroll/calculate
ADMIN only. Calculate payroll for one or all employees for a given month/year.
Body: { month: number, year: number, employeeId?: string (optional, if omitted = all employees) }

  Logic for each employee:
  1. Get employee salary config from EmployeeSalary table.
     If no salary config: skip employee, add to errors array.
  2. Get month/year working days: getWorkingDaysInMonth(month, year)
  3. Get approved leaves taken in this month:
     Query Leave table: where userId=emp.id, status='APPROVED',
     fromDate/toDate overlaps with the month.
     Count only working days within the leave range (exclude Sundays from leave day count).
  4. Get earned leave balance:
     Query LeaveBalance for this user+year. earnedLeaveBalance = earnedLeave - usedEarnedLeave.
  5. Run calculatePayroll() with above params.
  6. Upsert Payslip record (status: DRAFT).
     If payslip already exists for this user+month+year: update it (recalculate).
  7. Return summary: { calculated: number, errors: string[], payslips: PayslipSummary[] }

POST /api/admin/payroll/publish
ADMIN only. Publish payslips so employees can see them.
Body: { month: number, year: number, employeeIds?: string[] }
  Update payslips status = PUBLISHED, publishedAt = now()
  Send email notification to each employee: "Your payslip for [month year] is now available."

GET /api/payslips
Current user's published payslips. Ordered by year DESC, month DESC.
Returns: list of { id, month, year, payPeriod, totalNetPay, status, publishedAt }

GET /api/payslips/[id]
Full payslip detail. Employee can only fetch their own. ADMIN can fetch any.

POST /api/admin/payroll/earned-leave-credit
ADMIN only (or run as cron on 1st of each month).
Credits 1 earned leave to every active employee for the current month.
  For each active employee:
    Upsert LeaveBalance for current year.
    Increment earnedLeave by 1.
    Log: "Credited 1 EL to [name] for [month year]"

GET /api/admin/payroll/salary/[employeeId]
GET and PATCH salary configuration for an employee. ADMIN only.

PATCH /api/admin/payroll/salary/[employeeId]
Update salary config. Creates new EmployeeSalary record with effectiveFrom=today.
Body: all salary fields from EmployeeSalary model.

GET /api/admin/payroll/summary/[month]/[year]
ADMIN only. Returns all employees' payroll summary for a month:
{ employeeId, name, workingDays, paidDays, lopDays, grossEarnings, totalDeductions, netPay, status }

---

TASK 4 — Payslip PDF Generation (matching the attached PDF exactly)

Install: pnpm add @react-pdf/renderer

Create src/lib/payslip/PayslipPDF.tsx:
This generates a PDF that matches the attached Befhue payslip design EXACTLY.

Colors from the PDF:
  Primary text:     #404040 (dark gray, not black)
  Label text:       #888888 (medium gray)
  Section headers:  #555555
  Table borders:    #E0E0E0 (light gray)
  Net pay box bg:   #F5F5F5 (light gray box)
  Net pay amount:   #2C2C2C (very dark, bold)
  Amount in words:  #2C2C2C bold
  Footer text:      #999999 (muted)
  Accent (logo):    #E8192C (red, Befhue brand — use company logo color or indigo #4F46E5)
  Background:       #FFFFFF

PDF Layout (A4, matching PDF structure top to bottom):

── HEADER SECTION ──
Left: Company logo (if uploaded) + Company name (bold, 22px) below logo.
      Company address (10px, gray, line wrapped).
Right: "Payslip For the Month" (10px, gray, right-aligned) + "June 2026" (18px, bold, right-aligned, dark).
Horizontal divider line (#E0E0E0, 1px) below header.

── EMPLOYEE SUMMARY SECTION ──
Two-column layout:

Left column (label: value pairs, 12px):
  "EMPLOYEE SUMMARY" header (9px, uppercase, bold, gray, letter-spaced)
  Employee Name  :  [name bold]
  Employee ID    :  [EMP001 bold]
  Pay Period     :  [June 2026 bold]
  Pay Date       :  [18/06/2026 bold]

Right column (highlighted box — light gray bg #F5F5F5, rounded, padded):
  "Rs.[amount]" — large, bold, 24px, dark (#2C2C2C)
  "Total Net Pay" — small, 10px, gray below the amount
  Thin horizontal line
  "Paid Days  :  [26]" — 11px
  "LOP Days   :  [0]"  — 11px

── EARNINGS & DEDUCTIONS TABLE ──
Two-column table side by side (split 50/50):

Left table — EARNINGS:
  Header row: "EARNINGS" | "AMOUNT" (9px, uppercase, bold, gray bg #F5F5F5, 1px border)
  Rows (12px, alternating white bg, thin bottom border #E8E8E8):
    Basic                 Rs.20,000.00
    House Rent Allowance  Rs.0.00
    Conveyance            Rs.0.00
    Medical Allowance     Rs.0.00
    Special Allowance     Rs.0.00
    Bonus                 Rs.0.00
    Incentive             Rs.0.00
  Footer row: "Gross Earnings" (bold) | "Rs.20,000.00" (bold) — slightly darker bg #F0F0F0

Right table — DEDUCTIONS:
  Header row: "DEDUCTIONS" | "AMOUNT" (same style)
  Rows:
    Income Tax            Rs.0.00
    Provident Fund        Rs.0.00
    ESI                   Rs.0.00
    Professional Tax      Rs.0.00
    Other Deductions      Rs.0.00
    LOP Deduction         Rs.[calculated]
  Footer row: "Total Deductions" (bold) | "Rs.[total]" (bold)

── NET PAYABLE BOX ──
Full-width box (light border, slightly gray bg):
Left: "TOTAL NET PAYABLE" (10px, bold, uppercase) + "Gross Earnings - Total Deductions" (9px, gray below)
Right: "Rs.[amount]" (18px, bold, dark #2C2C2C)

── AMOUNT IN WORDS ──
"Amount In Words : " (label, gray) + "Indian Rupee Twenty Thousand Only" (bold, dark)
Thin divider below.

── FOOTER ──
Center: "-- This is a system-generated document. --" (9px, gray, italic)
Below: "Powered by [Company Name] Payroll  ·  Simplify payroll and compliance." (9px, gray)

Format all amounts as: Rs.[amount with 2 decimals and comma formatting]
Example: Rs.20,000.00  Rs.1,50,000.00 (Indian number format)

Indian number formatting function:
  export function formatIndianCurrency(amount: number): string {
    const formatted = new Intl.NumberFormat('en-IN', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(amount)
    return `Rs.${formatted}`
  }

Create src/lib/payslip/generatePayslipPDF.ts:
  import { pdf } from '@react-pdf/renderer'
  import { PayslipPDF } from './PayslipPDF'

  export async function generatePayslipBlob(payslip: Payslip, company: CompanySettings): Promise<Blob> {
    const element = <PayslipPDF payslip={payslip} company={company} />
    return await pdf(element).toBlob()
  }

API route GET /api/payslips/[id]/download:
  Fetch payslip. Check ownership (employee = own only, ADMIN = any).
  Generate PDF blob using generatePayslipBlob().
  Return as PDF file response:
    return new Response(blob, {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="payslip_${payslip.employeeId}_${payslip.month}_${payslip.year}.pdf"`,
      }
    })

---

TASK 5 — Salary Calculation Summary Modal

This is the "Calculate Salary" feature — shows breakdown before generating payslip.

Create src/components/payroll/SalaryCalculationModal.tsx:
ADMIN triggers this. Shows detailed calculation for an employee for a selected month.

Modal header: "Salary Calculation — [Employee Name] — [Month Year]"

Section 1 — Attendance Summary (info cards row):
  Total Days in Month: [28/30/31]
  Sundays (Holidays): [4/5]
  Working Days (Mon-Sat): [calculated]
  Leaves Taken: [N days]
  Earned Leave Available: [N days]
  Earned Leave Used: [N days]
  LOP Days: [N days] (red if > 0)
  Paid Days: [N days]

Section 2 — Calculation Breakdown (two column):
  Earnings column: each component with its pro-rated value
  Deductions column: each deduction with value
  LOP Deduction row highlighted in red if lopDays > 0:
    "LOP Deduction: Rs.[amount]"
    Sub-text: "(Rs.[basic]/[workingDays] days × [lopDays] LOP days)"
    Example: "(Rs.20,000 ÷ 26 days × 3 LOP days = Rs.2,307.69)"

Section 3 — Net Pay summary box:
  Gross Earnings: Rs.[amount]
  Total Deductions: Rs.[amount] (red)
  Net Pay: Rs.[amount] (large, green, bold)
  Amount in words below.

Footer buttons:
  "Recalculate" (ghost) | "Save as Draft" (outline) | "Generate & Publish Payslip" (primary indigo)

---

TASK 6 — Payroll Admin Page (src/app/(portal)/payroll/page.tsx)

Add "Payroll" to sidebar under ADMIN ONLY section (IndianRupee icon from lucide-react).
ADMIN only route. Redirect EMPLOYEE to /dashboard.

Page layout: two tabs — "Run Payroll" | "Payslip History"

── RUN PAYROLL TAB ──

Top controls row:
  Month selector (Select: Jan–Dec, default current month)
  Year selector (Select: 2024–2030, default current year)
  "Calculate All" primary button
  "Publish All" secondary button (disabled until all are calculated)

Employee payroll table:
Columns: Employee | Designation | Working Days | Leaves Taken | EL Used | LOP Days | Paid Days | Gross | Deductions | Net Pay | Status | Actions

Each row:
  Status badge: "Not Calculated" (gray) | "Draft" (amber) | "Published" (green)
  Actions:
    - "Calculate" button (blue outline) → opens SalaryCalculationModal for that employee
    - "View Payslip" button (ghost) → opens payslip preview (only if Draft or Published)
    - "Publish" button (green outline) → publishes individual payslip
    - "Download PDF" button (ghost, Download icon) → downloads PDF

Summary strip above table:
  Total Employees | Total Gross | Total Deductions | Total Net Pay | Published Count

── PAYSLIP HISTORY TAB ──

Filter bar: Month | Year | Employee search | Status filter

Table: Employee | Pay Period | Gross | Net Pay | LOP Days | Status | Published Date | Actions (View, Download, Void)

"Void" action: ADMIN only. Opens confirm dialog. Sets status=VOID with reason.

---

TASK 7 — Employee Payslips Page (src/app/(portal)/payslips/page.tsx)

Add "My Payslips" to sidebar under ATTENDANCE section (FileText icon).
All employees can access their own payslips.

Page layout:

Top: "My Payslips" heading + subtitle "Download your monthly salary statements."

Payslip cards grid (2 columns desktop, 1 column mobile):
Each card (white, border, rounded-xl, p-5):
  Top row: calendar icon + "June 2026" (month-year, semibold 16px) + status badge (Published=green, Draft=amber — employees only see Published)
  Middle: 
    "Net Pay" label (muted, 12px)
    "Rs.20,000.00" (24px, semibold, dark)
  Bottom row:
    Left: "Paid Days: 26 | LOP: 0" (muted, 12px)
    Right: "Download PDF" button (indigo outline, Download icon, 32px height)
    
  If no payslip for recent months: ghost card with dashed border:
    "Payslip not yet generated" (muted, centered) + "Contact HR" subtext.

On "Download PDF" click:
  Fetch GET /api/payslips/[id]/download
  Trigger browser download: 
    const blob = await res.blob()
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `payslip_${month}_${year}.pdf`
    a.click()
    URL.revokeObjectURL(url)

Show last 12 months of payslips. "Load more" button for older ones.

Empty state (no payslips yet):
  FileText icon (gray, 40px) + "No payslips yet" + "Your payslips will appear here once HR publishes them." (muted)

---

TASK 8 — Salary Configuration (inside Employee Profile, ADMIN only)

In src/app/(portal)/hr/[employeeId]/page.tsx:
Add a new tab "Salary" — visible to ADMIN only (hidden from employee viewing their own profile and others).

Tab content: Salary configuration form.

Section header: "Salary Configuration" + "Effective from: [date]" (muted)

Two column form:

EARNINGS section:
  Basic Salary (input, required, number, Rs. prefix)
  House Rent Allowance (input, number)
  Conveyance (input, number)
  Medical Allowance (input, number)
  Special Allowance (input, number)
  Bonus (input, number)
  Incentive (input, number)
  
  Live total: "Gross CTC: Rs.[sum of all above]" (indigo, bold, updates as you type)

DEDUCTIONS section:
  Income Tax (input, number)
  Provident Fund (input, number)
  ESI (input, number)
  Professional Tax (input, number)
  Other Deductions (input, number)
  
  Live total: "Total Deductions: Rs.[sum]" (red, updates as you type)

Net Salary preview:
  Full-width box (gray bg, p-4):
  "Estimated Net Salary (without LOP): Rs.[gross - deductions]" (large, green, bold)
  "Note: Actual net pay varies based on LOP days each month." (muted, 12px)

Save button: "Save Salary Configuration"
On save: PATCH /api/admin/payroll/salary/[employeeId]
Success toast: "Salary configuration saved. Will reflect from next payroll run."

Salary history (below form):
"Previous Configurations" — table: Effective From | Basic | Gross CTC | Changed By
Shows history of salary changes. Useful for audit.

---

TASK 9 — Earned Leave Auto-Credit

Create src/lib/payroll/creditEarnedLeave.ts:
  export async function creditMonthlyEarnedLeave(): Promise<void> {
    const now = new Date()
    const month = now.getMonth() + 1
    const year = now.getFullYear()
    
    const activeEmployees = await prisma.user.findMany({
      where: { isActive: true },
      select: { id: true, name: true, email: true }
    })

    for (const emp of activeEmployees) {
      await prisma.leaveBalance.upsert({
        where: { userId_year: { userId: emp.id, year } },
        create: { userId: emp.id, year, earnedLeave: 1, usedEarnedLeave: 0, lopDays: 0 },
        update: { earnedLeave: { increment: 1 } }
      })
      console.log(`Credited 1 EL to ${emp.name} for ${month}/${year}`)
    }
  }

Create API route POST /api/admin/payroll/credit-earned-leave:
  ADMIN only. Manually trigger earned leave credit for the current month.
  Calls creditMonthlyEarnedLeave().
  Returns { credited: number, message: string }

Add a button in the Payroll admin page:
  "Credit Monthly EL" button (ghost, CalendarPlus icon):
    Confirm dialog: "Credit 1 earned leave to all [N] active employees for [Month Year]?"
    On confirm: POST /api/admin/payroll/credit-earned-leave → success toast "1 EL credited to [N] employees."

---

TASK 10 — Leave balance integration with attendance

Update Leave approval flow (PATCH /api/approvals/leaves/[id]/approve):
After approving a leave, update LeaveBalance:
  1. Count working days in the leave period (Mon-Sat only, exclude Sundays).
     Do NOT count Sundays as leave days since they are already holidays.
  2. Get current earned leave balance for the employee.
  3. Calculate LOP: if leaveDays > earnedLeaveBalance → some days are LOP.
  4. Update LeaveBalance:
     usedEarnedLeave += earnedLeaveUsed
     lopDays += lopDays
  5. Update the Leave record with: lopDays field (add to Leave model if not exists).

Leave day counting function (add to src/lib/payroll.ts):
  export function countWorkingDaysInRange(fromDate: Date, toDate: Date): number {
    const days = eachDayOfInterval({ start: fromDate, end: toDate })
    // Only count Mon(1)-Sat(6), skip Sun(0)
    return days.filter(d => getDay(d) !== 0).length
  }

Update Leave model in Prisma:
  model Leave {
    ...existing fields...
    workingDaysCount  Float?   // working days (Mon-Sat) in leave period
    earnedLeaveUsed   Float?   // EL consumed from this leave
    lopDays           Float?   // LOP days from this leave
  }

Run: pnpm dlx prisma migrate dev --name leave_payroll_fields

---

TASK 11 — Salary Calculation Button in Attendance page

In src/app/(portal)/attendance/page.tsx (ADMIN view / when ADMIN views any employee):
Add a "Calculate Salary" button at the top right of the attendance page (ADMIN only, visible when viewing any employee's attendance).

This button:
  Opens SalaryCalculationModal pre-filled with:
    Current month and year
    The viewed employee's data
    Leaves taken this month (fetched from DB)
    Earned leave balance

The modal shows full breakdown and allows ADMIN to generate payslip from there.

---

TASK 12 — Sidebar & Navigation updates

In src/components/layout/Sidebar.tsx:

Add under ATTENDANCE group (for all employees):
  FileText icon + "My Payslips" → /payslips

Add under ADMIN ONLY group:
  IndianRupee icon + "Payroll" → /payroll

---

TASK 13 — Company settings for payroll

In Settings → Company Settings tab (ADMIN):
Add a "Payroll Settings" section:

  Company Name for payslip: [input] (shown in payslip header)
  Company Address: [textarea] (shown in payslip header)
  Company Logo: [file upload] (shown in payslip header — use existing AvatarUpload pattern)
  
  Working Days: [display only — "Monday to Saturday" — hardcoded per business rule]
  Holiday: [display only — "Sunday" — hardcoded per business rule]
  
  Earned Leave Policy:
    "1 earned leave credited per month per employee" [display, non-editable]
  
  Payslip Footer Text: [input] "Powered by [Company Name] Payroll"
  
Save: PATCH /api/admin/settings/company

Store company settings in a CompanySettings table or in a JSON config file.
Use these settings when generating PDF.

---

TASK 14 — Seed data for payroll

In prisma/seed.ts add:

For each seeded employee:
  Create EmployeeSalary record:
    basic: between 15000-80000 (vary by designation)
    hra: basic * 0.4 (typical HRA)
    conveyance: 1600 (standard)
    medicalAllowance: 1250 (standard)
    specialAllowance: basic * 0.1
    bonus: 0, incentive: 0
    incomeTax: 0, providentFund: 0, esi: 0, professionalTax: 200 (standard Tamil Nadu PT)
    otherDeductions: 0

  Create LeaveBalance for current year:
    earnedLeave: 6 (credited for 6 months Jan-June)
    usedEarnedLeave: 0
    lopDays: 0

  Create 2-3 published Payslip records for past months (April, May 2026) for demo.

---

TASK 15 — Final checks

Verify these business rules are correctly implemented:
  [ ] Saturday is a WORKING day — getWorkingDaysInMonth counts Mon-Sat.
  [ ] Sunday is the ONLY holiday — getDay() !== 0 filter is correct.
  [ ] Leave taken on Sunday does NOT count as a leave day — countWorkingDaysInRange skips Sundays.
  [ ] 1 earned leave credited per month — creditMonthlyEarnedLeave adds exactly 1.
  [ ] LOP = leave taken - earned leave available (never negative).
  [ ] LOP deduction = (basic / workingDays) * lopDays.
  [ ] Payslip amounts use Indian currency format: Rs.1,50,000.00
  [ ] Amount in words uses Indian system: Lakh, Crore (not Million, Billion).
  [ ] PDF matches attached template: same layout, same color scheme (#404040, #888, #F5F5F5, #E0E0E0).
  [ ] Employee can only see PUBLISHED payslips (not DRAFT).
  [ ] ADMIN can see and manage all payslips.
  [ ] Download triggers file save with filename: payslip_EMP001_6_2026.pdf

Run pnpm tsc --noEmit.
Run pnpm build — zero errors.
Complete Section 13 checklist from AGENT_RULES.md.