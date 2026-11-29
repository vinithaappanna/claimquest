FROM python:3.12-slim

WORKDIR /srv
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY . .

ENV PYTHONPATH=/srv
EXPOSE 8000

# Seed on first start (idempotent: seeding skips when data exists unless forced).
CMD ["sh", "-c", "python -m scripts.init_db && \
     if [ \"$SEED_ON_START\" = \"true\" ]; then python -m scripts.seed; python -m ml.train; fi && \
     uvicorn app.main:app --host 0.0.0.0 --port 8000"]
