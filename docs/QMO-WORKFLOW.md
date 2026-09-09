# QMO Baseline, Scenario, and Rased Map Workflow

## Purpose

This document defines the agreed QMO workflow for administrators and port managers. It also records what is implemented today and what remains for the frontend/full-stack team.

## Core data model

### Baseline scenario

The baseline is the authoritative default QMO configuration stored in the database.

- There is one baseline scenario (`is_baseline = true`).
- It contains port configuration and default employee staffing.
- Administrators manage the baseline.
- New manager scenarios copy the baseline configuration at creation time.
- A later baseline change does not change scenarios that already exist.
- Baseline calculations are saved separately from manager-scenario calculations.

The seeded database currently includes port configuration, employee staffing, and volume predictions. CSV upload is for refreshing mutable input data, not initial database creation.

### Port-manager scenario

A manager scenario is an editable staffing scenario copied from the baseline.

- Port configuration is read-only.
- The manager can change employee counts for Shift 1, Shift 2, and Shift 3.
- Changes are isolated to the selected scenario.
- Saving employee changes invalidates stale QMO results for the affected port.
- The manager must run QMO again after changing staffing.
- Results are stored under the scenario ID and do not modify baseline results.

## Permissions

| Capability | Administrator | Port manager |
| --- | --- | --- |
| View baseline | Yes | No |
| Edit baseline port configuration | Yes | No |
| Edit baseline employee defaults | Yes | No |
| Upload employee CSV | Yes | No |
| Upload hourly volume CSV | Yes | No |
| Run baseline for one port | Yes | No |
| Run baseline for all ports | Yes | No |
| Create manager scenario | No | Yes |
| Edit scenario employee staffing | No | Yes |
| Edit scenario port configuration | No | No |
| Run manager scenario for its port | No | Yes |

The backend enforces that port-configuration updates can target only the baseline. Authentication and role middleware are not present in this repository; the deployed authentication layer must protect the admin route and baseline-changing API calls.

## Implemented pages

### Admin QMO

Entry point: `/admin/qmo`

The route opens the QMO workspace in admin mode. It:

- Shows only the baseline scenario.
- Allows baseline port-configuration edits.
- Allows baseline employee-shift edits.
- Accepts employee and hourly-volume CSV uploads.
- Runs QMO for the selected port or all configured ports.
- Displays saved lanes, daily metrics, and shift summaries.

The page uses the same dark navy, teal, and frosted-panel theme as Rased and the admin portal.

### Port-manager QMO

Entry point: `/qmo`

It:

- Hides the baseline from the scenario selector.
- Lists manager scenarios only.
- Creates a new scenario by copying the baseline.
- Shows port configuration as read-only.
- Allows employee-shift edits.
- Runs QMO for the selected port.
- Displays saved lanes, daily metrics, and shift summaries.

## Admin workflow

1. Open `/admin/qmo` through the authenticated admin portal.
2. Select the baseline port to inspect.
3. Update port configuration or baseline employee values when required.
4. Upload a new hourly-volume CSV when forecast volume changes.
5. Optionally upload a complete employee CSV to refresh baseline staffing in bulk.
6. Run the selected port for a focused calculation, or run all ports.
7. Review the saved lanes, daily metrics, and shift summaries.

Important behavior:

- Uploading employee data replaces baseline employee rows.
- Uploading volume data replaces volume predictions and clears stale QMO results.
- Editing a baseline port or employee row clears affected baseline results.
- Existing manager scenarios remain snapshots; create a new scenario to inherit updated defaults.

## Intended Rased map workflow

The Rased map integration is not implemented yet. The current operational panel displays QMO-style shift and resource sections using simulated resource allocation.

The target workflow is:

1. A port manager selects a port marker on the Rased map.
2. The operational panel opens for that port.
3. The manager selects **Create staffing scenario**.
4. The frontend calls `POST /api/qmo/scenarios`.
5. A staffing modal opens for the selected port and new scenario.
6. The frontend loads only that port's employees.
7. The manager changes Shift 1, Shift 2, or Shift 3 values.
8. The frontend saves changed employee rows.
9. The manager selects **Run QMO**.
10. The frontend runs QMO for the scenario and selected port.
11. The modal reports the calculation summary.
12. The operational panel reloads QMO resources using the scenario ID.
13. Shift cards and lane/resource allocation render calculated database results rather than simulation.

The popup/modal must never expose port-configuration fields to a port manager.

## API mapping

### Scenarios

- `GET /api/qmo/scenarios` — list baseline and manager scenarios; the UI filters by mode.
- `POST /api/qmo/scenarios` — create a manager scenario copied from the baseline.

### Configuration and employees

- `GET /api/qmo/scenarios/{scenario_id}/port-config?port_name=...`
- `PATCH /api/qmo/scenarios/{scenario_id}/port-config/{config_id}` — baseline only.
- `GET /api/qmo/scenarios/{scenario_id}/employees?port_name=...`
- `PATCH /api/qmo/scenarios/{scenario_id}/employees/{employee_id}`

Employee update body:

```json
{
  "shift_1": 12,
  "shift_2": 16,
  "shift_3": 10
}
```

### Input upload and volume sync

- `POST /api/qmo/data/import` — multipart upload with `employee_file` and/or `volume_file`.
- `POST /api/qmo/sync/rased-volume` — copy currently loaded Rased hourly predictions into QMO volume input.

### Calculation

- `GET /api/qmo/scenarios/{scenario_id}/forecast-dates/{port_name}` — available forecast dates for the authorized port.
- `POST /api/qmo/scenarios/{scenario_id}/calculate?port_name=...&date=YYYY-MM-DD` — one port and day; this is the normal manager workflow.
- `POST /api/qmo/scenarios/{scenario_id}/calculate?port_name=...` — all available dates for one port.
- `POST /api/qmo/scenarios/{scenario_id}/calculate` — all ports, used for the admin baseline.

Shift totals represent peak concurrent demand, not the sum of hourly snapshots.
The shift response separates `requiredLanes`, `availableLanes`, `laneGap`,
`requiredStaff`, `availableStaff`, and `staffGap`. Utilization remains an internal
status input and is not presented as an operator-facing percentage.

Lane totals across different processing stages are retained only for API and
database compatibility. They are not the number of physical entry lanes at a
port and must not be shown as such. The operator experience uses
`capacityIssueCount` and the named bottleneck fields at shift level. Available
and required processing-point counts are shown only for a specific stage and
flow.

Staff shortages are calculated per employee role before they are summarized. A
surplus in one role cannot cancel a shortage in another. The operator view names
the role with the largest gap instead of presenting unlike roles as one staff pool.

### Results

- `GET /api/qmo/scenarios/{scenario_id}/results/{port_name}/lanes`
- `GET /api/qmo/scenarios/{scenario_id}/results/{port_name}/daily`
- `GET /api/qmo/scenarios/{scenario_id}/results/{port_name}/shifts`
- `GET /api/qmo/resources?port_cd=...&date=...&scenario_id=...` — dashboard-facing resource shape.

## CSV input expectations

### Employee CSV

Required columns:

```text
Port Name,Employee Roles,Shift 1,Shift 2,Shift 3
```

### Hourly volume CSV

Expected canonical fields include:

```text
PORT_CD,GROUP,DATE,HOUR,TRAN_TYPE_NAME,PREDICT
```

Optional supported fields include `PORT_NAME`, `SEGMENT`, `LOWER`, `UPPER`, and `RATIO`. Legacy aliases such as `GGROUP`, `DDATE`, and `HHOUR` are normalized by the importer.

### Port configuration

Port configuration is seeded in the QMO database. It is not exposed as a bulk CSV upload in the admin page. Authorized administrators can update individual baseline values from the baseline table.

## Frontend implementation requirements for the map popup

- Pass the selected `port_cd` and mapped QMO port name into the modal.
- Create the scenario only after explicit user action; do not create scenarios when a marker is merely opened.
- Keep the returned scenario ID in modal/page state.
- Fetch employees using both scenario ID and port name.
- Track dirty rows and save only changed employee records.
- Disable Run QMO while saves are pending.
- Show API validation errors without closing the modal.
- After a successful run, call the dashboard resources endpoint with the new scenario ID.
- Replace simulated resources only when calculated QMO resources are available.
- Preserve a clear fallback state when no QMO calculation exists.
- Prevent duplicate scenario creation from repeated clicks while the request is pending.

## Full-stack requirements

- Connect deployed authentication to backend authorization checks.
- Restrict baseline mutation, baseline uploads, and baseline all-port runs to admins.
- Restrict managers to their assigned port if the identity model includes port assignment.
- Add scenario ownership (`created_by`) and, if required, assigned port metadata.
- Add audit history for baseline changes, uploads, and calculations.
- Consider scenario naming, status, archive/delete behavior, and retention rules.
- Validate upload schemas before deleting existing records.
- Add transactional import behavior so a failed upload cannot partially replace baseline data.

## Acceptance criteria

### Administrator

- An admin sees the baseline but no manager scenarios in the admin workspace.
- An admin can change and save baseline port and employee values.
- An admin can upload new volume data.
- An admin can run one port or all ports against the baseline.
- A baseline change never silently modifies an existing manager scenario.

### Port manager

- A manager never sees the baseline in the manager scenario selector.
- A manager can create a scenario from the current baseline.
- Port configuration is visible but cannot be edited.
- Employee shifts can be edited and saved for the selected port.
- Running QMO stores results under the manager scenario.
- The Rased operational panel refreshes with those calculated results.

### Security

- A non-admin API request cannot mutate baseline data or run protected baseline operations.
- A manager cannot update port configuration by calling the API directly.
- If port ownership is enabled, a manager cannot read or modify another port's scenario data.

## Current known gap

The standalone QMO pages and APIs are implemented, but the Rased map popup does not yet create scenarios or edit employee staffing. The map currently uses generated resource allocation in `useRealData.ts`. Completing the intended flow requires connecting the operational panel to the scenario, employee, calculation, and dashboard-resource APIs described above.
