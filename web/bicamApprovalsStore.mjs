/** Disk-backed local bicam approvals (shared by Vite plugin + standalone server). */

import { mkdirSync, readFileSync, renameSync, writeFileSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const LOCAL_STORE_VERSION = 1
export const APPROVALS_API_PATH = '/api/local-bicam/approvals'

const rootDir = fileURLToPath(new URL('.', import.meta.url))
export const APPROVALS_FILE = process.env.BICAM_APPROVALS_FILE
  || join(rootDir, 'data/bicam/local-approvals-2027.json')

export function emptyStore() {
  return {
    version: LOCAL_STORE_VERSION,
    updatedAt: null,
    approvals: {},
  }
}

export function normalizeStore(raw) {
  if (!raw || typeof raw !== 'object' || typeof raw.approvals !== 'object' || raw.approvals == null) {
    throw new Error('Invalid approvals payload: expected { approvals: {} }')
  }
  return {
    version: LOCAL_STORE_VERSION,
    updatedAt: raw.updatedAt || new Date().toISOString(),
    approvals: raw.approvals,
  }
}

export function readApprovalsFile(filePath = APPROVALS_FILE) {
  if (!existsSync(filePath)) return emptyStore()
  try {
    const parsed = JSON.parse(readFileSync(filePath, 'utf8'))
    return normalizeStore(parsed)
  } catch {
    return emptyStore()
  }
}

export function writeApprovalsFile(store, filePath = APPROVALS_FILE) {
  const next = normalizeStore({
    ...store,
    updatedAt: new Date().toISOString(),
  })
  mkdirSync(dirname(filePath), { recursive: true })
  const tmp = `${filePath}.${process.pid}.tmp`
  writeFileSync(tmp, `${JSON.stringify(next, null, 2)}\n`, 'utf8')
  renameSync(tmp, filePath)
  return next
}

function sendJson(res, status, body) {
  const payload = JSON.stringify(body)
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.end(payload)
}

async function readBody(req) {
  const chunks = []
  for await (const chunk of req) chunks.push(chunk)
  if (!chunks.length) return ''
  return Buffer.concat(chunks).toString('utf8')
}

/** Connect-style middleware for Vite (dev + preview) or a tiny http server. */
export function approvalsMiddleware(filePath = APPROVALS_FILE) {
  return async function localBicamApprovals(req, res, next) {
    const url = new URL(req.url || '/', 'http://localhost')
    if (url.pathname !== APPROVALS_API_PATH) {
      if (typeof next === 'function') return next()
      sendJson(res, 404, { error: 'not_found' })
      return
    }

    try {
      if (req.method === 'GET' || req.method === 'HEAD') {
        const store = readApprovalsFile(filePath)
        if (req.method === 'HEAD') {
          res.statusCode = 200
          res.setHeader('Content-Type', 'application/json; charset=utf-8')
          res.setHeader('Cache-Control', 'no-store')
          res.end()
          return
        }
        sendJson(res, 200, {
          ...store,
          backend: 'disk',
          file: filePath,
        })
        return
      }

      if (req.method === 'PUT' || req.method === 'POST') {
        const raw = await readBody(req)
        const parsed = raw ? JSON.parse(raw) : {}
        const saved = writeApprovalsFile(parsed, filePath)
        sendJson(res, 200, {
          ...saved,
          backend: 'disk',
          file: filePath,
        })
        return
      }

      if (req.method === 'OPTIONS') {
        res.statusCode = 204
        res.setHeader('Allow', 'GET, HEAD, PUT, POST, OPTIONS')
        res.end()
        return
      }

      sendJson(res, 405, { error: 'method_not_allowed' })
    } catch (error) {
      sendJson(res, 400, { error: 'bad_request', message: error.message || String(error) })
    }
  }
}

export function bicamApprovalsPlugin(filePath = APPROVALS_FILE) {
  const mount = (server) => {
    server.middlewares.use(approvalsMiddleware(filePath))
  }
  return {
    name: 'bicam-local-approvals',
    configureServer: mount,
    configurePreviewServer: mount,
  }
}
