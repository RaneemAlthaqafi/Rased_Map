FROM python:3.12-slim

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1

WORKDIR /app

COPY requirements.txt /tmp/requirements.txt
RUN pip install --no-cache-dir -r /tmp/requirements.txt

COPY rased_ingestor /app/rased_ingestor

RUN mkdir -p /app/incoming /app/processing /app/archive /app/rejected /app/logs

CMD ["python", "-m", "rased_ingestor", "scan"]
