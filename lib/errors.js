export class AppError extends Error {
  constructor(code, message, status = 400) {
    super(message || code)
    this.name = 'AppError'
    this.code = code
    this.status = status
  }
}

export function asAppError(error) {
  if (error instanceof AppError) return error
  const code = typeof error?.code === 'string' ? error.code : 'INTERNAL'
  const status = code === 'ENOENT' ? 404 : code === 'EACCES' || code === 'EPERM' ? 403 : 500
  return new AppError(code, error?.message || String(error), status)
}