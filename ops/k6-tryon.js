// FitVerse load test (Phase 27): 200 shoppers ask for an AI try-on at the same moment.
// Every request must be accepted and queued (202), and every picture must come back, with no errors.
//
//   C:\fitverse-tools\k6.exe run -e BASE=http://127.0.0.1:10000 ops/k6-tryon.js
//
// Run it against a test copy with TRYON_URL pointing at ops/mock_gpu.py (or a real GPU you pay for).
// Each virtual shopper has its own address (X-Forwarded-For; the API trusts it behind PROXY_HOPS),
// so per-shopper rate limits behave as they do live. It creates accounts named load-*@example.com.

import http from 'k6/http'
import { check, sleep } from 'k6'
import { Counter, Trend } from 'k6/metrics'
import exec from 'k6/execution'

const BASE = (__ENV.BASE || 'http://127.0.0.1:10000') + '/api/v1'
const SHOPPERS = Number(__ENV.SHOPPERS || 200)
const person = open('../web/e2e/fixtures/person-front-2.jpg', 'b')
const garment = open('../web/e2e/fixtures/garment-shirt.jpg', 'b')

const queuedToDone = new Trend('tryon_queued_to_done_ms', true)
const finished = new Counter('tryon_pictures_returned')

export const options = {
  setupTimeout: '10m',
  scenarios: {
    tryon: { executor: 'per-vu-iterations', vus: SHOPPERS, iterations: 1, maxDuration: '10m' },
  },
  thresholds: {
    http_req_failed: ['rate==0'],                       // not one error, anywhere
    checks: ['rate==1'],
    'http_req_duration{step:submit}': ['p(95)<5000'],   // queueing is quick even with 200 at once
    tryon_pictures_returned: [`count==${SHOPPERS}`],
  },
}

function ip(n) {
  return `49.${36 + Math.floor(n / 250)}.${n % 250}.${(n * 7) % 250 + 2}`
}

function headers(n, cookie, extra = {}) {
  return { 'X-Forwarded-For': `${ip(n)}, 76.76.21.9`, Cookie: cookie || '', ...extra }
}

export function setup() {
  const run = Date.now().toString(36)
  const cookies = []
  for (let n = 0; n < SHOPPERS; n++) {
    const r = http.post(`${BASE}/auth/signup`, JSON.stringify({
      name: 'Load Test', email: `load-${run}-${n}@example.com`, password: 'Saree2026', acceptPrivacy: true,
    }), { headers: { 'Content-Type': 'application/json', ...headers(n) }, tags: { step: 'signup' } })
    if (r.status !== 201) throw new Error(`sign-up ${n} failed: ${r.status} ${r.body}`)
    // the session cookie is Secure; over plain http in a test it is sent by hand
    cookies.push(String(r.headers['Set-Cookie']).split(';')[0])
  }
  return { cookies }
}

export default function (data) {
  const n = exec.vu.idInTest - 1
  const cookie = data.cookies[n]
  const t0 = Date.now()
  const r = http.post(`${BASE}/trial/realistic/jobs`, {
    person: http.file(person, 'person.jpg', 'image/jpeg'),
    garment: http.file(garment, 'garment.jpg', 'image/jpeg'),
    category: 'upper_body', quality: 'fast',
  }, { headers: headers(n, cookie, { 'X-FitVerse': '1' }), tags: { step: 'submit' } })
  if (!check(r, { 'queued (202)': (x) => x.status === 202 })) {
    console.error(`submit ${n}: ${r.status} ${r.body}`)
    return
  }
  const id = r.json('id')
  for (let i = 0; i < 600; i++) {
    sleep(1)
    const s = http.get(`${BASE}/trial/realistic/jobs/${id}`, { headers: headers(n, cookie), tags: { step: 'poll' } })
    if (s.status !== 200) {
      check(s, { 'status read (200)': () => false })
      return
    }
    const st = s.json('status')
    if (st === 'done') {
      check(s, { 'picture returned': (x) => String(x.json('image')).startsWith('data:image/jpeg;base64,') })
      queuedToDone.add(Date.now() - t0)
      finished.add(1)
      return
    }
    if (st === 'failed') {
      check(s, { 'not failed': () => false })
      return
    }
  }
  check(null, { 'finished within 10 min': () => false })
}
