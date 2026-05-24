from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from app.services.excel_parser import parse_actuals  # noqa: E402


def test_hourly_actuals_are_aggregated_to_daily_port_group(tmp_path):
    path = tmp_path / "table_PORT_VOLUME_HOURLY_V2.csv"
    path.write_text(
        "\n".join(
            [
                "PORT_NAME,PORT_CD,GROUP,SEGMENT,ARRIVAL,DEPARTURE,LATITUDE,LONGITUDE,DATETIME,DATE,volume",
                "Empty Quarter,48,4,cargo,Oman,Saudi Arabia,31.5,37.1,06DEC2025:09:00:00,6-Dec-25,23",
                "Empty Quarter,48,4,cargo,Oman,Saudi Arabia,31.5,37.1,06DEC2025:16:00:00,6-Dec-25,21",
                "Empty Quarter,48,2,passengers,Oman,Saudi Arabia,31.5,37.1,06DEC2025:09:00:00,6-Dec-25,1",
            ]
        )
        + "\n",
        encoding="utf-8",
    )

    df = parse_actuals(path)

    assert len(df) == 2
    cargo = df[(df["PORT_CD"] == 48) & (df["GROUP"] == 4)].iloc[0]
    passengers = df[(df["PORT_CD"] == 48) & (df["GROUP"] == 2)].iloc[0]
    assert cargo["DATE_STR"] == "2025-12-06"
    assert cargo["ACTUAL"] == 44
    assert passengers["ACTUAL"] == 1
