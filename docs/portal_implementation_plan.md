# Deep Impression - Full Implementation Plan

This document outlines the multi-phase implementation roadmap to build the premium, high-fidelity Employee Self-Service Portal (**Deep Impression**). The architecture and design are meticulously aligned with the visual reference in [design.html](file:///d:/Deep Impression/docs/design.html) and compliance rules in [AGENT_RULES.md](file:///d:/Deep Impression/docs/AGENT_RULES.md).

---

## 🛠️ Architecture & Tech Stack

### Frontend Architecture
- **Framework**: Next.js 14 (App Router) with full TypeScript (strict mode).
- **Styling**: Tailwind CSS v3 with dynamic CSS variables for theme switching (light/dark mode).
- **Component Library**: Headless primitives using **shadcn/ui** styled with custom design tokens.
- **State Management**: **Zustand** for transient client states (sidebar state, notifications badge).
- **Data Fetching**: **TanStack Query v5** (React Query) for server caching, automatic stale state validation (`staleTime: 5 mins`), and optimistic updates.
- **Animations**: **Framer Motion** for premium micro-interactions, page transitions, and smooth slide-overs.

### Backend & Infrastructure
- **Runtime**: Node.js 20 LTS.
- **Database ORM**: **Prisma** targeting a robust **PostgreSQL** instance running in a **Docker container** (for development/production).
- **Authentication**: **NextAuth.js v5** (supporting Google SSO and secure custom credentials fallback).
- **File Storage**: **Supabase Storage** (or local MinIO/S3 compatible storage container) for secure document vaults, payroll files, and profile avatars (max 5MB, strictly validated MIME types).
- **Emails**: **Resend** integration for automated transactional mailings (leave notifications, approval alerts, task assignments).

---

## 📈 Multi-Phase Implementation Roadmap

```mermaid
graph TD
    P1[Phase 1: Setup & Core Shell] --> P2[Phase 2: Attendance & Leave]
    P2 --> P3[Phase 3: Task Boards & Kanban]
    P3 --> P4[Phase 4: HR, Profiles & Vault]
```

### Phase 1: Infrastructure, Auth & Core Shell (Current Phase)
- **Objective**: Establish the foundation, database models, environment variables, security rules, and build the premium workspace layout.
- **Deliverables**:
  - Global Next.js project configuration (strict TypeScript, Tailwind configs, and self-hosted Inter fonts).
  - Database provisioning: Local PostgreSQL server running in a secure, containerized Docker environment with persistence.
  - Database schemas (Prisma mapping to the Docker PostgreSQL instance).
  - NextAuth.js v5 authorization framework (Roles: `EMPLOYEE`, `MANAGER`, `ADMIN`).
  - Core Shell Layout: responsive `Sidebar` (collapsible, dark-slate visual), `TopHeader` (search bar, user profile, notifications popover), and theme toggle.
- **Prompts**: Refer to the step-by-step instructions in [phase_1_prompts.md](file:///d:/Deep Impression/docs/phase_1_prompts.md).

### Phase 2: Attendance Tracker & Leave Approvals
- **Objective**: Implement time-tracking and administrative leave request management.
- **Key Features**:
  - **Employee Attendance Page**: Glassmorphism clock-in/out metric cards with real-time timers (UTC backend timezone storage and automatic user-timezone offset rendering).
  - **Presence Calendar**: Custom-drawn monthly calendar with status-colored indicator dots mapping attendance records.
  - **Leave Panel**: Leave balance badges (Earned, Casual, Sick, etc.) and validation forms handled via Zod.
  - **Approvals Panel**: Role-guarded admin page where managers review and action pending requests with email triggers via Resend.

### Phase 3: Kanban Task Board
- **Objective**: Build a high-performance workspace task management system.
- **Key Features**:
  - **Kanban Board**: Drag-and-drop board powered by `@dnd-kit/core` with columns mapping task stages.
  - **Optimistic State Updates**: Custom Zustand/Query state logic that moves cards instantly and rolls back with an error toast if the backend API fails.
  - **Details Sidebar**: Next.js intercepting route to slide out a panel (`/tasks/[taskId]`) housing rich-text comments (Tiptap) and subtasks.

### Phase 4: Employee Profiles & Document Vault
- **Objective**: Complete the employee directory, individual profiles, and secure document storage.
- **Key Features**:
  - **HR Directory**: Searchable, debounced directory table of all active/inactive company profiles.
  - **Dynamic Tab Profiles**: Lazy-loaded profile metrics displaying personal, task, and attendance statistics.
  - **Document Vault**: Secure drag-and-drop file uploaders checking file hashes and sizes before pushing to private Supabase storage buckets.

---

## 🎨 Premium Visual Standards Checklist
Ensure the following styles from the design guidelines are implemented in every component:
- **No pure `font-bold` (700)**: Use `font-semibold (600)` as the maximum weight for clean typography.
- ** Harmonious Palette**: Use exact Tailwind configuration variables (such as `#4F46E5` for brand, `#0F172A` for sidebar background, and `#16A34A` for presence).
- **Responsive States**: Define viewport transitions strictly (e.g. collapsed sidebars for intermediate viewports, side navigation hidden on mobile with a functional bottom tab navigation bar).
- **Performance**: Enforce skeleton structures for loaders (`SkeletonCard`, `SkeletonTable`) instead of basic spinners or empty flashes.
