const { spawn } = require('node:child_process')
const electron = require('electron')

// Some shells and tools set this to run Electron as plain Node.js. That mode
// removes Electron's main-process APIs, so clear it for the desktop app.
const env = { ...process.env }
delete env.ELECTRON_RUN_AS_NODE

const child = spawn(electron, ['.', ...process.argv.slice(2)], { env, stdio: 'inherit' })

child.on('error', (error) => {
  console.error('Failed to start Electron:', error)
  process.exitCode = 1
})

child.on('close', (code, signal) => {
  if (signal) {
    console.error(`Electron exited from signal ${signal}`)
    process.exitCode = 1
  } else {
    process.exitCode = code ?? 1
  }
})
