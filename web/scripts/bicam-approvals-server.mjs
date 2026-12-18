#!/usr/bin/env node
/** Disk store for local bicam approvals (dev standalone or VPS sidecar). */

import { createServer } from 'node:http'
import {
  APPROVALS_API_PATH,
  APPROVALS_FILE,
  approvalsMiddleware,
} from '../bicamApprovalsStore.mjs'

const port = Number(process.env.BICAM_APPROVALS_PORT || 5191)
const host = process.env.BICAM_APPROVALS_HOST || '127.0.0.1'
const handler = approvalsMiddleware(APPROVALS_FILE)

const server = createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, PUT, POST, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
  if (req.method === 'OPTIONS') {
    res.statusCode = 204
    res.end()
    return
  }
  handler(req, res, () => {
    res.statusCode = 404
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.end(JSON.stringify({
      error: 'not_found',
      message: `Only ${APPROVALS_API_PATH} is served`,
    }))
  })
})

server.listen(port, host, () => {
  console.log(`[bicam-approvals] ${host}:${port}${APPROVALS_API_PATH}`)
  console.log(`[bicam-approvals] file ${APPROVALS_FILE}`)
})
