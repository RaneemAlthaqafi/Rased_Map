from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from app.services.excel_parser import parse_excel  # noqa: E402


def test_hourly_csv_preserves_hour_level_rows(tmp_path):
    path = tmp_path / "hourly.csv"
    path.write_text(
        "\n".join(
            [
                "PORT_CD,DDATE,HHOUR,GGROUP,FF,RATIO,total_PREDICT,PREDICT,TRAN_TYPE_NAME",
                "31,2026-05-01,0,1,240,0.10,24,10,AEO",
                "31,2026-05-01,0,1,240,0.10,24,14,Regular",
                "31,2026-05-01,1,1,240,0.20,48,20,AEO",
                "31,2026-05-01,1,1,240,0.20,48,28,Regular",
            ]
        )
        + "\n",
        encoding="utf-8",
    )

    df = parse_excel(path)

    assert len(df) == 2
    assert sorted(df["HOUR"].tolist()) == [0, 1]
    assert sorted(df["PREDICT_HOUR"].tolist()) == [24, 48]
