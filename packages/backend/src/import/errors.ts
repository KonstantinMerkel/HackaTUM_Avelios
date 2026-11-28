/**
 * Raised when an uploaded case file cannot be turned into a record at all:
 * unreadable PDF, missing required sections, invalid field values.
 * The HTTP route maps this to a 400 response with the message.
 */
export class CaseImportError extends Error {
  readonly status = 400;

  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "CaseImportError";
  }
}
