const form = document.querySelector('#endpoint-form')
const input = document.querySelector('#apiBase')
const statusBox = document.querySelector('#status')
const testButton = document.querySelector('#test')
const saveButton = document.querySelector('#save')

function showStatus(message, kind = '') {
  statusBox.textContent = message
  statusBox.className = `status ${kind}`.trim()
}

window.sdmsEndpointSetup.getCurrent().then(value => { if (value) input.value = value })

testButton.addEventListener('click', async () => {
  testButton.disabled = true
  showStatus('Checking the HTTPS API and Oracle health…')
  try {
    const result = await window.sdmsEndpointSetup.test(input.value)
    showStatus(result.message, result.ok ? 'ok' : 'error')
  } catch {
    showStatus('The API could not be reached. Check the address and contact your administrator.', 'error')
  } finally { testButton.disabled = false }
})

form.addEventListener('submit', async event => {
  event.preventDefault()
  saveButton.disabled = true
  showStatus('Saving the approved API address…')
  try {
    await window.sdmsEndpointSetup.save(input.value)
  } catch (error) {
    showStatus(error.message || 'The API address could not be saved.', 'error')
    saveButton.disabled = false
  }
})
