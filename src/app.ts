import express from 'express'
import cors from 'cors'
import morgan from 'morgan'
import { env } from './config/env'
import { resolveCorsOrigin } from './config/cors'
import { ensureUploadsDir, uploadsDir } from './config/uploads'
import routes from './routes'
import { errorHandler, notFoundHandler } from './middleware/errorHandler'
import { robotsHandler, robotsTxt } from './middleware/robots'

export function createApp(): express.Application {
  const app = express()

  ensureUploadsDir()

  app.use(
    cors({
      origin: resolveCorsOrigin(),
      methods: ['GET', 'HEAD', 'PUT', 'PATCH', 'POST', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization'],
    }),
  )
  app.use(express.json())
  app.use(morgan(env.nodeEnv === 'production' ? 'combined' : 'dev'))
  app.use(robotsHandler)

  app.get('/robots.txt', robotsTxt)

  app.get('/', (_req, res) => {
    res.json({ name: 'coffee cherry api', version: '1.0.0' })
  })

  app.use('/images', express.static(uploadsDir))
  app.use('/api', routes)
  app.use(notFoundHandler)
  app.use(errorHandler)

  return app
}
