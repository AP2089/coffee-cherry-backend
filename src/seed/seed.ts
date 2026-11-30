import { connectDatabase, prisma } from '../config/prisma'
import { hashPassword } from '../utils/password'
import { coffeesSeed } from './data'
import { coffeeTranslationsSeed } from './translations'
import { usersSeed } from './users'

async function seed(): Promise<void> {
  await connectDatabase()

  let upserted = 0

  for (const coffee of coffeesSeed) {
    const translation = coffeeTranslationsSeed.find((item) => item.slug === coffee.slug)
    const enFields = translation ? (({ slug: _, ...rest }) => rest)(translation) : undefined

    const translations = translation ? ({ en: enFields } as object) : undefined

    await prisma.coffee.upsert({
      where: { slug: coffee.slug },
      create: {
        ...coffee,
        translations,
      },
      update: {
        ...coffee,
        translations,
      },
    })
    upserted += 1
    console.log(`[seed] upserted coffee: ${coffee.slug}`)
  }

  console.log(`[seed] done — ${upserted} coffees`)

  let usersUpserted = 0

  for (const user of usersSeed) {
    await prisma.user.upsert({
      where: { username: user.username },
      create: {
        username: user.username,
        passwordHash: hashPassword(user.password),
        role: user.role,
      },
      update: {
        passwordHash: hashPassword(user.password),
        role: user.role,
      },
    })
    usersUpserted += 1
    console.log(`[seed] upserted user: ${user.username} (${user.role})`)
  }

  console.log(`[seed] done — ${usersUpserted} users`)
  await prisma.$disconnect()
  process.exit(0)
}

seed().catch(async (error) => {
  console.error('[seed] failed', error)
  await prisma.$disconnect()
  process.exit(1)
})
