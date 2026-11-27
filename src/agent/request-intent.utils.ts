export function isCodeChangeRequest(message: string): boolean {
  const explicitlyDeclinesChanges =
    /\b(?:do not|don't|dont|never)\s+(?:modify|change|edit|update|refactor|delete|remove)\b/i.test(
      message
    ) ||
    /\bwithout\s+(?:making\s+)?(?:any\s+)?(?:code\s+)?(?:changes?|modifications?|edits?)\b/i.test(
      message
    );

  if (explicitlyDeclinesChanges) {
    return false;
  }

  // Questions about how to fix something are requests for guidance,
  // not instructions to modify files.
  if (/\bhow\b.{0,30}\bfix\b/i.test(message)) {
    return false;
  }

  const explicitChangeInstruction =
    /\b(?:add|create|implement|modify|change|update|edit|refactor|remove|delete|rename|replace)\b/i.test(
      message
    );

  const explicitFixInstruction =
    /\bfix\s+(?:the|this|that|my|our)?\s*(?:bug|issue|error|problem|function|method|class)\b/i.test(
      message
    );

  return explicitChangeInstruction || explicitFixInstruction;
}

export function requiresSourceInspection(message: string): boolean {
  if (isCodeChangeRequest(message)) {
    return false;
  }

  // Repository-wide architecture questions should reach the autonomous
  // agent, which can select analyze_repository instead of searching
  // for a single source declaration.
  const repositoryLevelAnalysis =
    /\b(?:architecture|architectural overview|repository analysis|codebase analysis|project structure|dependency graph|entry points|import\/export relationships)\b/i.test(
      message
    ) ||
    /\b(?:analy[sz]e|review|understand|explain|describe|map|summari[sz]e)\b.{0,60}\b(?:repository|repo|codebase|project)\b/i.test(
      message
    );

  if (repositoryLevelAnalysis) {
    return false;
  }

  return /\b(implementation|comments?|documented|documentation|explain|describe|function|method|class|logic|behavior|behaviour|inspect|review|analyze|understand|how does|what does|what is|complete source)\b/i.test(
    message
  );
}


export function requiresRepositoryAnalysis(message: string): boolean {
  if (isCodeChangeRequest(message)) {
    return false;
  }

  return (
    /\b(?:architecture|architectural overview|repository analysis|codebase analysis|project structure|dependency graph|entry points|import\/export relationships)\b/i.test(
      message
    ) ||
    /\b(?:analy[sz]e|review|understand|explain|describe|map|summari[sz]e)\b.{0,60}\b(?:repository|repo|codebase|project)\b/i.test(
      message
    )
  );
}
