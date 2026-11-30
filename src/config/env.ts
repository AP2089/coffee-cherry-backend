import path from 'path'
import dotenv from 'dotenv'

dotenv.config()

export const env = {
  port: Number(process.env.PORT) || 3001,
  databaseUrl: process.env.DATABASE_URL || '',
  nodeEnv: process.env.NODE_ENV || 'development',
  corsOrigin: process.env.CORS_ORIGIN || '*',
  corsRelaxedLocal: process.env.CORS_RELAXED_LOCAL !== 'false',
  jwtSecret: process.env.JWT_SECRET || 'coffee-cherry-dev-secret',
  uploadsDir: process.env.UPLOADS_DIR || path.join(process.cwd(), 'uploads', 'images'),
  supportAgentToken: process.env.SUPPORT_AGENT_TOKEN || '',
} as const
