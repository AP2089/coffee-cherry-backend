import type { Coffee, Prisma } from '@prisma/client'
import fs from 'fs/promises'
import path from 'path'
import { prisma } from '../config/prisma'
import { uploadsDir } from '../config/uploads'
import { AppError } from '../middleware/errorHandler'
import type {
  CoffeeWeight,
  CreateCoffeePayload,
  ICoffee,
  ICoffeeLocalizedContent,
  ICoffeeTranslations,
  PaginatedList,
  UpdateCoffeePayload,
} from '../types'

export type CoffeeDTO = ICoffee & { _id: string }

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const ALLOWED_WEIGHTS: CoffeeWeight[] = [250, 500, 1000]
const PAGE_SIZE_DEFAULT = 20
const PAGE_SIZE_MAX = 100

function clampPageSize(limit?: number): number {
  const value = limit ?? PAGE_SIZE_DEFAULT
  return Math.min(Math.max(value, 1), PAGE_SIZE_MAX)
}

function parseTranslations(value: unknown): ICoffeeTranslations | undefined {
  if (!value || typeof value !== 'object') return undefined
  const en = (value as ICoffeeTranslations).en
  if (!en) return undefined
  return {
    en: {
      name: en.name || '',
      country: en.country,
      region: en.region,
      variety: en.variety || '',
      process: en.process,
      altitude: en.altitude || '',
      description: en.description,
      story: en.story,
      flavorNotes: [...(en.flavorNotes || [])],
    },
  }
}

function toCoffeeDTO(coffee: Coffee): CoffeeDTO {
  return {
    _id: coffee.id,
    name: coffee.name,
    slug: coffee.slug,
    country: coffee.country,
    region: coffee.region,
    variety: coffee.variety,
    process: coffee.process,
    altitude: coffee.altitude,
    description: coffee.description,
    story: coffee.story,
    flavorNotes: [...coffee.flavorNotes],
    price: coffee.price,
    weights: [...coffee.weights] as CoffeeWeight[],
    image: coffee.image,
    gallery: [...coffee.gallery],
    stock: coffee.stock,
    translations: parseTranslations(coffee.translations),
    createdAt: coffee.createdAt,
    updatedAt: coffee.updatedAt,
  }
}

function applyTranslation(coffee: CoffeeDTO, locale?: string): CoffeeDTO {
  if (!locale || locale === 'ru') return coffee

  const translation = coffee.translations?.en
  if (!translation?.description) return coffee

  return {
    ...coffee,
    name: translation.name || coffee.name,
    country: translation.country,
    region: translation.region,
    variety: translation.variety || coffee.variety,
    process: translation.process,
    altitude: translation.altitude || coffee.altitude,
    description: translation.description,
    story: translation.story,
    flavorNotes: [...translation.flavorNotes],
  }
}

function normalizeSlug(slug: string): string {
  return slug.trim().toLowerCase()
}

function validateSlug(slug: string): string {
  const normalized = normalizeSlug(slug)

  if (!normalized || !SLUG_PATTERN.test(normalized)) {
    throw new AppError('Slug must contain only lowercase letters, numbers and hyphens', 400)
  }

  return normalized
}

function validateWeights(weights: CoffeeWeight[]): CoffeeWeight[] {
  if (!weights?.length) {
    throw new AppError('At least one weight is required', 400)
  }

  const unique = [...new Set(weights)]

  if (!unique.every((weight) => ALLOWED_WEIGHTS.includes(weight))) {
    throw new AppError('Weights must be 250, 500 or 1000', 400)
  }

  return unique
}

function validateFlavorNotes(flavorNotes: string[]): string[] {
  const notes = flavorNotes.map((note) => note.trim()).filter(Boolean)

  if (!notes.length) {
    throw new AppError('At least one flavor note is required', 400)
  }

  return notes
}

function normalizeLocalizedContent(payload: ICoffeeLocalizedContent): ICoffeeLocalizedContent {
  const country = payload.country?.trim()
  const region = payload.region?.trim()
  const process = payload.process?.trim()
  const description = payload.description?.trim()
  const story = payload.story?.trim()

  if (!country || !region || !process || !description || !story) {
    throw new AppError('Country, region, process, description and story are required', 400)
  }

  return {
    name: payload.name?.trim() || '',
    country,
    region,
    variety: payload.variety?.trim() || '',
    process,
    altitude: payload.altitude?.trim() || '',
    description,
    story,
    flavorNotes: validateFlavorNotes(payload.flavorNotes || []),
  }
}

export async function getAllCoffees(locale?: string): Promise<CoffeeDTO[]> {
  const coffees = await prisma.coffee.findMany({ orderBy: { createdAt: 'asc' } })
  return coffees.map((coffee) => applyTranslation(toCoffeeDTO(coffee), locale))
}

export async function listCoffees(options?: {
  locale?: string
  limit?: number
  offset?: number
}): Promise<PaginatedList<CoffeeDTO>> {
  const limit = clampPageSize(options?.limit)
  const offset = Math.max(options?.offset ?? 0, 0)

  const [items, total] = await Promise.all([
    prisma.coffee.findMany({
      orderBy: { createdAt: 'asc' },
      skip: offset,
      take: limit,
    }),
    prisma.coffee.count(),
  ])

  return {
    items: items.map((coffee) => applyTranslation(toCoffeeDTO(coffee), options?.locale)),
    total,
    hasMore: offset + items.length < total,
  }
}

export async function getCoffeeBySlug(slug: string, locale?: string): Promise<CoffeeDTO> {
  const coffee = await prisma.coffee.findUnique({
    where: { slug: slug.toLowerCase() },
  })

  if (!coffee) {
    throw new AppError(`Coffee "${slug}" not found`, 404)
  }

  return applyTranslation(toCoffeeDTO(coffee), locale)
}

export async function decreaseStock(id: string, quantity: number): Promise<CoffeeDTO> {
  const result = await prisma.coffee.updateMany({
    where: { id, stock: { gte: quantity } },
    data: { stock: { decrement: quantity } },
  })

  if (result.count === 0) {
    throw new AppError('Insufficient stock', 400)
  }

  const coffee = await prisma.coffee.findUnique({ where: { id } })

  if (!coffee) {
    throw new AppError('Insufficient stock', 400)
  }

  return toCoffeeDTO(coffee)
}

export async function updateCoffee(slug: string, payload: UpdateCoffeePayload): Promise<CoffeeDTO> {
  const data: Prisma.CoffeeUpdateInput = {}

  if (payload.name !== undefined) {
    const name = payload.name.trim()
    if (!name) throw new AppError('Name is required', 400)
    data.name = name
  }

  if (payload.country !== undefined) {
    const country = payload.country.trim()
    if (!country) throw new AppError('Country is required', 400)
    data.country = country
  }

  if (payload.region !== undefined) {
    const region = payload.region.trim()
    if (!region) throw new AppError('Region is required', 400)
    data.region = region
  }

  if (payload.variety !== undefined) data.variety = payload.variety.trim()

  if (payload.process !== undefined) {
    const process = payload.process.trim()
    if (!process) throw new AppError('Process is required', 400)
    data.process = process
  }

  if (payload.altitude !== undefined) data.altitude = payload.altitude.trim()

  if (payload.description !== undefined) {
    const description = payload.description.trim()
    if (!description) throw new AppError('Description is required', 400)
    data.description = description
  }

  if (payload.story !== undefined) {
    const story = payload.story.trim()
    if (!story) throw new AppError('Story is required', 400)
    data.story = story
  }

  if (payload.flavorNotes !== undefined) {
    data.flavorNotes = validateFlavorNotes(payload.flavorNotes)
  }

  if (payload.price !== undefined) {
    if (typeof payload.price !== 'number' || payload.price < 0) {
      throw new AppError('Price must be a non-negative number', 400)
    }
    data.price = payload.price
  }

  if (payload.stock !== undefined) {
    if (typeof payload.stock !== 'number' || payload.stock < 0) {
      throw new AppError('Stock must be a non-negative number', 400)
    }
    data.stock = payload.stock
  }

  if (payload.weights !== undefined) {
    data.weights = validateWeights(payload.weights)
  }

  if (payload.image !== undefined) {
    const image = payload.image.trim()
    data.image = image
    if (!image && payload.gallery === undefined) {
      data.gallery = []
    }
  }

  if (payload.gallery !== undefined) {
    data.gallery = payload.gallery.map((item) => item.trim()).filter(Boolean)
  }

  if (payload.translations?.en) {
    data.translations = {
      en: normalizeLocalizedContent(payload.translations.en),
    } as unknown as Prisma.InputJsonValue
  }

  if (!Object.keys(data).length) {
    throw new AppError('No fields to update', 400)
  }

  try {
    const coffee = await prisma.coffee.update({
      where: { slug: slug.toLowerCase() },
      data,
    })
    return toCoffeeDTO(coffee)
  } catch {
    throw new AppError(`Coffee "${slug}" not found`, 404)
  }
}

export async function createCoffee(payload: CreateCoffeePayload): Promise<CoffeeDTO> {
  const slug = validateSlug(payload.slug)
  const name = payload.name?.trim()
  const country = payload.country?.trim()
  const region = payload.region?.trim()
  const variety = payload.variety?.trim()
  const process = payload.process?.trim()
  const altitude = payload.altitude?.trim()
  const description = payload.description?.trim()
  const story = payload.story?.trim()

  if (!name) throw new AppError('Name is required', 400)
  if (!country) throw new AppError('Country is required', 400)
  if (!region) throw new AppError('Region is required', 400)
  if (!variety) throw new AppError('Variety is required', 400)
  if (!process) throw new AppError('Process is required', 400)
  if (!altitude) throw new AppError('Altitude is required', 400)
  if (!description) throw new AppError('Description is required', 400)
  if (!story) throw new AppError('Story is required', 400)

  if (typeof payload.price !== 'number' || payload.price < 0) {
    throw new AppError('Price must be a non-negative number', 400)
  }

  const stock = payload.stock ?? 0
  if (typeof stock !== 'number' || stock < 0) {
    throw new AppError('Stock must be a non-negative number', 400)
  }

  const weights = validateWeights(payload.weights)
  const flavorNotes = validateFlavorNotes(payload.flavorNotes)
  const image = payload.image?.trim() || `/images/${slug}.jpg`
  const gallery = payload.gallery?.length
    ? payload.gallery.map((item) => item.trim()).filter(Boolean)
    : [image]

  const existing = await prisma.coffee.findUnique({ where: { slug } })
  if (existing) {
    throw new AppError(`Coffee with slug "${slug}" already exists`, 409)
  }

  const translations: ICoffeeTranslations | undefined = payload.translations?.en
    ? { en: normalizeLocalizedContent(payload.translations.en) }
    : undefined

  const coffee = await prisma.coffee.create({
    data: {
      slug,
      name,
      country,
      region,
      variety,
      process,
      altitude,
      description,
      story,
      flavorNotes,
      price: payload.price,
      weights,
      image,
      gallery,
      stock,
      translations: translations ? (translations as unknown as Prisma.InputJsonValue) : undefined,
    },
  })

  return toCoffeeDTO(coffee)
}

async function deleteImageFile(imagePath: string): Promise<void> {
  if (!imagePath.startsWith('/images/')) return

  const filename = path.basename(imagePath)

  if (!/^[\w.-]+\.(?:jpe?g|png|webp)$/i.test(filename)) return

  await fs.unlink(path.join(uploadsDir, filename)).catch(() => {})
}

export async function deleteCoffeeImage(slug: string): Promise<CoffeeDTO> {
  const coffee = await prisma.coffee.findUnique({
    where: { slug: normalizeSlug(slug) },
  })

  if (!coffee) {
    throw new AppError(`Coffee "${slug}" not found`, 404)
  }

  const filesToDelete = new Set<string>([coffee.image, ...coffee.gallery])

  const updated = await prisma.coffee.update({
    where: { id: coffee.id },
    data: { image: '', gallery: [] },
  })

  await Promise.all([...filesToDelete].map((imagePath) => deleteImageFile(imagePath)))

  return toCoffeeDTO(updated)
}

export async function deleteCoffee(slug: string): Promise<void> {
  try {
    await prisma.coffee.delete({
      where: { slug: normalizeSlug(slug) },
    })
  } catch {
    throw new AppError(`Coffee "${slug}" not found`, 404)
  }
}
