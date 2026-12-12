FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PYTHONPATH=/app
WORKDIR /app
COPY services/bff/requirements.txt ./requirements.txt
RUN pip install --no-cache-dir -r requirements.txt && useradd --create-home walletguard
COPY services/bff/ ./
COPY services/indexer /workers/indexer
COPY services/alert-worker /workers/alert-worker
USER walletguard
CMD ["python", "/workers/alert-worker/main.py"]
