---
trigger: glob
globs: "app/**/*.tsx, components/**/*.tsx, app/**/*.css"
description: "Apply when designing, building, or refactoring HMS frontend pages, modals, tables, navigation, print views, or responsive layouts."
---

# HMS Clinical UI/UX, High-Density Ergonomics & Navigation Laws

1. **High-Density Proportions:** Keep enterprise dashboard spacing compact (Stripe/Linear standard): `p-3.5` to `p-4` KPI cards, `py-2.5 px-4` table rows, `gap-3.5` to `gap-4` section gaps, `h-9` (`32px–36px`) `text-[13px]` inputs.
2. **No Duplicate CTAs:** Never duplicate primary action buttons (e.g. `+ New Appointment`, `+ Add Patient`, `+ Create Bill`) across both the sticky Topbar header and inner page headers.
3. **Keyboard & POS Ergonomics:** Support Enter-as-Tab navigation on dense clinical forms (`utils/form-navigation.ts`) and keep secondary routes/shortcuts indexed in `CommandPalette.tsx` (`Ctrl+K`).
4. **Zero-Positional Selectors & Print Isolation:** Never use positional DOM selectors (`> div:first-child`, `> * > *`) in CSS. Layout components must declare print visibility via `print:hidden` or semantic attributes (`[data-sidebar]`, `[data-topbar]`).
5. **Zero Orphan Pages & Clean Sidebar:**
   - Every route in `app/` must have discoverable UI access (never raw-URL only).
   - Keep `AppSidebar.tsx` strictly to top-level core modules (no nested sub-menus or granular sub-settings links).
   - Place secondary pages inside module hubs, horizontal tab strips (`SettingsNav.tsx`), contextual in-workflow buttons, and `CommandPalette.tsx`.
6. **Omnichannel Responsive Design:**
   - Mobile (`<768px`): Single-column stacks (`flex-col`, `grid-cols-1`), collapsible drawer/sheet sidebar, `overflow-x-auto` tables or stacked cards, scrollable/bottom-sheet modals (`max-h-[90vh]`), 44x44px touch targets, wrapping/scrollable toolbars.
   - Tablet (`768px–1024px`): 2-column splits (`md:grid-cols-2`), toggleable drawers/icon-rail sidebar.
   - Desktop (`>=1024px`): Compact POS density.
   - Global invariants: fluid `w-full max-w-7xl mx-auto` containers (zero fixed pixel widths like `w-[1100px]`), `w-full overflow-x-hidden` on root layout.
