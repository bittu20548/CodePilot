
import path from "node:path";
import { createHash } from "node:crypto";

import { prisma } from "../lib/prisma";
import { env } from "../config/env";

import type { CodeChunk } from "./code-chunker";
import type { EmbeddingProvider } from "../providers/embedding.provider";

export interface PostgresSearchResult {
  id: string;
  filePath: string;
  startLine: number;
  endLine: number;
  content: string;
  type: "function" | "class" | "block";
  score: number;
}

export interface IndexFileResult {
  fileId: string;
  chunksIndexed: number;
}

export class PostgresVectorStore {
  constructor(
    private readonly embeddingProvider: EmbeddingProvider
  ) {}

  private validateEmbedding(embedding: number[]): void {
    if (
      embedding.length !== 768 ||
      !embedding.every(Number.isFinite)
    ) {
      throw new Error(
        "Invalid embedding: expected 768 finite numbers"
      );
    }
  }

  private toVectorLiteral(embedding: number[]): string {
    this.validateEmbedding(embedding);
    return `[${embedding.join(",")}]`;
  }

  async indexFile(
    workspace: string,
    filePath: string,
    chunks: CodeChunk[]
  ): Promise<IndexFileResult> {
    const rootPath = path.resolve(
      process.cwd(),
      env.WORKSPACE_ROOT,
      workspace
    );

    // 1. Create or find the repository.
    const repository = await prisma.repository.upsert({
      where: {
        name_rootPath: {
          name: workspace,
          rootPath,
        },
      },
      create: {
        name: workspace,
        rootPath,
      },
      update: {},
    });

    // 2. Calculate a content hash.
    const contentHash = createHash("sha256")
      .update(chunks.map((chunk) => chunk.content).join("\n"))
      .digest("hex");

    // 3. Create or update the file record.
    const extension = path.extname(filePath).toLowerCase();

    const file = await prisma.codeFile.upsert({
      where: {
        repositoryId_path: {
          repositoryId: repository.id,
          path: filePath,
        },
      },
      create: {
        repositoryId: repository.id,
        path: filePath,
        language: extension.replace(".", "") || null,
        contentHash,
      },
      update: {
        language: extension.replace(".", "") || null,
        contentHash,
      },
    });

    // 4. Generate embeddings and persist chunks.
    for (let index = 0; index < chunks.length; index++) {
      const chunk = chunks[index];

      const embedding = await this.embeddingProvider.embed(
        chunk.content
      );

      const vectorLiteral = this.toVectorLiteral(embedding);

      // Save relational chunk data using Prisma.
      const savedChunk = await prisma.codeChunk.upsert({
        where: {
          fileId_chunkIndex: {
            fileId: file.id,
            chunkIndex: index,
          },
        },
        create: {
          fileId: file.id,
          chunkIndex: index,
          startLine: chunk.startLine,
          endLine: chunk.endLine,
          content: chunk.content,
          type: chunk.type,
        },
        update: {
          startLine: chunk.startLine,
          endLine: chunk.endLine,
          content: chunk.content,
          type: chunk.type,
        },
      });

      // Save the vector using PostgreSQL's native pgvector type.
      await prisma.$executeRaw`
        UPDATE "code_chunks"
        SET "embedding" = ${vectorLiteral}::vector
        WHERE "id" = ${savedChunk.id}::uuid
      `;
    }

    // 5. Remove obsolete chunks if the file became shorter.
    await prisma.codeChunk.deleteMany({
      where: {
        fileId: file.id,
        chunkIndex: {
          gte: chunks.length,
        },
      },
    });

    return {
      fileId: file.id,
      chunksIndexed: chunks.length,
    };
  }

  async search(
    query: string,
    topK: number = 5
  ): Promise<PostgresSearchResult[]> {
    if (!query.trim()) {
      throw new Error("Search query cannot be empty");
    }

    if (!Number.isInteger(topK) || topK < 1 || topK > 100) {
      throw new Error("topK must be between 1 and 100");
    }

    // 1. Generate an embedding for the question.
    const queryEmbedding = await this.embeddingProvider.embed(query);

    const vectorLiteral = this.toVectorLiteral(queryEmbedding);

    // 2. Search PostgreSQL using cosine distance.
    const results = await prisma.$queryRaw<PostgresSearchResult[]>`
      SELECT
        cc."id",
        cf."path" AS "filePath",
        cc."startLine",
        cc."endLine",
        cc."content",
        cc."type"::text AS "type",
        (
          1 - (cc."embedding" <=> ${vectorLiteral}::vector)
        )::float8 AS "score"

      FROM "code_chunks" cc

      INNER JOIN "code_files" cf
        ON cf."id" = cc."fileId"

      WHERE cc."embedding" IS NOT NULL

      ORDER BY cc."embedding" <=> ${vectorLiteral}::vector ASC

      LIMIT ${topK}
    `;

    return results;
  }
}
