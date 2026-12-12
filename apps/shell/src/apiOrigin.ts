/// <reference types="vite/client" />
export const apiOrigin = (import.meta.env.VITE_API_ORIGIN ?? '').replace(
  /\/$/,
  '',
);
