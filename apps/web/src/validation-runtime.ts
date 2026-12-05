import { SearchQuery } from '@qgroup/contracts/search-query';
import * as core from './http-bindings/core.generated';

// Load the validator runtime independently of the interface and router tasks.
// This binds the existing validator without parsing or fetching any data.
export const validationRuntime = Object.freeze({ SearchQuery, core });
