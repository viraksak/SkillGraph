FROM python:3.12-slim

WORKDIR /app

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    SKILLGRAPH_ENVIRONMENT=production \
    SKILLGRAPH_SQLITE_PATH=:memory:

COPY backend/requirements.txt /app/backend/requirements.txt
RUN pip install --no-cache-dir --upgrade pip \
    && pip install --no-cache-dir -r /app/backend/requirements.txt \
    && python -m spacy download en_core_web_sm

COPY backend /app/backend
COPY models /app/models
COPY scripts /app/scripts
COPY data /app/data
COPY outputs /app/outputs

EXPOSE 8000

CMD ["sh", "-c", "uvicorn backend.app.main:app --host 0.0.0.0 --port ${PORT:-8000}"]
