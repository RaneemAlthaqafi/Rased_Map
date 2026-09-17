"""Create deterministic, synthetic admin uploads; never writes to an app database."""
import argparse
import csv
import json
from datetime import date, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--start-date', type=date.fromisoformat, default=date.today().replace(day=1))
    parser.add_argument('--days', type=int, default=30)
    parser.add_argument('--output', type=Path, default=ROOT / 'data' / 'simulated')
    args = parser.parse_args()
    if not 1 <= args.days <= 366:
        parser.error('--days must be between 1 and 366')
    config = json.loads((ROOT / 'backend/app/services/qmo/config/config.json').read_text())
    args.output.mkdir(parents=True, exist_ok=True)
    counts = {}

    def write(name, columns, rows):
        with (args.output / name).open('w', encoding='utf-8-sig', newline='') as stream:
            writer = csv.writer(stream)
            writer.writerow(columns)
            writer.writerows(rows)
        counts[name] = len(rows)

    hourly, daily, actuals, capacity, staffing = [], [], [], [], []
    for index, (code, name) in enumerate(config['port_codes'].items()):
        for lane_type in ('Passenger', 'Cargo'):
            for role, productivity in [('Inspector', 30), ('Registration Officer', 60)]:
                staffing.append([name, lane_type, role, 6, 4, 2, 20, productivity])
            for direction in ('Arrival', 'Departure'):
                for stage, role, seconds in [('Registration', 'Registration Officer', 60), ('Inspection', 'Inspector', 120)]:
                    capacity.append([name, lane_type, direction, 'Common', stage, 100, 4, seconds, 15, 1, role])
        for day_index in range(args.days):
            day = args.start_date + timedelta(days=day_index)
            for group in range(1, 5):
                # Sustained evening peak, quieter overnight, weekly surge.
                values = [round((25 + index * 5) * (0.55 if group > 2 else 1)
                                * (4 if 16 <= hour <= 20 else 2 if 8 <= hour <= 11 else 0.5)
                                * (1.6 if day_index % 7 == 5 else 1)) for hour in range(24)]
                total = sum(values)
                segment = 'passengers' if group < 3 else 'cargo'
                daily.append([day.isoformat(), code, group, 'PASSENGER' if group < 3 else 'CARGO', total, round(total * .85), round(total * 1.15)])
                actuals.append([day.isoformat(), code, group, round(total * (0.9 + (day_index % 5) * .05))])
                for hour, value in enumerate(values):
                    hourly.append([code, name, day.isoformat(), hour, group, segment, total, value / total, value, value, 'Common'])

    write('hourly_forecast.csv', ['PORT_CD', 'PORT_NAME', 'DDATE', 'HHOUR', 'GGROUP', 'SEGMENT', 'FF', 'RATIO', 'total_PREDICT', 'PREDICT', 'TRAN_TYPE_NAME'], hourly)
    write('daily_forecast.csv', ['DATE', 'PORT_CODE', 'GROUP', 'SOURCE', 'PROD_BEST_FORECAST', 'CFE_LOWER', 'CFE_UPPER'], daily)
    write('actuals.csv', ['DATE', 'PORT_CODE', 'GROUP', 'ACTUAL'], actuals)
    write('real_port.csv', ['Port Name', 'Lane Type (Trucks / Passenger Vehicles)', 'Journey Direction', 'Type/Track', 'Stage in correct order', '% of vehicles to complete this stage (% of total)', 'Number of Lanes', 'Time Spent on Process (seconds)', 'Maximum Acceptable Wait Time (Minutes)', 'Lanes/Vehicles  handled per employee', 'Employee Roles'], capacity)
    write('real_employee.csv', ['Port Name', 'Lane Type (Trucks / Passenger Vehicles)', 'Employee Roles', 'Shift 1', 'Shift 2', 'Shift 3', 'Total Employees', 'Productivity per Hour'], staffing)
    for code, name in config['port_codes'].items():
        write(f'roster_{code}.csv', ['Port Name', 'Lane Type (Trucks / Passenger Vehicles)', 'Employee Roles', 'Shift 1', 'Shift 2', 'Shift 3', 'Total Employees', 'Productivity per Hour', 'Work Days', 'Rest Days'], [row + [12, 6] for row in staffing if row[0] == name])
    manifest = {'synthetic': True, 'start_date': str(args.start_date), 'end_date': str(args.start_date + timedelta(days=args.days - 1)), 'ports': config['port_codes'], 'rows': counts}
    (args.output / 'manifest.json').write_text(json.dumps(manifest, indent=2) + '\n')
    print(json.dumps(manifest, indent=2))
    print(f'Files: {args.output.resolve()}')


if __name__ == '__main__':
    main()
