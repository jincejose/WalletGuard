FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 FLASK_APP=app:create_app
WORKDIR /app
COPY services/bff/requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt \
    && useradd --create-home walletguard
COPY services/bff/ ./
USER walletguard
EXPOSE 5000
CMD ["sh", "-c", "flask db upgrade && flask seed-demo && exec gunicorn --bind 0.0.0.0:5000 --workers 1 --threads 16 --timeout 90 'app:create_app()'"]
