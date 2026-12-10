export async function api(path, method = 'GET', body) {
  const multipart = body instanceof FormData
  const response = await fetch('/api' + path, {
    method,
    headers: body !== undefined && !multipart ? { 'Content-Type': 'application/json' } : undefined,
    body: multipart ? body : JSON.stringify(body)
  })
  const data = await response.json()
  if (!response.ok) throw Object.assign(new Error(data.error), { status: response.status })
  return data
}
