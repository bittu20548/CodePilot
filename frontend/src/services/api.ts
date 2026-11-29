export interface AgentRequest {
  message: string;
  workspace: string;
  conversationId?: string;
}

export interface ApiError {
  success: false;
  error?: string;
  message?: string;
}

export async function checkApiHealth(): Promise<boolean> {
  try {
    const response = await fetch("/api/v1/health");
    return response.ok;
  } catch {
    return false;
  }
}

export async function runAgent(
  request: AgentRequest,
  signal?: AbortSignal
): Promise<unknown> {
  const response = await fetch("/api/v1/agent", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(request),
    signal,
  });

  const payload: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    const errorPayload = payload as ApiError | null;

    throw new Error(
      errorPayload?.error ||
        errorPayload?.message ||
        `Request failed with status ${response.status}`
    );
  }

  return payload;
}
