const { app, BrowserWindow, dialog, ipcMain, net: electronNet, protocol, utilityProcess } = require('electron')
const path = require('path')
const fs = require('fs')
const { pathToFileURL } = require('url')
const http = require('http')
const net = require('net')
const { normalizeApiBase } = require('./endpointConfig.cjs')
const isDev = !app.isPackaged
const appTitle = 'SDMS | Smart Discount Management System'
const apiPort = 4000
const apiModeUrl = `http://127.0.0.1:${apiPort}/api/mode`
const apiServiceId = 'sdms-local-api-v1'
let apiChild = null
let ownsApiChild = false
let endpointSetupWindow = null
let remoteApiBase = null
app.setName(appTitle)
if (process.platform === 'win32') app.setAppUserModelId('com.sdms.desktop')
app.setPath('userData', path.join(app.getPath('appData'), 'SDMS'))
protocol.registerSchemesAsPrivileged([{
  scheme: 'sdms',
  privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true }
}])

const hasSingleInstanceLock = app.requestSingleInstanceLock()
if (!hasSingleInstanceLock) app.quit()

function getApiMode(timeoutMs = 700) {
  return new Promise((resolve, reject) => {
    const request = http.get(apiModeUrl, { timeout: timeoutMs }, response => {
      let body = ''
      response.setEncoding('utf8')
      response.on('data', chunk => { body += chunk })
      response.on('end', () => {
        try { resolve({ status: response.statusCode, value: JSON.parse(body) }) }
        catch { reject(new Error('The local API returned an invalid response.')) }
      })
    })
    request.on('timeout', () => request.destroy(new Error('Local API request timed out.')))
    request.on('error', reject)
  })
}

function isApiPortOccupied(timeoutMs = 350) {
  return new Promise(resolve => {
    const socket = net.connect({ host: '127.0.0.1', port: apiPort })
    socket.setTimeout(timeoutMs)
    socket.once('connect', () => { socket.destroy(); resolve(true) })
    socket.once('timeout', () => { socket.destroy(); resolve(true) })
    socket.once('error', error => resolve(error.code !== 'ECONNREFUSED'))
  })
}

function waitForApi(child, timeoutMs = 12000) {
  return new Promise((resolve, reject) => {
    const started = Date.now()
    let settled = false
    let childExited = false
    const finish = (error, value) => {
      if (settled) return
      settled = true
      clearInterval(timer)
      error ? reject(error) : resolve(value)
    }
    const timer = setInterval(async () => {
      if (childExited) return finish(new Error('The SDMS API stopped during startup.'))
      try {
        const result = await getApiMode()
        if (result.status === 200 && result.value?.service === apiServiceId) return finish(null, result.value)
      } catch {}
      if (Date.now() - started >= timeoutMs) finish(new Error('The SDMS API did not become ready in time.'))
    }, 200)
    child.once('error', (type, location) => finish(new Error(`The SDMS API utility process failed (${type}).`)))
    child.once('exit', code => { childExited = true; if (!settled) finish(new Error(code === 0 ? 'The SDMS API exited before becoming ready.' : 'The SDMS API exited before becoming ready.')) })
  })
}

async function ensureApiBackend() {
  if (!isDev) return
  try {
    const existing = await getApiMode()
    if (existing.status === 200 && existing.value?.service === apiServiceId) return
    throw new Error('Port 4000 is serving a process that is not the SDMS API. Close it before starting SDMS.')
  } catch (error) {
    if (!/ECONNREFUSED/.test(String(error.cause?.code || error.code || ''))) {
      if (/not the SDMS API/.test(error.message)) throw error
      if (await isApiPortOccupied()) throw new Error('Port 4000 is occupied by an unverified process. SDMS will not start a duplicate API.')
    }
  }

  const appRoot = app.getAppPath()
  const serverEntry = path.join(appRoot, 'backend', 'src', 'index.cjs')
  if (!fs.existsSync(serverEntry)) throw new Error('The local development API files are missing.')

  const configFile = path.resolve(__dirname, '../../.env')
  const env = {
    ...process.env,
    PORT: String(apiPort),
    SDMS_DATA_MODE: 'ORACLE',
    SDMS_ENV_FILE: configFile
  }
  apiChild = utilityProcess.fork(serverEntry, [], {
    cwd: path.resolve(__dirname, '..'),
    env,
    serviceName: 'SDMS API',
    stdio: 'ignore'
  })
  ownsApiChild = true
  await waitForApi(apiChild)
}

const endpointConfigFile = () => path.join(app.getPath('userData'), 'api-config.json')

function readRemoteApiBase() {
  try {
    const value = JSON.parse(fs.readFileSync(endpointConfigFile(), 'utf8')).apiBase
    return normalizeApiBase(value)
  } catch { return null }
}

function openEndpointSetup() {
  if (endpointSetupWindow && !endpointSetupWindow.isDestroyed()) {
    endpointSetupWindow.focus()
    return
  }
  endpointSetupWindow = new BrowserWindow({
    width: 580, height: 650, minWidth: 400, minHeight: 560,
    title: 'Connect SDMS',
    icon: path.join(__dirname, 'assets', 'sdms.ico'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'endpoint-setup-preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      devTools: false
    }
  })
  endpointSetupWindow.removeMenu()
  endpointSetupWindow.on('closed', () => { endpointSetupWindow = null })
  endpointSetupWindow.loadFile(path.join(__dirname, 'endpoint-setup.html'))
}

ipcMain.handle('sdms:endpoint:get', () => readRemoteApiBase() || '')
ipcMain.handle('sdms:endpoint:test', async (_event, value) => {
  let timer
  try {
    const apiBase = normalizeApiBase(value)
    const controller = new AbortController()
    timer = setTimeout(() => controller.abort(), 6000)
    const response = await electronNet.fetch(`${apiBase}/health`, { signal: controller.signal })
    if (!response.url.startsWith('https://') || !response.ok) {
      return { ok: false, message: 'The HTTPS API or its Oracle database is unavailable.' }
    }
    const health = await response.json()
    if (health.status !== 'connected') return { ok: false, message: 'The API is reachable, but its Oracle database is unavailable.' }
    return { ok: true, message: 'Secure API and Oracle connection verified.' }
  } catch {
    return { ok: false, message: 'Could not verify the HTTPS API. Check the address, certificate, network, and server status.' }
  } finally { if (timer) clearTimeout(timer) }
})
ipcMain.handle('sdms:endpoint:save', (_event, value) => {
  const apiBase = normalizeApiBase(value)
  const file = endpointConfigFile()
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const temporary = `${file}.${process.pid}.tmp`
  fs.writeFileSync(temporary, JSON.stringify({ apiBase }, null, 2), { encoding: 'utf8', mode: 0o600 })
  fs.renameSync(temporary, file)
  remoteApiBase = apiBase
  createWindow(remoteApiBase)
  if (endpointSetupWindow && !endpointSetupWindow.isDestroyed()) endpointSetupWindow.close()
  return { saved: true }
})

function stopOwnedApi() {
  if (ownsApiChild && apiChild?.pid !== undefined) apiChild.kill()
  ownsApiChild = false
}

async function registerAppProtocol() {
  if (isDev) return
  const distRoot = path.resolve(app.getAppPath(), 'dist')
  await protocol.handle('sdms', request => {
    const pathname = decodeURIComponent(new URL(request.url).pathname)
    let filePath = path.resolve(distRoot, `.${pathname}`)
    if (filePath !== distRoot && !filePath.startsWith(`${distRoot}${path.sep}`)) {
      return new Response('Not found', { status: 404 })
    }
    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) filePath = path.join(distRoot, 'index.html')
    return electronNet.fetch(pathToFileURL(filePath).toString())
  })
}

function createWindow(apiBase = `http://127.0.0.1:${apiPort}/api`) {
  const win = new BrowserWindow({
    width: 1440, height: 920, minWidth: 1120, minHeight: 720,
    title: appTitle,
    icon: path.join(__dirname, 'assets', 'sdms.ico'),
    backgroundColor: '#102B50',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      devTools: false,
      additionalArguments: [`--sdms-api-base=${apiBase}`]
    }
  })
  win.removeMenu()
  if (isDev) win.loadURL('http://127.0.0.1:5173')
  else win.loadURL('sdms://app/index.html')
}
app.whenReady().then(async () => {
  if (!hasSingleInstanceLock) return
  try {
    await registerAppProtocol()
    if (isDev) {
      await ensureApiBackend()
      createWindow(`http://127.0.0.1:${apiPort}/api`)
    } else {
      remoteApiBase = readRemoteApiBase()
      if (remoteApiBase) createWindow(remoteApiBase)
      else openEndpointSetup()
    }
  } catch (error) {
    dialog.showErrorBox('SDMS could not start', error.message)
    app.quit()
  }
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length) return
    if (isDev) createWindow(`http://127.0.0.1:${apiPort}/api`)
    else { remoteApiBase = readRemoteApiBase(); remoteApiBase ? createWindow(remoteApiBase) : openEndpointSetup() }
  })
})
app.on('before-quit', stopOwnedApi)
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })
app.on('second-instance', () => BrowserWindow.getAllWindows()[0]?.focus())
