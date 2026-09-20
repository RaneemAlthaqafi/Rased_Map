# Simulated Map, QMO, and roster data

Generate the upload bundle from the repository root (Python standard library only):

```bash
python3 scripts/generate_simulated_data.py --start-date 2026-09-01 --days 30
```

Files are written to `data/simulated/`, which is excluded from Git. Without
arguments, the generator starts at the first day of the current month and
generates 30 days. `--output` changes the destination. Repeating the command
overwrites the generated files there; it never connects to the application.

The bundle contains all nine configured ports, passenger/cargo arrivals and
departures, 24 hours per day, two processing stages, and two employee roles per
traffic type. All values are synthetic, including actuals and productivity.

## Upload into your local or dedicated test instance

These uploads replace the selected datasets; the capacity upload replaces the
entire baseline capacity configuration. Use a test instance with disposable data.

In `/admin` (or `/staging/admin`), upload in this order:

| Admin section | File | Rows for 30 days |
| --- | --- | ---: |
| Daily forecast | `daily_forecast.csv` | 1,080 |
| Hourly predictions | `hourly_forecast.csv` | 25,920 |
| Actuals | `actuals.csv` | 1,080 |
| QMO / Port Capacity & Employee Defaults | `real_port.csv` and `real_employee.csv` together | 72 and 36 |

The daily forecast equals the sum of its 24 hourly predictions for each port,
date, and group. Actuals deliberately differ for comparison-chart testing.

## Walkthrough

1. Open the Map, choose Al Raqee (35), and select September 17, 2026.
   Check the hourly chart: evening demand peaks from 16:00 through 20:00.
2. Run the admin baseline QMO calculation for that port/date. Inspect passenger
   and cargo results, stage capacity, and staffing gaps.
3. Sign in with a test port-manager account assigned to port 35 and create a
   new scenario. Increase Shift 2 inspectors, save, and recalculate. Compare
   staffing gaps with the baseline; physical capacity can still constrain results.
4. Open `/roster` and generate the September 2026 roster. Al Raqee starts with 80 synthetic
   employee rows across the two traffic types and two roles. Each group has minimum coverage 6/4/2 and a total pool of 20.
   Review daily rest, available staff, surplus and any coverage warnings.
   Change the work/rest cycle, save, and regenerate. Uploaded staffing stays unchanged.
5. Compare September 6, 13, 20, or 27 with an ordinary day for the weekly
   demand surge. Other ports have progressively higher synthetic demand.

Validation performed on the September bundle: all three upload schemas,
daily/hourly equality, atomic capacity/staffing import, real QMO calculations
for all nine ports on September 17, and an Al Raqee monthly roster, using a
temporary database. No running application data was changed.

## Employee CSV contract

Required columns (one unique row per port, lane type, employee role):

```csv
Port Name,Lane Type (Trucks / Passenger Vehicles),Employee Roles,Shift 1,Shift 2,Shift 3,Total Employees,Productivity per Hour
Al Raqee,Passenger,Inspector,10,7,6,42,30
```

Shift counts mean minimum daily on-duty coverage. Total Employees is a separate
pool including staff on scheduled rest. Counts must be nonnegative whole numbers;
total must be at least the sum of the minimums. Productivity must be positive.
Lane type must be Passenger or Cargo, and the port/lane/role combination must
match baseline capacity (or the capacity file uploaded in the same request).
Missing/unknown headers, duplicate groups, nonfinite and fractional counts are
rejected before either uploaded dataset is changed.

The roster displays these values once. Admins can edit an existing employee group
inline (shift minimums, total, productivity), or upload CSV through Admin. Both
paths validate the same fields and invalidate affected saved results. Existing
custom scenarios remain snapshots. Admins enter the port's work/rest
cycle in the UI; authorized port users select the month and generate/export.
Staff are allocated to fixed shifts, including relief for scheduled rest, before
remaining staff are allocated to the peak shift. Daily summaries report actual
scheduled rest, availability, minimum coverage, surplus and shortage. Individual
shift shortages remain visible even if the aggregate group has enough employees.
Additional leave is not modeled by this work/rest roster.

Old employee records keep an unknown total; generation requires a new CSV upload
instead of inventing a total. Existing QMO scenarios retain their staffing snapshots.

The standalone `/roster` page is available from Map, Admin and QMO navigation.
It loads authorized ports from employee roster data and does not require a QMO
scenario. Admins select a port; port users see their assigned port only.

Legacy baseline productivity is recovered from matching roster rules when missing
in Employee records. Known employee productivity is never overwritten by migration.
Unknown employee totals must still be supplied through UI editing or CSV upload.
