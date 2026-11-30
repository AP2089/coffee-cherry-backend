import { prisma } from '../config/prisma'
import { AppError } from '../middleware/errorHandler'
import { signAuthToken } from '../utils/jwt'
import { verifyPassword } from '../utils/password'
import type { UserRole } from '../types'

export interface AuthUserDTO {
  username: string
  role: UserRole
}

export async function login(
  username: string,
  password: string,
): Promise<{ token: string; user: AuthUserDTO }> {
  const normalizedUsername = username.trim().toLowerCase()

  if (!normalizedUsername || !password) {
    throw new AppError('Username and password are required', 400)
  }

  const user = await prisma.user.findUnique({
    where: { username: normalizedUsername },
  })

  if (!user || !verifyPassword(password, user.passwordHash)) {
    throw new AppError('Invalid credentials', 401)
  }

  const token = signAuthToken({
    sub: user.id,
    username: user.username,
    role: user.role as UserRole,
  })

  return {
    token,
    user: {
      username: user.username,
      role: user.role as UserRole,
    },
  }
}
