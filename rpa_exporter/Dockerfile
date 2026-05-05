FROM python:3.12-slim

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1

WORKDIR /app

COPY requirements.txt /tmp/requirements.txt
RUN pip install --no-cache-dir -r /tmp/requirements.txt

COPY rased_rpa_exporter /app/rased_rpa_exporter

CMD ["python", "-m", "rased_rpa_exporter", "run"]
