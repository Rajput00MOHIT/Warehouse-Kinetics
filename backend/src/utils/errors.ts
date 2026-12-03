import type { ApiErrorEnvelope, ErrorCode, FieldError } from '@ops/contracts';

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: ErrorCode;
  public readonly details?: FieldError[];

  constructor(params: {
    message: string;
    statusCode: number;
    code: ErrorCode;
    details?: FieldError[];
  }) {
    super(params.message);
    this.name = 'AppError';
    this.statusCode = params.statusCode;
    this.code = params.code;
    if (params.details) {
      this.details = params.details;
    }
  }
}

export function formatErrorEnvelope(params: {
  code: ErrorCode;
  message: string;
  requestId: string;
  details?: FieldError[];
}): ApiErrorEnvelope {
  return {
    success: false,
    error: {
      code: params.code,
      message: params.message,
      ...(params.details ? { details: params.details } : {}),
      requestId: params.requestId,
      timestamp: new Date().toISOString(),
    },
  };
}
