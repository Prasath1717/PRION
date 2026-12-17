import { spawn } from 'node:child_process'

const apiPort = process.env.API_PORT || '3001'
const childEnvironment = { ...process.env, API_PORT: apiPort }
const children = [
  spawn(process.execPath, ['server.mjs', '--api-only'], { env: childEnvironment, stdio: 'inherit' }),
  spawn(process.execPath, ['node_modules/vite/bin/vite.js'], { env: childEnvironment, stdio: 'inherit' }),
]

let stopping = false

function stop(code) {
  if (stopping) return
  stopping = true
  process.exitCode = code
  for (const child of children) {
    if (child.exitCode === null) child.kill()
  }
}

for (const child of children) {
  child.on('error', error => {
    console.error('Could not start a development process:', error)
    stop(1)
  })
  child.on('exit', code => {
    if (!stopping) stop(code ?? 1)
  })
}

process.on('SIGINT', () => stop(0))
process.on('SIGTERM', () => stop(0))
