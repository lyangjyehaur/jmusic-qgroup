import { createContext } from 'react';

/** Retained route content stays mounted, but pauses its background reads. */
export const InactivePageContext = createContext(false);
