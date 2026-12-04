# Phase 1 Prompts - Deep Impression Base Infrastructure & Core Shell

This document contains precise, highly detailed developer prompts designed to build the foundational architecture of the **Deep Impression** Employee Self-Service system. These prompts guide you or an AI agent to establish the directory layout, configure data models, set up secure authentication, and implement the high-fidelity UI layout shell.

---

## 📋 System Setup & Dependencies

```markdown
Act as a Senior Full-Stack Engineer. Create a new Next.js 14 project in the current directory utilizing Next.js App Router, TypeScript (strict mode), and Tailwind CSS v3. Follow all structure guidelines outlined in `docs/AGENT_RULES.md`.

### 1. Installation Commands
Initialize the repository and install essential packages:
```bash
npx -y create-next-app@latest ./ --typescript --tailwind --eslint --app --src-dir --import-alias "@/*" --use-pnpm
pnpm add @prisma/client @tanstack/react-query zustand next-auth@5.0.0-beta.25 lucide-react framer-motion sonner @hookform/resolvers zod react-hook-form date-fns date-fns-tz
pnpm add -D prisma typescript @types/node @types/react @types/react-dom prettier eslint-config-prettier
```

### 2. File and Directory Adjustments
Configure the project structure precisely as detailed in section 3 of `docs/AGENT_RULES.md`:
- Delete default page files in `src/app` (e.g., standard layout and global boilerplate classes that do not align with our design tokens).
- Create the folders under `src/`:
  - `src/components/ui/`, `src/components/layout/`, `src/components/shared/`
  - `src/hooks/`, `src/lib/`, `src/store/`, `src/types/`
- Set up dynamic, clean configurations:
  - Add standard Prettier rules (`.prettierrc` containing single quotes, trailing commas, and tabWidth: 2).
  - Configure `tsconfig.json` to enforce strict typescript checking.
```
---

## 🐳 Docker PostgreSQL Container Setup

```markdown
Act as a Senior DevOps Engineer. Configure a production-grade, secure, containerized PostgreSQL environment using Docker Compose for local development and database isolation.

### 1. Docker Compose Configuration (`docker-compose.yml`)
Create a `docker-compose.yml` file in the root of the project featuring:
- **Image choice**: `postgres:16-alpine` (lightweight, secure, and resource-efficient).
- **Environment variables**: Use `.env` file variables to populate sensitive credentials dynamically:
  - `POSTGRES_USER`
  - `POSTGRES_PASSWORD`
  - `POSTGRES_DB`
- **Volume persistence**: Create a named volume `postgres_data` mapped to `/var/lib/postgresql/data` in the container to guarantee data persistence.
- **Port mapping**: Bind standard host port `5432` to container port `5432`.
- **Health Check standard**: Implement a robust container health check verifying standard connectivity:
  ```yaml
  healthcheck:
    test: ["CMD-SHELL", "pg_isready -U $$POSTGRES_USER -d $$POSTGRES_DB"]
    interval: 5s
    timeout: 5s
    retries: 5
  ```
- **Restart policy**: Set `restart: always` or `unless-stopped`.

### 2. Environment Template File (`.env.example`)
Define database connection properties:
```env
# Database Credentials
DB_USER=deepimpression_admin
DB_PASSWORD=CHANGE_ME_strong_password
DB_NAME=deepimpression_db
DB_HOST=localhost
DB_PORT=5432

# NextAuth Database Connection URL
DATABASE_URL="postgresql://${DB_USER}:${DB_PASSWORD}@${DB_HOST}:${DB_PORT}/${DB_NAME}?schema=public"
```

### 3. Startup Command
Launch the database environment in detached mode:
```bash
docker compose up -d
```
```

---

## 💾 Prisma Database Models Setup

```markdown
Act as a Senior Database Architect. Configure Prisma to target a PostgreSQL database instance. Write and initialize the database schema in `prisma/schema.prisma` matching the exact schema definition from Section 7 of `docs/AGENT_RULES.md`.

### 1. Prisma Schema Details
Implement the database model containing these key elements:
- **Enum Collections**: `Role` (EMPLOYEE, MANAGER, ADMIN), `LeaveType`, `LeaveStatus`, `AttendanceType`, `TaskStatus`, `Priority`.
- **User Model**: Include attributes like `email` (unique), `name`, `role` (default: EMPLOYEE), self-referencing relationship fields `managerId` and `manager` to trace standard reporting lines, and relational arrays for Attendance, Leaves, and Tasks.
- **Attendance Model**: Include unique IDs, mapping field `userId`, daily calendar tracker `date` (with `@db.Date`), `clockIn` and `clockOut` (DateTime), type, ipAddress, and location.
- **Leave Model**: Target dates, days calculations (Float), status tags, and reference fields `approvedBy` / `rejectedBy`.
- **Task Model**: Track tasks, priority weights, associations to projects, assignments, and nested subtasks relationships.

### 2. Generate and Verify
- Implement a Prisma client singleton helper at `src/lib/prisma.ts` to ensure connections do not leak during Next.js live reloads.
- Run migrations:
```bash
npx prisma init
# Replace schema with the spec in section 7
npx prisma generate
```
```

---

## 🔐 NextAuth.js v5 Configuration

```markdown
Act as a Senior Security Engineer. Establish robust authentication using NextAuth.js (v5) in a Next.js App Router context. You must ensure that roles (`EMPLOYEE`, `MANAGER`, `ADMIN`) are correctly handled in types and token sessions.

### 1. File Implementation
- **Type Declarations (`src/types/auth.d.ts`)**: Override standard session interfaces to incorporate standard User object details (`id`, `role`, `department`, `designation`, `avatarUrl`, `managerId`).
- **Configuration Core (`src/lib/auth.ts`)**:
  - Implement dynamic fallback credentials authentication using Zod verification to match custom user log-ins securely (encrypt passwords using `bcryptjs` if credentials log-in is requested, or provide a secure mocking framework for development).
  - Configure Google OAuth Provider.
  - Implement custom `callbacks`:
    - `jwt`: Attach database columns (role, designaton, manager details) directly to the Web Token structure.
    - `session`: Map properties from the verified JWT back into the active client Session block.
- **Middleware Handler (`src/middleware.ts`)**: Secure all standard routes under the project except `/login`, `/api/auth`, and static public assets. Direct non-authenticated browser queries back to `/login` smoothly.
- **API Setup Route (`src/app/api/auth/[...nextauth]/route.ts`)**: Export GET and POST handlers matching NextAuth initializations.
```

---

## 🎨 Global Styling & Brand Theme Setup

```markdown
Act as a Senior UX/UI Developer. Configure the foundational styles, design tokens, and CSS parameters matching the premium aesthetic of `design.html`.

### 1. Tailwind Config File (`tailwind.config.ts`)
Update the Tailwind custom config file to integrate:
- Custom theme extension including the colors specified in section 4.1 of `docs/AGENT_RULES.md`:
  - `brand` (#4F46E5, hover: #4338CA, light: #EEF2FF, muted: #818CF8)
  - `sidebar` (bg: #0F172A, text: #CBD5E1, active: #4F46E5, hover: #1E293B)
  - `status` (present: #16A34A, absent: #DC2626, WFH: #D97706, leave: #7C3AED, holiday: #0891B2)
  - `priority` (p0: #DC2626, p1: #D97706, p2: #2563EB, p3: #6B7280)
- Inter font integration configuration.

### 2. CSS Architecture (`src/app/globals.css`)
- Embed `@tailwind base;`, `@tailwind components;`, and `@tailwind utilities;`.
- Map modern CSS custom properties under `:root` and `.dark` corresponding to the Tailwind theme color definitions.
- Write standard visual helpers like `.glass-card` (backdrop filter with transparent backgrounds), subtle custom scrollbar behaviors, and smooth transitions on active interactive nodes (`transition-all duration-150 active:scale-[0.98]`).
```

---

## 📐 Responsive UI Shell Layout (Zustand + Core Layout)

```markdown
Act as a Senior UI/UX Engineer. Create a high-fidelity, highly interactive responsive workspace shell utilizing Tailwind CSS, Lucide icons, Framer Motion, and Zustand for state storage. Make sure the visual layout perfectly matches the slate/indigo styling from `design.html`.

### 1. Client State Store (`src/store/useUIStore.ts`)
Set up a lightweight Zustand store tracking:
- `sidebarCollapsed` (boolean)
- `toggleSidebar` action
- `mobileMenuOpen` (boolean)
- `setMobileMenuOpen` action

### 2. Main Layout Components
- **Sidebar Component (`src/components/layout/Sidebar.tsx`)**:
  - Render with custom color backgrounds (`bg-sidebar-bg` / #0F172A).
  - Support transitions: wide `w-60` for standard desktops, and visual icon-only `w-16` when collapsed.
  - Implement active states: apply indigo highlighting (`bg-sidebar-active` and border-l-4) for matching active browser paths.
  - Responsive values: hide below standard breakpoints (`lg`) and show a toggleable drawer on smaller viewport scales.
- **TopHeader Component (`src/components/layout/TopHeader.tsx`)**:
  - Position fixed next to the navigation layout, maintaining background blur styling.
  - Features: search placeholder container, notification badges popover, and current user identity blocks (displaying user initials or photo avatars).
- **Portal Shell Layout (`src/app/(portal)/layout.tsx`)**:
  - Incorporate user session provider checking, structure the grid layout housing the Sidebar and Header elements, and nest dynamic content pages within a clean Framer Motion fade-in transition container.
```
