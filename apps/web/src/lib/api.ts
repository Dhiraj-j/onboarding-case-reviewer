import type {
  AgreementMetrics,
  ApiError,
  AppInfo,
  CaseDetail,
  CaseSummary,
  DecisionRequest,
  OnboardingCase,
  RunDetail,
  StartRunRequest,
} from '@ocr/shared';

export class RequestError extends Error {
  constructor(
    message: string,
    readonly issues: { path: string; message: string }[] = [],
  ) {
    super(message);
  }
}

async function request<T>(path: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      ...(body !== undefined && {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }),
    });
  } catch {
    throw new RequestError('The server cannot be reached. Check that it is running.');
  }
  const payload = (await response.json().catch(() => null)) as unknown;
  if (!response.ok) {
    const error = (payload as ApiError | null)?.error;
    throw new RequestError(
      error?.message ?? 'The server cannot be reached. Check that it is running.',
      error?.issues,
    );
  }
  return payload as T;
}

export const api = {
  info: () => request<AppInfo>('/info'),
  agreement: () => request<AgreementMetrics>('/metrics/agreement'),
  listCases: () => request<CaseSummary[]>('/cases'),
  getCase: (id: string) => request<CaseDetail>(`/cases/${id}`),
  createCase: (payload: OnboardingCase) => request<CaseDetail>('/cases', payload),
  startRun: (caseId: string, body: StartRunRequest) =>
    request<RunDetail>(`/cases/${caseId}/runs`, body),
  getRun: (id: string) => request<RunDetail>(`/runs/${id}`),
  decide: (runId: string, body: DecisionRequest) =>
    request<RunDetail>(`/runs/${runId}/decision`, body),
};

export const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : 'Something went wrong';
