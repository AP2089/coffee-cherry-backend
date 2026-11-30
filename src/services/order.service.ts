import type { Order, OrderStatus as PrismaOrderStatus } from '@prisma/client'
import { type Prisma } from '@prisma/client'
import { prisma } from '../config/prisma'
import { AppError } from '../middleware/errorHandler'
import { decreaseStock, getCoffeeBySlug } from './coffee.service'
import type {
  CoffeeWeight,
  CreateOrderPayload,
  ICustomer,
  IOrder,
  IOrderItem,
  OrderStatus,
  PaginatedList,
  UpdateOrderPayload,
} from '../types'

export type OrderDTO = IOrder & { _id: string }

const WEIGHT_MULTIPLIER: Record<CoffeeWeight, number> = {
  250: 1,
  500: 1.9,
  1000: 3.6,
}

const PAGE_SIZE_DEFAULT = 20
const PAGE_SIZE_MAX = 100

function clampPageSize(limit?: number): number {
  const value = limit ?? PAGE_SIZE_DEFAULT
  return Math.min(Math.max(value, 1), PAGE_SIZE_MAX)
}

function calcItemPrice(basePrice: number, weight: CoffeeWeight): number {
  return Math.round(basePrice * WEIGHT_MULTIPLIER[weight])
}

function toOrderDTO(order: Order): OrderDTO {
  return {
    _id: order.id,
    items: order.items as unknown as IOrderItem[],
    customer: order.customer as unknown as ICustomer,
    totalPrice: order.totalPrice,
    status: order.status as OrderStatus,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
  }
}

export async function createOrder(payload: CreateOrderPayload): Promise<OrderDTO> {
  if (!payload.items?.length) {
    throw new AppError('Order must contain at least one item', 400)
  }

  if (!payload.customer) {
    throw new AppError('Customer data is required', 400)
  }

  const orderItems: IOrderItem[] = []

  for (const item of payload.items) {
    if (!item.slug || !item.weight || !item.quantity || item.quantity < 1) {
      throw new AppError('Invalid order item', 400)
    }

    const coffee = await getCoffeeBySlug(item.slug)

    if (coffee.stock < item.quantity) {
      throw new AppError(`Insufficient stock for ${coffee.name}`, 400)
    }

    if (!coffee.weights.includes(item.weight)) {
      throw new AppError(`Weight ${item.weight}g is not available for ${coffee.name}`, 400)
    }

    orderItems.push({
      coffeeId: coffee._id,
      slug: coffee.slug,
      name: coffee.name,
      weight: item.weight,
      quantity: item.quantity,
      price: calcItemPrice(coffee.price, item.weight),
    })
  }

  const totalPrice = orderItems.reduce((sum, item) => sum + item.price * item.quantity, 0)

  for (const item of orderItems) {
    await decreaseStock(item.coffeeId, item.quantity)
  }

  const order = await prisma.order.create({
    data: {
      items: orderItems as unknown as Prisma.InputJsonValue,
      customer: {
        name: payload.customer.name.trim(),
        phone: payload.customer.phone.trim(),
        email: payload.customer.email.trim().toLowerCase(),
        city: payload.customer.city.trim(),
        address: payload.customer.address.trim(),
        comment: payload.customer.comment?.trim() || '',
      },
      totalPrice,
      status: 'pending',
    },
  })

  return toOrderDTO(order)
}

export async function getOrderById(id: string): Promise<OrderDTO> {
  const order = await prisma.order.findUnique({ where: { id } })

  if (!order) {
    throw new AppError('Order not found', 404)
  }

  return toOrderDTO(order)
}

export async function listOrders(options?: {
  limit?: number
  offset?: number
  status?: OrderStatus
}): Promise<PaginatedList<OrderDTO>> {
  const limit = clampPageSize(options?.limit)
  const offset = Math.max(options?.offset ?? 0, 0)
  const where = options?.status ? { status: options.status as PrismaOrderStatus } : {}

  const [items, total] = await Promise.all([
    prisma.order.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: offset,
      take: limit,
    }),
    prisma.order.count({ where }),
  ])

  return {
    items: items.map((item) => toOrderDTO(item)),
    total,
    hasMore: offset + items.length < total,
  }
}

export async function updateOrder(id: string, payload: UpdateOrderPayload): Promise<OrderDTO> {
  const allowed: OrderStatus[] = ['pending', 'confirmed', 'shipped', 'delivered', 'cancelled']

  if (payload.status && !allowed.includes(payload.status)) {
    throw new AppError('Invalid order status', 400)
  }

  try {
    const order = await prisma.order.update({
      where: { id },
      data: { status: payload.status as PrismaOrderStatus },
    })
    return toOrderDTO(order)
  } catch {
    throw new AppError('Order not found', 404)
  }
}
