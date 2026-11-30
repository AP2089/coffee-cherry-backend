import type { NextFunction, Request, Response } from 'express'

const ROBOTS_TAG = 'noindex, nofollow, noarchive, nosnippet, noimageindex'

export function robotsHandler(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader('X-Robots-Tag', ROBOTS_TAG)
  next()
}

export function robotsTxt(_req: Request, res: Response): void {
  res.type('text/plain').send('User-agent: *\nDisallow: /\n')
}
