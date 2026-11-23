export interface SemanticSearchResult {
  hasRelevantResults: boolean;
  results: unknown[];
}

export function inspectSemanticSearchResult(
  result: unknown
): SemanticSearchResult {
  let parsed = result;

  if (typeof parsed === "string") {
    try {
      parsed = JSON.parse(parsed);
    } catch {
      return {
        hasRelevantResults: false,
        results: [],
      };
    }
  }

  if (
    typeof parsed !== "object" ||
    parsed === null ||
    !("results" in parsed) ||
    !Array.isArray(parsed.results)
  ) {
    return {
      hasRelevantResults: false,
      results: [],
    };
  }

  return {
    hasRelevantResults: parsed.results.length > 0,
    results: parsed.results,
  };
}
