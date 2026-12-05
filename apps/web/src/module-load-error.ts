const failures = new WeakSet<Error>();
export function markModuleLoadError<T>(error:T):T { if (error instanceof Error) failures.add(error); return error; }
export function isModuleLoadError(error:Error) { return failures.has(error); }
