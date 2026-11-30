import { execFileSync } from 'node:child_process'
import { setTimeout as sleep } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'

const menu = new URL('https://thegoldline.github.io/cafe-alshaeb-menu/')
const stateRef = 'refs/heads/indexnow/state'
const requestOptions = () => ({ redirect: 'manual', signal: AbortSignal.timeout(6000) })
const git = (args, input) => execFileSync('git', args, { input, encoding: 'utf8' }).trim()

function state() {
  if (!git(['ls-remote', '--refs', 'origin', stateRef])) return undefined
  git(['fetch', '--quiet', '--no-tags', 'origin', stateRef])
  return { parent: git(['rev-parse', 'FETCH_HEAD']), digest: git(['show', 'FETCH_HEAD:fingerprint']) }
}

function saveObservation(observation, digest) {
  const blob = git(['hash-object', '-w', '--stdin'], `${digest}\n`)
  const tree = git(['mktree'], `100644 blob ${blob}\tfingerprint\n`)
  const parent = observation ? ['-p', observation.parent] : []
  const message = observation ? 'Record live menu content change' : 'Baseline live menu without submitting'
  const commit = git(['-c', 'user.name=github-actions[bot]', '-c', 'user.email=41898282+github-actions[bot]@users.noreply.github.com', 'commit-tree', tree, ...parent, '-m', message])
  // An out-of-date writer fails the push, so only one run can submit the observed change.
  git(['push', '--quiet', 'origin', `${commit}:${stateRef}`])
}

export async function submit(payload, { fetcher = fetch, delay = sleep } = {}) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    let response
    try {
      response = await fetcher('https://api.indexnow.org/indexnow', {
        ...requestOptions(), method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
        body: JSON.stringify(payload),
      })
      console.log(`IndexNow attempt ${attempt}: HTTP ${response.status}, ${payload.urlList.length} URL(s).`)
    } catch (error) {
      console.warn(`IndexNow attempt ${attempt}: ${error.name}.`)
    }
    if (response?.status === 200 || response?.status === 202) return
    const temporary = !response || response.status === 429 || response.status >= 500
    if (!temporary || attempt === 3) throw new Error(`IndexNow submission failed (${response?.status ?? 'network error'}).`)
    const retryAfter = response?.headers.get('retry-after')
    const retryMs = retryAfter && (/^\d+$/.test(retryAfter) ? Number(retryAfter) * 1000 : Date.parse(retryAfter) - Date.now())
    if (retryMs > 30000) throw new Error('IndexNow requested a retry outside the workflow retry window.')
    await delay(Math.max(attempt * 2000, retryMs || 0))
  }
}

export function permitsMenu(robotsStatus, robots, responseHeader, html) {
  if (robotsStatus !== 404 && robotsStatus !== 410) {
    if (robotsStatus !== 200) return false
    // Conservatively skip if any crawler group disallows a path matching this menu.
    for (const match of robots.matchAll(/^[ \t]*disallow[ \t]*:[ \t]*([^#\r\n]*)/gim)) {
      const path = match[1].trim()
      if (path.includes('*') || path.includes('$') || (path && menu.pathname.startsWith(path))) return false
    }
  }
  if (/\b(?:noindex|none)\b/i.test(responseHeader ?? '')) return false
  for (const [tag] of html.matchAll(/<meta\b[^>]*>/gi)) {
    if (/\bname\s*=\s*["']?(?:robots|bingbot|yandex|naverbot|yeti)["'\s>]/i.test(tag) && /\b(?:noindex|none)\b/i.test(tag)) return false
  }
  for (const [tag] of html.matchAll(/<link\b[^>]*>/gi)) {
    if (!/\brel\s*=\s*["']?canonical["'\s>]/i.test(tag)) continue
    const href = tag.match(/\bhref\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i)?.slice(1).find(Boolean)
    if (!href || new URL(href, menu).href !== menu.href) return false
  }
  return true
}

async function main() {
  const key = process.env.INDEXNOW_KEY?.trim()
  const sha = process.env.INDEXNOW_DEPLOY_SHA
  if (!key || !/^[a-z0-9-]{8,128}$/i.test(key)) return console.log('IndexNow skipped because the key is unset or invalid.')
  if (!/^[a-f0-9]{40}$/.test(sha ?? '')) throw new Error('Missing Pages deployment revision.')

  const keyLocation = new URL(`${key}.txt`, menu).href
  const content = new URL('indexnow-content.txt', menu)
  let digest
  for (let attempt = 0; attempt < 5; attempt++) {
    const marker = await fetch(content, requestOptions())
    if (marker.ok) digest = (await marker.text()).trim().match(new RegExp(`^${sha} ([a-f0-9]{64})$`))?.[1]
    if (digest) break
    await sleep(2500)
  }
  if (!digest) return console.log('IndexNow skipped because this revision is no longer live or its marker is unavailable.')
  const [proof, page, robots] = await Promise.all([fetch(keyLocation, requestOptions()), fetch(menu, requestOptions()), fetch(new URL('/robots.txt', menu), requestOptions())])
  if (proof.status !== 200 || (await proof.text()).trim() !== key) throw new Error(`IndexNow proof check failed (HTTP ${proof.status}).`)
  if (page.status !== 200 || !permitsMenu(robots.status, await robots.text(), page.headers.get('x-robots-tag'), await page.text())) {
    throw new Error('Live menu does not pass the public indexing checks.')
  }
  const previous = state()
  if (previous?.digest === digest) return console.log('Public menu content is unchanged. Submitted 0 URLs.')

  // Reserve this content revision before a POST. An interrupted/ambiguous run cannot replay it.
  saveObservation(previous, digest)
  if (!previous) return console.log('Recorded the first live baseline. Submitted 0 URLs.')
  await submit({ host: menu.host, key, keyLocation, urlList: [menu.href] })
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error.message)
    process.exitCode = 1
  })
}
