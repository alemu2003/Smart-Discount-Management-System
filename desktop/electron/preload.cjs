const { contextBridge } = require('electron')
const apiArgument = process.argv.find(value => value.startsWith('--sdms-api-base='))
const apiBase = apiArgument ? apiArgument.slice('--sdms-api-base='.length) : ''
contextBridge.exposeInMainWorld('sdmsDesktop', {
  isDesktop: true,
  appName: 'SDMS | Smart Discount Management System',
  slogan: 'Shop Smart. Save More.',
  apiBase,
  remoteApi: apiBase.startsWith('https://')
})
