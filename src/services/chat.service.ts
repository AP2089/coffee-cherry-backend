import type { ChatMessage, ChatSender as PrismaChatSender, Conversation } from '@prisma/client'
import { prisma } from '../config/prisma'
import type {
  ChatGuestProfile,
  ChatMessageDTO,
  ChatSender,
  ConversationListItem,
  MessagesPageResult,
  PaginatedList,
} from '../types'

const PAGE_SIZE_DEFAULT = 20
const PAGE_SIZE_MAX = 100

function clampPageSize(limit?: number): number {
  const value = limit ?? PAGE_SIZE_DEFAULT
  return Math.min(Math.max(value, 1), PAGE_SIZE_MAX)
}

const WELCOME_MESSAGES = {
  ru: 'Здравствуйте! Напишите ваш вопрос — мы ответим в ближайшее время.',
  en: 'Hello! Send your question — we will reply shortly.',
} as const

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function toMessageDTO(doc: ChatMessage): ChatMessageDTO {
  return {
    id: doc.id,
    sessionId: doc.sessionId,
    sender: doc.sender as ChatSender,
    text: doc.text,
    createdAt: doc.createdAt.toISOString(),
  }
}

function normalizeProfile(profile?: Partial<ChatGuestProfile>): ChatGuestProfile {
  return {
    guestName: profile?.guestName?.trim() ?? '',
    guestEmail: profile?.guestEmail?.trim().toLowerCase() ?? '',
  }
}

export function validateGuestProfile(profile: Partial<ChatGuestProfile>): ChatGuestProfile {
  const normalized = normalizeProfile(profile)

  if (!normalized.guestName) {
    throw new Error('Guest name is required')
  }

  if (!normalized.guestEmail || !EMAIL_PATTERN.test(normalized.guestEmail)) {
    throw new Error('Valid guest email is required')
  }

  return normalized
}

async function mapConversationItem(conversation: Conversation): Promise<ConversationListItem> {
  const lastMessage = await prisma.chatMessage.findFirst({
    where: { sessionId: conversation.sessionId },
    orderBy: { createdAt: 'desc' },
  })

  return {
    sessionId: conversation.sessionId,
    guestName: conversation.guestName ?? '',
    guestEmail: conversation.guestEmail ?? '',
    status: conversation.status,
    updatedAt: conversation.updatedAt.toISOString(),
    lastMessage: lastMessage
      ? {
          text: lastMessage.text,
          sender: lastMessage.sender as ChatSender,
          createdAt: lastMessage.createdAt.toISOString(),
        }
      : undefined,
  }
}

async function loadMessages(sessionId: string): Promise<ChatMessageDTO[]> {
  const messages = await prisma.chatMessage.findMany({
    where: { sessionId },
    orderBy: { createdAt: 'asc' },
  })

  return messages.map((message) => toMessageDTO(message))
}

export async function ensureConversation(
  sessionId: string,
  profile?: Partial<ChatGuestProfile>,
  locale: 'ru' | 'en' = 'ru',
): Promise<{ messages: ChatMessageDTO[]; isNew: boolean; guestName: string; guestEmail: string }> {
  let conversation = await prisma.conversation.findUnique({ where: { sessionId } })
  const isNew = !conversation

  if (!conversation) {
    const guest = validateGuestProfile(profile ?? {})

    conversation = await prisma.conversation.create({
      data: {
        sessionId,
        guestName: guest.guestName,
        guestEmail: guest.guestEmail,
        status: 'open',
      },
    })

    const welcome = await prisma.chatMessage.create({
      data: {
        sessionId,
        sender: 'agent',
        text: WELCOME_MESSAGES[locale],
      },
    })

    return {
      isNew: true,
      guestName: guest.guestName,
      guestEmail: guest.guestEmail,
      messages: [toMessageDTO(welcome)],
    }
  }

  const guest = normalizeProfile({
    guestName: profile?.guestName || conversation.guestName,
    guestEmail: profile?.guestEmail || conversation.guestEmail,
  })

  const updates: { guestName?: string; guestEmail?: string } = {}

  if (guest.guestName && guest.guestName !== conversation.guestName) {
    updates.guestName = guest.guestName
  }

  if (guest.guestEmail && guest.guestEmail !== conversation.guestEmail) {
    updates.guestEmail = guest.guestEmail
  }

  if (Object.keys(updates).length) {
    conversation = await prisma.conversation.update({
      where: { sessionId },
      data: updates,
    })
  }

  return {
    isNew,
    guestName: conversation.guestName ?? '',
    guestEmail: conversation.guestEmail ?? '',
    messages: await loadMessages(sessionId),
  }
}

export async function getMessagesPage(
  sessionId: string,
  options: { limit?: number; before?: string } = {},
): Promise<MessagesPageResult> {
  const limit = clampPageSize(options.limit)
  const where: { sessionId: string; createdAt?: { lt: Date } } = { sessionId }

  if (options.before) {
    const anchor = await prisma.chatMessage.findUnique({ where: { id: options.before } })
    if (!anchor?.createdAt) {
      return { hasMore: false, messages: [] }
    }
    where.createdAt = { lt: anchor.createdAt }
  }

  const batch = await prisma.chatMessage.findMany({
    where,
    orderBy: { createdAt: 'desc' },
    take: limit + 1,
  })

  const hasMore = batch.length > limit
  const slice = hasMore ? batch.slice(0, limit) : batch

  return {
    hasMore,
    messages: slice.reverse().map((message) => toMessageDTO(message)),
  }
}

export async function getConversationMeta(sessionId: string) {
  const conversation = await prisma.conversation.findUnique({ where: { sessionId } })

  if (!conversation) return null

  return {
    sessionId: conversation.sessionId,
    guestName: conversation.guestName ?? '',
    guestEmail: conversation.guestEmail ?? '',
    status: conversation.status,
  }
}

export async function listConversations(
  options: { limit?: number; offset?: number } = {},
): Promise<PaginatedList<ConversationListItem>> {
  const limit = clampPageSize(options.limit)
  const offset = Math.max(options.offset ?? 0, 0)

  const [total, conversations] = await Promise.all([
    prisma.conversation.count(),
    prisma.conversation.findMany({
      orderBy: { updatedAt: 'desc' },
      skip: offset,
      take: limit,
    }),
  ])

  const items = await Promise.all(
    conversations.map((conversation) => mapConversationItem(conversation)),
  )

  return {
    items,
    total,
    hasMore: offset + items.length < total,
  }
}

export async function deleteConversation(sessionId: string): Promise<boolean> {
  const conversation = await prisma.conversation.findUnique({ where: { sessionId } })

  if (!conversation) return false

  await prisma.$transaction([
    prisma.chatMessage.deleteMany({ where: { sessionId } }),
    prisma.conversation.delete({ where: { sessionId } }),
  ])

  return true
}

export async function createMessage(
  sessionId: string,
  sender: ChatSender,
  text: string,
): Promise<ChatMessageDTO> {
  const trimmed = text.trim()

  if (!trimmed) {
    throw new Error('Message text is required')
  }

  const message = await prisma.chatMessage.create({
    data: {
      sessionId,
      sender: sender as PrismaChatSender,
      text: trimmed,
    },
  })

  await prisma.conversation.update({
    where: { sessionId },
    data: { status: 'open', updatedAt: new Date() },
  })

  return toMessageDTO(message)
}
