export class PipelineError extends Error {
  constructor(
    message: string,
    public readonly stage:
      | "ingest"
      | "preprocess"
      | "classify"
      | "validate"
      | "rename",
    public readonly file: string,
    public override readonly cause?: unknown,
  ) {
    super(message);
    this.name = "PipelineError";
    Error.captureStackTrace(this, this.constructor);
  }
}

export class ClassificationError extends PipelineError {
  constructor(
    message: string,
    file: string,
    public readonly attempt: number,
    cause?: unknown,
  ) {
    super(message, "classify", file, cause);
    this.name = "ClassificationError";
  }
}

export class ValidationError extends PipelineError {
  constructor(
    message: string,
    file: string,
    public readonly zodErrors?: unknown,
  ) {
    super(message, "validate", file);
    this.name = "ValidationError";
  }
}

export class SensitiveDataError extends PipelineError {
  constructor(message: string, file: string) {
    super(message, "preprocess", file);
    this.name = "SensitiveDataError";
  }
}
