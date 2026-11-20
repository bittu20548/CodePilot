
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
  status: "indexed" | "skipped";
}

interface EmbeddedChunk {
  chunk: CodeChunk;
  vectorLiteral: string;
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

  private getRootPath(workspace: string): string {
    return path.resolve(
      process.cwd(),
      env.WORKSPACE_ROOT,
      workspace
    );
  }

  async indexFile(
    workspace: string,
    filePath: string,
    fileContent: string,
    chunks: CodeChunk[]
  ): Promise<IndexFileResult> {
    const rootPath = this.getRootPath(workspace);

    // 1. Generate SHA-256 hash of complete file.
    const contentHash = createHash("sha256")
      .update(fileContent)
      .digest("hex");

    // 2. Create or find repository.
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

    // 3. Check whether the file has changed.
    const existingFile = await prisma.codeFile.findUnique({
      where: {
        repositoryId_path: {
          repositoryId: repository.id,
          path: filePath,
        },
      },
    });

    if (existingFile?.contentHash === contentHash) {
      const existingChunkCount = await prisma.codeChunk.count({
        where: {
          fileId: existingFile.id,
        },
      });

      return {
        fileId: existingFile.id,
        chunksIndexed: existingChunkCount,
        status: "skipped",
      };
    }

    // 4. Generate embeddings before database updates.
    const embeddedChunks: EmbeddedChunk[] = [];

    for (const chunk of chunks) {
      const embedding = await this.embeddingProvider.embed(
        chunk.content
      );

      embeddedChunks.push({
        chunk,
        vectorLiteral: this.toVectorLiteral(embedding),
      });
    }

    // 5. Persist file, chunks and vectors transactionally.
    const result = await prisma.$transaction(async (tx) => {
      const file = await tx.codeFile.upsert({
        where: {
          repositoryId_path: {
            repositoryId: repository.id,
            path: filePath,
          },
        },
        create: {
          repositoryId: repository.id,
          path: filePath,
          language:
            path.extname(filePath).replace(".", "") || null,
          contentHash,
        },
        update: {
          language:
            path.extname(filePath).replace(".", "") || null,
          contentHash,
        },
      });

      for (
        let index = 0;
        index < embeddedChunks.length;
        index++
      ) {
        const item = embeddedChunks[index];

        const savedChunk = await tx.codeChunk.upsert({
          where: {
            fileId_chunkIndex: {
              fileId: file.id,
              chunkIndex: index,
            },
          },
          create: {
            fileId: file.id,
            chunkIndex: index,
            startLine: item.chunk.startLine,
            endLine: item.chunk.endLine,
            content: item.chunk.content,
            type: item.chunk.type,
          },
          update: {
            startLine: item.chunk.startLine,
            endLine: item.chunk.endLine,
            content: item.chunk.content,
            type: item.chunk.type,
          },
        });

        await tx.$executeRaw`
          UPDATE "code_chunks"
          SET "embedding" = ${item.vectorLiteral}::vector
          WHERE "id" = ${savedChunk.id}::uuid
        `;
      }

      // Remove chunks that no longer exist.
      await tx.codeChunk.deleteMany({
        where: {
          fileId: file.id,
          chunkIndex: {
            gte: embeddedChunks.length,
          },
        },
      });

      return {
        fileId: file.id,
        chunksIndexed: embeddedChunks.length,
      };
    });

    return {
      ...result,
      status: "indexed",
    };
  }

  async search(
    query: string,
    workspace: string,
    topK: number = 5
  ): Promise<PostgresSearchResult[]> {
    if (!query.trim()) {
      throw new Error("Search query cannot be empty");
    }

    if (
      !Number.isInteger(topK) ||
      topK < 1 ||
      topK > 100
    ) {
      throw new Error("topK must be between 1 and 100");
    }

    // 1. Generate query embedding.
    const queryEmbedding =
      await this.embeddingProvider.embed(query);

    const vectorLiteral =
      this.toVectorLiteral(queryEmbedding);

    const rootPath = this.getRootPath(workspace);

    // 2. Search only the requested repository.
    const results =
      await prisma.$queryRaw<PostgresSearchResult[]>`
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

        INNER JOIN "repositories" r
          ON r."id" = cf."repositoryId"

        WHERE
          cc."embedding" IS NOT NULL
          AND r."name" = ${workspace}
          AND r."rootPath" = ${rootPath}

        ORDER BY
          cc."embedding" <=> ${vectorLiteral}::vector ASC

        LIMIT ${topK}
      `;

    return results;
  }
}
