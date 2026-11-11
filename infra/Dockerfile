FROM python:3.12-slim-bookworm
RUN apt-get update && apt-get install -y --no-install-recommends libseccomp2 ffmpeg && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY backend/requirements.txt backend/constraints.txt /app/
RUN pip install --no-cache-dir -r /app/requirements.txt
RUN useradd --uid 10001 --create-home ottovo && mkdir -p /data/media && chown -R ottovo:ottovo /data /app
COPY backend/ /app/
USER 10001
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
CMD ["uvicorn","app.main:app","--host","0.0.0.0","--port","8000","--no-access-log"]
