import { createServer } from 'node:http'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.dirname(fileURLToPath(import.meta.url))
const distDirectory = path.join(root, 'dist')
const apiOnly = process.argv.includes('--api-only')
const model = process.env.MODEL?.trim() || 'meta/llama-3.1-8b-instruct'
const maxBodyBytes = 256 * 1024
const maxMessages = 40
const maxMessageCharacters = 10_000

class RequestError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

function respondJson(response, status, value) {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  })
  response.end(JSON.stringify(value))
}

async function readJsonBody(request) {
  const chunks = []
  let size = 0

  for await (const chunk of request) {
    size += chunk.length
    if (size > maxBodyBytes) throw new RequestError(413, 'The message history is too large.')
    chunks.push(chunk)
  }

  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    throw new RequestError(400, 'Request body must be valid JSON.')
  }
}

function validateMessages(value) {
  if (!Array.isArray(value) || value.length === 0 || value.length > maxMessages) {
    throw new RequestError(400, `Send between 1 and ${maxMessages} messages.`)
  }

  const messages = value.map((message, index) => {
    if (
      typeof message !== 'object' ||
      message === null ||
      (message.role !== 'user' && message.role !== 'assistant') ||
      typeof message.content !== 'string' ||
      message.content.trim().length === 0 ||
      message.content.length > maxMessageCharacters
    ) {
      throw new RequestError(400, `Message ${index + 1} is invalid or too long.`)
    }

    return { role: message.role, content: message.content }
  })

  if (messages[messages.length - 1].role !== 'user') {
    throw new RequestError(400, 'The last message must be from the user.')
  }

  return messages
}

async function handleChat(request, response) {
  if (!process.env.NVIDIA_API_KEY) {
    respondJson(response, 503, { error: 'Add NVIDIA_API_KEY to your local .env file to enable AI chat.' })
    return
  }

  if (!request.headers['content-type']?.includes('application/json')) {
    throw new RequestError(415, 'Content-Type must be application/json.')
  }

  const body = await readJsonBody(request)
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw new RequestError(400, 'Request body must be a JSON object.')
  }
  const messages = validateMessages(body.messages)

  let providerResponse
  try {
    providerResponse = await fetch('https://integrate.api.nvidia.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${process.env.NVIDIA_API_KEY}`,
      },
      body: JSON.stringify({
        model,
        max_tokens: 2048,
        stream: false,
        messages: [
          { role: 'system', content: 'You are Prion, a helpful, clear, and thoughtful AI assistant. Be honest about uncertainty.' },
          ...messages,
        ],
      }),
      signal: AbortSignal.timeout(60_000),
    })
  } catch (error) {
    if (error?.name === 'TimeoutError' || error?.name === 'AbortError') {
      throw new RequestError(504, 'The AI request timed out. Please try again.')
    }
    console.error('Could not reach the NVIDIA NIM API:', error)
    throw new RequestError(502, 'Could not reach NVIDIA NIM. Check your connection and try again.')
  }

  if (!providerResponse.ok) {
    if (providerResponse.status === 401 || providerResponse.status === 403) {
      throw new RequestError(502, 'NVIDIA rejected the API key. Check NVIDIA_API_KEY in your .env file.')
    }
    if (providerResponse.status === 429) {
      throw new RequestError(502, 'NVIDIA rate limit reached. Wait a moment and try again.')
    }
    throw new RequestError(502, `NVIDIA returned an error (${providerResponse.status}). Check MODEL in your .env file and try again.`)
  }

  let result
  try {
    result = await providerResponse.json()
  } catch {
    throw new RequestError(502, 'NVIDIA returned an unreadable response.')
  }

  const content = result?.choices?.[0]?.message?.content
  const reply = typeof content === 'string' ? content.trim() : ''

  if (!reply) throw new RequestError(502, 'NVIDIA returned no text. Please try again.')
  respondJson(response, 200, { reply })
}

const contentTypes = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
}

async function serveApp(request, response, pathname) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    throw new RequestError(405, 'Method not allowed.')
  }

  let decodedPath
  try {
    decodedPath = decodeURIComponent(pathname)
  } catch {
    throw new RequestError(400, 'Invalid URL path.')
  }

  const relativePath = decodedPath.replace(/^[/\\]+/, '') || 'index.html'
  let filePath = path.resolve(distDirectory, relativePath)
  const relativeFilePath = path.relative(distDirectory, filePath)
  if (relativeFilePath === '..' || relativeFilePath.startsWith(`..${path.sep}`) || path.isAbsolute(relativeFilePath)) {
    throw new RequestError(403, 'Invalid file path.')
  }

  try {
    const stat = await fs.stat(filePath)
    if (!stat.isFile()) filePath = path.join(distDirectory, 'index.html')
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error
    filePath = path.join(distDirectory, 'index.html')
  }

  const content = await fs.readFile(filePath)
  response.writeHead(200, {
    'Content-Type': contentTypes[path.extname(filePath)] || 'application/octet-stream',
    'Cache-Control': filePath.includes(`${path.sep}assets${path.sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache',
    'X-Content-Type-Options': 'nosniff',
  })
  response.end(request.method === 'HEAD' ? undefined : content)
}

const server = createServer((request, response) => {
  const url = new URL(request.url || '/', 'http://localhost')

  const handleRequest = async () => {
    if (url.pathname === '/api/status' && request.method === 'GET') {
      respondJson(response, 200, { configured: Boolean(process.env.NVIDIA_API_KEY), model })
      return
    }

    if (url.pathname === '/api/chat') {
      if (request.method !== 'POST') throw new RequestError(405, 'Use POST to send a chat message.')
      await handleChat(request, response)
      return
    }

    if (url.pathname.startsWith('/api/')) {
      respondJson(response, 404, { error: 'API route not found.' })
      return
    }

    if (apiOnly) {
      respondJson(response, 404, { error: 'Not found.' })
      return
    }

    await serveApp(request, response, url.pathname)
  }

  handleRequest().catch(error => {
    if (response.headersSent) {
      response.destroy(error)
      return
    }
    if (!(error instanceof RequestError)) console.error('Request failed:', error)
    respondJson(response, error instanceof RequestError ? error.status : 500, {
      error: error instanceof RequestError ? error.message : 'The server could not complete the request.',
    })
  })
})

const port = Number(apiOnly ? process.env.API_PORT || 3001 : process.env.PORT || 3000)
const host = process.env.HOST || '127.0.0.1'

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('PORT must be a valid TCP port.')
}

server.listen(port, host, () => {
  console.log(`Prion ${apiOnly ? 'API' : 'server'} listening on http://${host}:${port}`)
})

let shuttingDown = false
function shutdown() {
  if (shuttingDown) return
  shuttingDown = true
  process.exitCode = 0
  server.close(error => {
    if (error) {
      console.error('Could not shut down the server cleanly:', error)
      process.exitCode = 1
    }
  })
}

process.once('SIGINT', shutdown)
process.once('SIGTERM', shutdown)
