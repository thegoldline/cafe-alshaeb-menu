import assert from 'node:assert/strict'
import { test } from 'node:test'
import { permitsMenu, submit } from './indexnow-submit.mjs'

test('rejects blocked or noncanonical menu pages', () => {
  assert.equal(permitsMenu(404, '', null, '<title>Menu</title>'), true)
  assert.equal(permitsMenu(200, 'User-agent: *\nDisallow:\nAllow: /', null, ''), true)
  assert.equal(permitsMenu(200, 'User-agent: *\nDisallow: /cafe-alshaeb-menu/', null, ''), false)
  assert.equal(permitsMenu(404, '', 'bingbot: noindex', ''), false)
  assert.equal(permitsMenu(404, '', null, '<meta content="noindex" name="robots">'), false)
  assert.equal(permitsMenu(404, '', null, '<link rel="canonical" href="https://another.invalid/menu">'), false)
})

const payload = { host: 'example.com', key: 'example-key', keyLocation: 'https://example.com/example-key.txt', urlList: ['https://example.com/menu'] }

test('posts one scoped batch, obeys Retry-After, and stops on acceptance', async () => {
  let requests = 0
  const delays = []
  await submit(payload, {
    fetcher: async (url, options) => {
      assert.equal(url, 'https://api.indexnow.org/indexnow')
      assert.equal(options.redirect, 'manual')
      assert.equal(options.method, 'POST')
      assert.deepEqual(JSON.parse(options.body), payload)
      requests++
      return requests === 1 ? new Response('', { status: 429, headers: { 'Retry-After': '3' } }) : new Response('', { status: 202 })
    },
    delay: async (ms) => { delays.push(ms) },
  })
  assert.equal(requests, 2)
  assert.deepEqual(delays, [3000])
})

test('aborts on an invalid key and caps temporary retries', async () => {
  for (const [status, tries] of [[403, 1], [503, 3]]) {
    let requests = 0
    await assert.rejects(submit(payload, {
      fetcher: async () => { requests++; return new Response('', { status }) },
      delay: async () => {},
    }), new RegExp(`${status}`))
    assert.equal(requests, tries)
  }
})
