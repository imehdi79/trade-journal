import { createHash, randomBytes } from 'node:crypto';

export const hashOf = (token: string): string => createHash('sha256').update(token).digest('hex');

/** The prefix lets people and leak scanners recognise what they are looking at */
export const newToken = (prefix: 'tj' | 'ses'): string =>
  `${prefix}_${randomBytes(24).toString('base64url')}`;

export const bearer = (header: string | undefined): string =>
  /^Bearer (\S+)$/.exec(header ?? '')?.[1] ?? '';
