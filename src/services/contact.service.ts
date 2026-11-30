import type { ContactMessage, ContactStatus as PrismaContactStatus } from '@prisma/client'
import { prisma } from '../config/prisma'
import { AppError } from '../middleware/errorHandler'
import type {
  ContactMessageStatus,
  CreateContactMessagePayload,
  IContactMessage,
  PaginatedList,
  UpdateContactMessagePayload,
} from '../types'

export type ContactMessageDTO = IContactMessage & { _id: string }

const PAGE_SIZE_DEFAULT = 20
const PAGE_SIZE_MAX = 100

function clampPageSize(limit?: number): number {
  const value = limit ?? PAGE_SIZE_DEFAULT
  return Math.min(Math.max(value, 1), PAGE_SIZE_MAX)
}

function toContactMessageDTO(doc: ContactMessage): ContactMessageDTO {
  return {
    _id: doc.id,
    name: doc.name,
    email: doc.email,
    message: doc.message,
    status: doc.status as ContactMessageStatus,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  }
}

export async function createContactMessage(
  payload: CreateContactMessagePayload,
): Promise<ContactMessageDTO> {
  const name = payload.name?.trim()
  const email = payload.email?.trim().toLowerCase()
  const message = payload.message?.trim()

  if (!name || name.length < 2) {
    throw new AppError('Name must be at least 2 characters', 400)
  }

  if (!email) {
    throw new AppError('Email is required', 400)
  }

  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
  if (!emailOk) {
    throw new AppError('Invalid email address', 400)
  }

  if (!message || message.length < 10) {
    throw new AppError('Message must be at least 10 characters', 400)
  }

  const contactMessage = await prisma.contactMessage.create({
    data: {
      name,
      email,
      message,
      status: 'new',
    },
  })

  return toContactMessageDTO(contactMessage)
}

export async function listContactMessages(options?: {
  limit?: number
  offset?: number
  status?: ContactMessageStatus
}): Promise<PaginatedList<ContactMessageDTO>> {
  const limit = clampPageSize(options?.limit)
  const offset = Math.max(options?.offset ?? 0, 0)
  const where = options?.status ? { status: options.status as PrismaContactStatus } : {}

  const [items, total] = await Promise.all([
    prisma.contactMessage.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: offset,
      take: limit,
    }),
    prisma.contactMessage.count({ where }),
  ])

  return {
    items: items.map((item) => toContactMessageDTO(item)),
    total,
    hasMore: offset + items.length < total,
  }
}

export async function getContactMessageById(id: string): Promise<ContactMessageDTO> {
  const contactMessage = await prisma.contactMessage.findUnique({ where: { id } })

  if (!contactMessage) {
    throw new AppError('Contact message not found', 404)
  }

  return toContactMessageDTO(contactMessage)
}

export async function updateContactMessage(
  id: string,
  payload: UpdateContactMessagePayload,
): Promise<ContactMessageDTO> {
  const allowed: ContactMessageStatus[] = ['new', 'read', 'archived']

  if (payload.status && !allowed.includes(payload.status)) {
    throw new AppError('Invalid contact message status', 400)
  }

  if (!payload.status) {
    throw new AppError('No fields to update', 400)
  }

  try {
    const contactMessage = await prisma.contactMessage.update({
      where: { id },
      data: { status: payload.status as PrismaContactStatus },
    })
    return toContactMessageDTO(contactMessage)
  } catch {
    throw new AppError('Contact message not found', 404)
  }
}

export async function deleteContactMessage(id: string): Promise<void> {
  try {
    await prisma.contactMessage.delete({ where: { id } })
  } catch {
    throw new AppError('Contact message not found', 404)
  }
}
