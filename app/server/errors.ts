/** An error whose text is for the person who sent the request. */
export class ApiError extends Error {
  /** headers: what the answer says besides its text, such as Retry-After */
  constructor(public status: number, message: string, public headers: Record<string, string> = {}) { super(message); }
}
