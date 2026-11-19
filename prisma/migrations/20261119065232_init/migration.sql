-- CreateEnum
CREATE TYPE "ChunkType" AS ENUM ('function', 'class', 'block');

-- CreateTable
CREATE TABLE "repositories" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "rootPath" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "repositories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "code_files" (
    "id" UUID NOT NULL,
    "repositoryId" UUID NOT NULL,
    "path" TEXT NOT NULL,
    "language" TEXT,
    "contentHash" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "code_files_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "code_chunks" (
    "id" UUID NOT NULL,
    "fileId" UUID NOT NULL,
    "chunkIndex" INTEGER NOT NULL,
    "startLine" INTEGER NOT NULL,
    "endLine" INTEGER NOT NULL,
    "content" TEXT NOT NULL,
    "type" "ChunkType" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "code_chunks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "repositories_name_rootPath_key" ON "repositories"("name", "rootPath");

-- CreateIndex
CREATE INDEX "code_files_repositoryId_idx" ON "code_files"("repositoryId");

-- CreateIndex
CREATE UNIQUE INDEX "code_files_repositoryId_path_key" ON "code_files"("repositoryId", "path");

-- CreateIndex
CREATE INDEX "code_chunks_fileId_idx" ON "code_chunks"("fileId");

-- CreateIndex
CREATE UNIQUE INDEX "code_chunks_fileId_chunkIndex_key" ON "code_chunks"("fileId", "chunkIndex");

-- AddForeignKey
ALTER TABLE "code_files" ADD CONSTRAINT "code_files_repositoryId_fkey" FOREIGN KEY ("repositoryId") REFERENCES "repositories"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "code_chunks" ADD CONSTRAINT "code_chunks_fileId_fkey" FOREIGN KEY ("fileId") REFERENCES "code_files"("id") ON DELETE CASCADE ON UPDATE CASCADE;
