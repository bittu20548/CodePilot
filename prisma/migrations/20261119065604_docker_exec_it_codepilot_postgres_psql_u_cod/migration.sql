/*
  Warnings:

  - You are about to drop the column `embedding` on the `code_chunks` table. All the data in the column will be lost.

*/
-- AlterTable
ALTER TABLE "code_chunks" DROP COLUMN "embedding";
