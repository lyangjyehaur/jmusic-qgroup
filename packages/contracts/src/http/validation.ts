import { string } from 'zod';
export { ApiFailure } from '../api-failure';
export const RequestId = string().uuid();
