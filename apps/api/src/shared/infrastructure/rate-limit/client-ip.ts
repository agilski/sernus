interface RequestLike {
  headers: Record<string, string | string[] | undefined>;
  ip?: string;
}

/**
 * Who a per-IP rate limit counts. Behind Railway's edge the connection address changes from
 * request to request, so the edge's own client header (`CLIENT_IP_HEADER=x-real-ip`) is used
 * there; the edge sets it, a client can't. Unset (local, CI): the connection address.
 */
export const clientIp = (req: RequestLike, header: string | undefined): string => {
  const value = header ? req.headers[header.toLowerCase()] : undefined;
  const first = (Array.isArray(value) ? value[0] : value)?.trim();
  return first || req.ip || 'unknown';
};

/**
 * Who a rate limit counts: the user once the auth guard has set `req.user` (so people sharing
 * an address, such as an office or a mobile carrier's NAT, don't share a budget), otherwise the
 * client IP (public routes such as sign-up and log in).
 */
export const rateLimitKey = (req: RequestLike & { user?: { userId: string } }, header: string | undefined): string =>
  req.user ? `user:${req.user.userId}` : `ip:${clientIp(req, header)}`;
