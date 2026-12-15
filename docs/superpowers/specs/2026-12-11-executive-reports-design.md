# Executive Control & Reporting Design (Block 1 of 3)

**Date:** 2026-12-11
**Branch:** `feat/executive-reports`
**Status:** Draft — Pending User Review

## 1. Context & Program Roadmap

The Systems Department of the Governorate needs to use `SOLICITUDES` as an operational governance and accountability tool across all software systems (e.g., SIGES, SUGES, SIRTA stored in `modules`) and internal IT areas (Desarrollo/Automatización, Electrónica, Soporte Técnico, Redes, Manuales y Procedimientos stored in `areas`).

To avoid a monolithic delivery, the governance initiative is decomposed into three sequential, independent blocks:

1. **Block 1 — Executive Control & Reporting (This Spec):** Live daily monitoring, daily/weekly/monthly summaries by system, area, and person, role-scoped access for Direction (`director`, `sub_director`, `super_admin`, `admin`) and area leads (`jefe_area`, `jefe_st`), and server-generated institutional PDFs (Consolidated Executive Report + Individual Person Report).
2. **Block 2 — SLA & Incidents Engine (Future Spec):** Preventive warning alert to the assignee after `> 4 days` with an open assigned request; automatic incident creation upon exceeding `7 days` (1 week); threshold alert/report upon accumulating `3 incidents` (supporting HR/meal-bonus review).
3. **Block 3 — Monthly Goals per Person (Future Spec):** Configurable monthly completion targets per collaborator/area and compliance percentage tracking integrated into the Block 1 per-person view and individual PDF.

---

## 2. Scope of Block 1

### In Scope
- Dedicated reporting backend module mounted at `/api/reports` (`report.routes.js`, `report.controller.js`, `report.service.js`, `reportPdf.service.js`, `reportDateRange.util.js`).
- Idempotent database migration `backend/src/db/migrations/028_add_reporting_indexes.sql` adding reporting indexes on `requests`.
- Permission fix in `backend/src/routes/admin.routes.js` so `director`, `sub_director`, `jefe_area`, and `jefe_st` are no longer blocked with `403` when accessing `/api/admin/metrics` or read-only filter catalogs (`/modules`, `/request-types`).
- Two server-rendered `pdfkit` institutional PDFs (LETTER format):
  1. **Consolidated Executive Office Report** (Daily / Weekly / Monthly).
  2. **Individual Collaborator Report** (per person, per period).
- Refactored `/admin/metrics` frontend page (**Centro de Control y Reportes**) with period controls, area/system filters, KPI summary cards, breakdown views (By System, By Area, By Person), quick "Mi gestión" focus for the logged-in director/sub-director, and PDF download triggers.
- Automated tests covering period range calculation, SQL aggregation accuracy, RBAC enforcement, and PDF buffer generation.

### Out of Scope (Deferred to Blocks 2 & 3)
- Excel (`.xlsx`) export (explicitly excluded by user; PDF only).
- Automated SLA timers, 4-day warning notifications, and incident records (Block 2).
- Monthly target configuration tables and goal attainment percentages (Block 3).

---

## 3. Domain Rules & Counting Semantics

All metrics query the unified `requests` table (which stores both software system requests and service tickets with `request_type_id = 8`).

### 3.1 Timezone & Period Boundaries
- Configurable via `APP_TIMEZONE` in `backend/src/config/env.js` (default: `'America/Caracas'`).
- Supported `period` values and reference `date` (`YYYY-MM-DD`, defaults to current date in `APP_TIMEZONE`):
  - `day`: `[00:00:00 of date, 00:00:00 of date + 1 day)` in `APP_TIMEZONE`.
  - `week`: ISO week Monday–Sunday containing `date` — `[Monday 00:00:00, next Monday 00:00:00)` in `APP_TIMEZONE`.
  - `month`: `[1st of month 00:00:00, 1st of next month 00:00:00)` in `APP_TIMEZONE`.

### 3.2 Metric Definitions
For a given `[periodStart, periodEnd)` and active scope/filters:

- **Recibidas (`received`):** `COUNT(*)` where `created_at >= periodStart AND created_at < periodEnd`.
- **Atendidas / Finalizadas (`completed`):** `COUNT(*)` where `status = 'COMPLETADA'` and `COALESCE(completed_at, service_close_time, updated_at) >= periodStart AND COALESCE(completed_at, service_close_time, updated_at) < periodEnd`.
- **Pendientes por finalizar (`pending`):** `COUNT(*)` where `status IN ('PENDIENTE', 'ASIGNADA', 'EN_PROCESO', 'EN_PRUEBAS')` and `created_at < periodEnd`, also returned broken down by exact status (`PENDIENTE`, `ASIGNADA`, `EN_PROCESO`, `EN_PRUEBAS`).
- **Rechazadas (`rejected`):** `COUNT(*)` where `status = 'RECHAZADA'` and `updated_at >= periodStart AND updated_at < periodEnd`.
- **Tasa de resolución (`resolutionRate`):** `received > 0 ? Math.round((completed / received) * 100) : (completed > 0 ? 100 : 0)` (values above `100%` indicate backlog from prior periods was also closed in this period; raw counts are always displayed alongside the percentage).

### 3.3 Breakdowns
1. **By System (`bySystem`):**
   - Grouped by `modules.module_id` (`modules.name`).
   - Requests with `module_id IS NULL` (e.g., Soporte Técnico, Electrónica, Redes, Manuales) are grouped into a single explicit bucket `{ moduleId: null, name: 'SIN SISTEMA (OTRAS ÁREAS / ST)' }` when count > 0 so totals reconcile cleanly.
2. **By Area (`byArea`):**
   - Grouped by `areas.area_id` (`areas.name`).
   - Requests with `area_id IS NULL` are grouped into `{ areaId: null, name: 'SIN ÁREA ASIGNADA' }` when count > 0.
3. **By Person (`byPerson`):**
   - Lists active internal team members (`users.role != 'requester' AND users.is_active = TRUE`) matching the active scope, plus any inactive user who still has activity in the period.
   - Per user (`assigned_to = u.user_id`): `received` (assigned requests created in period), `completed` (completed in period), `pending` (currently open with `created_at < periodEnd`), `rejected` (rejected in period), plus `areaName`, `role`, `position`.
   - Unassigned requests (`assigned_to IS NULL`) are included as a separate trailing summary entry (`userId: null, fullName: 'SIN ASIGNAR'`) when non-zero, without a per-person PDF action.

---

## 4. Security & Role-Based Access Control (RBAC)

All `/api/reports/*` routes sit behind `authenticate` and `requireRole(...)`. Scope is always enforced server-side from `req.user` (never trusting client query params to widen access):

| Role | `/api/reports/summary` & `/executive-pdf` | `/api/reports/person/:userId` & `/person/:userId/pdf` |
| --- | --- | --- |
| `super_admin`, `admin`, `director`, `sub_director` | Full office (all areas, systems, and personnel); optional `areaId` and `moduleId` filters honored | Any internal team user |
| `jefe_area` | Forced `areaId = req.user.areaId` (ignores any different `areaId` query param) | Only users belonging to `req.user.areaId` (or self); otherwise `403` |
| `jefe_st` | Forced `request_type_id = 8` (Servicio Técnico scope) | Only users with `role IN ('tecnico', 'jefe_st')` or who have assigned requests with `request_type_id = 8` (and the returned report is itself filtered to `request_type_id = 8`); otherwise `403` |
| `developer`, `tecnico`, `recepcion`, `requester` | `403 Forbidden` | `403 Forbidden` |

### Existing Route Permission Fixes (`backend/src/routes/admin.routes.js`)
- Allow `super_admin`, `admin`, `director`, `sub_director`, `jefe_area`, `jefe_st` on read-only endpoints `GET /api/admin/modules`, `GET /api/admin/request-types`, and `GET /api/admin/metrics`.
- Keep mutations (`POST`, `PUT`, `DELETE`) restricted to `super_admin`, `admin`, `director` (matching `Sidebar.jsx`).

---

## 5. Architecture & File Layout

### 5.1 Database Migration
- **`backend/src/db/migrations/028_add_reporting_indexes.sql`** (idempotent, compatible with `run-migrations.js`):
  - `CREATE INDEX IF NOT EXISTS idx_requests_created_at ON requests (created_at);`
  - `CREATE INDEX IF NOT EXISTS idx_requests_completed_at ON requests (completed_at) WHERE completed_at IS NOT NULL;`
  - `CREATE INDEX IF NOT EXISTS idx_requests_assigned_status ON requests (assigned_to, status);`
  - `CREATE INDEX IF NOT EXISTS idx_requests_area_status ON requests (area_id, status);`

### 5.2 Backend Module (`backend/src/`)
1. **`config/env.js`**: expose `appTimezone: process.env.APP_TIMEZONE || 'America/Caracas'`.
2. **`utils/reportDateRange.util.js`** (pure, zero-DB utility):
   - Validates `period` (`day` | `week` | `month`) and `date` (`YYYY-MM-DD`).
   - Computes exact UTC ISO boundaries `[startIso, endIso)` for the configured timezone, human-readable Spanish period label (e.g., `Semana del 07/12/2026 al 13/12/2026`, `Diciembre 2026`, `11/12/2026`), and safe filename slug (`diario-2026-12-11`, `semanal-2026-W50`, `mensual-2026-12`).
3. **`services/report.service.js`**:
   - `resolveScope(user, filters)` → enforces RBAC scope and returns parameterized SQL predicates.
   - `getExecutiveSummary(user, { period, date, areaId, moduleId })` → executes parameterized aggregate queries and returns `{ period, filters, kpis, pendingByStatus, bySystem, byArea, byPerson }`.
   - `getPersonReport(user, targetUserId, { period, date })` → verifies access, loads collaborator profile, KPIs, breakdown by system/area, and paginated/ordered request list (`ticket_code`, `module_name`, `area_name`, `status`, `created_at`, `completed_at`, `priority`).
4. **`services/reportPdf.service.js`** (built with `pdfkit`):
   - Shared institutional header/footer helpers (page numbers `Página X de Y`, automatic page break checks before rendering rows or signature blocks).
   - `generateExecutiveReportPdf(summaryData, generatedByUser)` → returns `Promise<Buffer>` for the Consolidated Executive Office Report.
   - `generatePersonReportPdf(personReportData, generatedByUser)` → returns `Promise<Buffer>` for the Individual Collaborator Report.
5. **`controllers/report.controller.js`**:
   - Input parsing, error mapping (`400` invalid params, `403` forbidden scope, `404` target user not found), JSON responses, and `application/pdf` streaming with `Content-Disposition: attachment; filename="..."`.
6. **`routes/report.routes.js`** mounted in **`index.js`** at `/api/reports`:
   - `GET /api/reports/summary`
   - `GET /api/reports/person/:userId`
   - `GET /api/reports/executive-pdf`
   - `GET /api/reports/person/:userId/pdf`

### 5.3 Institutional PDF Layouts

#### PDF 1 — Consolidated Executive Office Report (`reporte-ejecutivo-<slug>.pdf`)
- **Header:** Governorate / Departamento de Sistemas title, report type (`REPORTE EJECUTIVO DIARIO / SEMANAL / MENSUAL`), exact date range, active filters (if any), emission timestamp, and issuer name/role.
- **Section 1 — Resumen General:** 4-box metric strip (`Recibidas`, `Atendidas`, `Pendientes por finalizar`, `Rechazadas`) + pending breakdown line (`Pendiente`, `Asignada`, `En Proceso`, `En Pruebas`) and resolution rate.
- **Section 2 — Solicitudes por Sistema:** Table (`Sistema`, `Recibidas`, `Atendidas`, `Pendientes`) including the explicit `"Sin sistema (Otras áreas / ST)"` row when applicable.
- **Section 3 — Solicitudes por Área:** Table (`Área`, `Recibidas`, `Atendidas`, `Pendientes`).
- **Section 4 — Rendimiento por Persona:** Table (`Colaborador`, `Área`, `Recibidas`, `Atendidas`, `Pendientes`), structured with room to add `Incidencias` (Block 2) and `Meta / %` (Block 3) columns later.
- **Footer Signature Block:** Two signature lines — `Elaborado por:` (issuer name & role, e.g., Subdirectora) and `Revisado / Aprobado por: Dirección de Sistemas`.

#### PDF 2 — Individual Collaborator Report (`reporte-persona-<username>-<slug>.pdf`)
- **Header:** Governorate / Departamento de Sistemas, `REPORTE INDIVIDUAL DE GESTIÓN`, period label, emission timestamp.
- **Collaborator Card:** Full name, cargo/position, role, assigned area.
- **Summary Strip:** `Asignadas/Recibidas`, `Atendidas (Finalizadas)`, `Pendientes por finalizar`, `Rechazadas`.
- **Breakdown by System / Area:** Compact summary table of what this collaborator handled.
- **Detailed Requests Table:** `Código`, `Sistema / Área`, `Estado`, `Fecha creación`, `Fecha cierre` (auto-paginated).
- **Footer Signature Block:** `Colaborador` and `Subdirección / Dirección de Sistemas`.

### 5.4 Frontend Components (`src/`)
- **`src/services/api.js`**: add `reportApi`:
  - `getSummary(params)`
  - `getPersonReport(userId, params)`
  - `downloadExecutivePdf(params)` (`responseType: 'blob'`, extracts filename from `Content-Disposition` or fallback)
  - `downloadPersonPdf(userId, params)` (`responseType: 'blob'`)
- **`src/pages/MetricsDashboard.jsx`** (refactored into clean, focused components):
  - **`src/components/reports/ReportToolbar.jsx`**: Quick period toggle (`Hoy`, `Semanal`, `Mensual`), native date/week/month picker for historical lookups, optional `Área` and `Sistema` selects (locked for `jefe_area`/`jefe_st`), and primary `Descargar PDF Ejecutivo` button with loading indicator.
  - **`src/components/reports/ReportKpiCards.jsx`**: 4 executive KPI cards (`Recibidas`, `Atendidas`, `Pendientes por finalizar` with status chips, `Rechazadas`) + resolution rate.
  - **`src/components/reports/ReportBreakdownTable.jsx`**: Reusable responsive table with inline CSS progress bar (no external chart library needed), used for **Por Sistema** and **Por Área**.
  - **`src/components/reports/ReportPersonTable.jsx`**: Per-person table with search input, `"Mi gestión"` highlight/filter for the logged-in user, and a per-row `Descargar PDF` button with independent per-row loading state.
- **`src/components/Sidebar.jsx`**: Add `{ to: '/admin/metrics', label: 'Métricas', icon: icons.metrics }` to `jefeAreaLinks` as well, and update label to `'Control y Reportes'` across executive roles for clarity.

---

## 6. Error Handling & Edge Cases

- **Invalid query parameters:** Unknown `period`, malformed `date` (not `YYYY-MM-DD`), or non-numeric `areaId`/`moduleId`/`userId` return `400 Bad Request` with a clear Spanish error message.
- **Empty periods:** Returns `0` across KPIs and empty arrays (never `NaN` or `Infinity`); both PDFs render a clean *"No se registraron solicitudes en este período"* message instead of crashing or drawing broken tables.
- **Cross-area access attempt:** A `jefe_area` requesting another area's `userId` receives `403 Forbidden`.
- **Non-existent user on person report:** Returns `404 Not Found`.
- **PDF download error in frontend:** Intercepts blob error responses (parses JSON error body if server returned `4xx`/`5xx`) and displays a `react-hot-toast` error notification instead of saving a corrupt `.pdf` file.

---

## 7. Testing & Verification Strategy

1. **Backend unit tests (`node --test`):**
   - `reportDateRange.util.test.js`: verifies `day`, `week` (including Sunday/Monday boundaries and year rollover), `month` (including leap year / 28-31 day months), timezone boundary correctness, and invalid input rejection.
   - `reportPdf.service.test.js`: verifies both `generateExecutiveReportPdf` and `generatePersonReportPdf` resolve to valid non-empty PDF buffers (`%PDF-` header) for normal data, empty periods, and multi-page datasets (50+ rows).
   - `report.service.test.js`: verifies RBAC scope enforcement (`director`/`sub_director` full access, `jefe_area` forced area filter, `jefe_st` forced ST filter, cross-area denial) and zero-division safety.
2. **Integration / Smoke Verification:**
   - Run `pnpm --dir backend migrate` against local DB to verify `028_add_reporting_indexes.sql` applies idempotently twice in a row.
   - Verify `GET /api/reports/summary`, `GET /api/reports/executive-pdf`, and `GET /api/reports/person/:userId/pdf` return `200` for `director`/`sub_director` and `403` for `developer`/`requester`.
3. **Frontend Verification:**
   - Run `vite build` cleanly with zero warnings/errors introduced.
   - Verify responsive layout on desktop and mobile widths without horizontal table overflow.
