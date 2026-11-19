CREATE EXTENSION IF NOT EXISTS vector;

ALTER TABLE "code_chunks"
ADD COLUMN "embedding" vector(768);