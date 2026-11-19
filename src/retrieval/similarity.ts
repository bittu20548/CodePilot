
export function cosineSimilarity(
  vectorA: number[],
  vectorB: number[]
): number {
  if (
    vectorA.length === 0 ||
    vectorA.length !== vectorB.length
  ) {
    throw new Error("Vectors must have equal, non-zero dimensions");
  }

  let dotProduct = 0;
  let magnitudeA = 0;
  let magnitudeB = 0;

  for (let i = 0; i < vectorA.length; i++) {
    dotProduct += vectorA[i] * vectorB[i];

    magnitudeA += vectorA[i] * vectorA[i];
    magnitudeB += vectorB[i] * vectorB[i];
  }

  const denominator =
    Math.sqrt(magnitudeA) * Math.sqrt(magnitudeB);

  if (denominator === 0) {
    throw new Error("Cannot compare zero vectors");
  }

  return dotProduct / denominator;
}
