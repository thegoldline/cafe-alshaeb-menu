import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { categories, items } from '../src/data/menu.ts'
import { siteConfig } from '../src/config/site.ts'

const key = process.env.INDEXNOW_KEY?.trim()
if (!key) {
  console.log('IndexNow is disabled because INDEXNOW_KEY is unset.')
  process.exit(0)
}
if (!/^[a-z0-9-]{8,128}$/i.test(key) || !/^[a-f0-9]{40}$/.test(process.env.GITHUB_SHA ?? '')) {
  console.warn('Skipped IndexNow verification files because key or deployment revision is invalid.')
  process.exit(0)
}

const ordered = (entries) => entries.slice().sort((a, b) => a.displayOrder - b.displayOrder)
const { name, tagline, currency, serviceNote, contact, address, openingHours, social } = siteConfig
const publicItems = await Promise.all(ordered(items).filter((item) => item.available).map(async (item) => ({
  category: item.category,
  name: item.name,
  description: item.description,
  variants: item.variants.map(({ label, price }) => ({ label, price })),
  options: item.options,
  note: item.note,
  image: item.image ? createHash('sha256').update(await readFile(new URL(`../dist/${item.image.replace(/^\//, '')}`, import.meta.url))).digest('hex') : undefined,
  imageAlt: item.image ? item.imageAlt : undefined,
})))
const content = {
  sections: ordered(categories).map(({ name }) => name),
  items: publicItems,
  venue: {
    name, tagline, currency, serviceNote, openingHours,
    contact: Object.fromEntries(Object.entries(contact).map(([channel, value]) => [channel, value.enabled ? value.value.trim() : ''])),
    address: { ar: address.ar, en: address.en, map: address.ar.trim() || address.en.trim() ? address.mapUrl : '' },
    social: Object.fromEntries(Object.entries(social).map(([channel, value]) => [channel, value.trim()])),
  },
}
const fingerprint = createHash('sha256').update(JSON.stringify(content)).digest('hex')
await writeFile(`dist/${key}.txt`, key)
await writeFile('dist/indexnow-content.txt', `${process.env.GITHUB_SHA} ${fingerprint}\n`)
