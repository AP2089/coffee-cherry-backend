import { PrismaClient } from '@prisma/client'

export const prisma = new PrismaClient()

export async function connectDatabase(): Promise<void> {
  await prisma.$connect()
  console.log('[db] connected to PostgreSQL')
}

export async function isDatabaseConnected(): Promise<boolean> {
  try {
    await prisma.$queryRaw`SELECT 1`
    return true
  } catch {
    return false
  }
}
