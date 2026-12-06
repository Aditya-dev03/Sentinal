# Sentinel AI — UI/UX Redesign Plan (`UI_REDESIGN_PLAN.md`)

## 1. Audit of Current Frontend
- **Visual Monotony**: Current pages rely on flat `#0F172A` / `#111827` cards with repetitive blue (`#3B82F6`) accents across buttons, badges, charts, and links.
- **Navigation**: Sidebar is fixed-width (`w-64`), ungrouped, non-collapsible, and lacks live backend/provider health indicators and contextual page breadcrumbs.
- **Live Voice Monitor (`/live`)**: Functional split-screen, but lacks the flagship visual identity (animated AI Voice Orb, Web Audio API `AnalyserNode` mic waveform, progressive verification timeline, and prominent rose-tinted Action Intercepted card).
- **Reusable Primitives**: Metric cards, badges, skeletons, empty/error states, and page headers are duplicated across 9 page files.

## 2. Target Design System (`sentinel.`)
- **Surfaces**: `#080C14` primary canvas, `#0B101B` sidebar, `#111827` cards, `#1E293B` elevated surfaces, `#192334` hover, `#263244` hairline borders.
- **Semantic Palette**: `#2DD4BF` brand teal (primary CTA & active monitoring), `#818CF8` indigo (AI semantic intelligence), `#A78BFA` violet (Z3 formal verification), `#34D399` emerald (verified/compliant), `#FBBF24` amber (unknown/review), `#F43F5E` rose (violation/blocked), `#60A5FA` info blue.
- **Typography**: Clean geometric sans-serif + crisp monospace for Audit IDs, Policy IDs, timestamps, latency, Z3 expressions, and logs.
- **Motion**: `motion/react` (Framer Motion v12+, React 19 compatible) with restrained 120–300ms transitions, `MotionConfig reducedMotion="user"`, and CSS `@media (prefers-reduced-motion: reduce)`.

## 3. Reusable Component Library (`frontend/components/ui/`)
- `MetricCard`, `AnimatedCounter`, `StatusIndicator`, `VoiceOrb`, `AudioWaveform`, `SafetyAlert`, `IncidentCard`, `EventTimeline`, `VerificationStep`, `ProviderStatus`, `EvidencePanel`, `PageHeader`, `EmptyState`, `LoadingSkeleton`, `ErrorState`, `DataTable`, `ConfirmationModal`, `ToastNotification`, `ChartContainer`, `JudgeDemoDrawer`.

## 4. Rollout Order
- **P0**: Global design tokens (`globals.css`), `components/ui/`, Collapsible grouped `Sidebar`, Flagship `/live` Voice Monitor, `/`, and `/audits/[id]` (click-to-scroll transcript evidence).
- **P1**: `/audio` (drag-and-drop + seekable transcript), `/guard`, `/lab`, `/audits`, `/policies`, `/benchmarks`, `/reports`, and Guided 3-Scenario Judge Demo drawer.
- **Verification**: `npm run build`, Playwright E2E suite (desktop + tablet + mobile + reduced-motion), and visual screenshot inspection.
