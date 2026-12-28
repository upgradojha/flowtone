import { loadModels } from './separate.mjs'
async function read(file) {
  const res = await fetch(new URL(file, import.meta.url))
  if (!res.ok) throw Error('Missing local asset ' + file)
  return res.arrayBuffer()
}
let busy = Promise.resolve()
const report = (err) =>
  self.postMessage({ type: 'error', error: String(err?.message || err).slice(0, 250) })
const prepared = loadModels(read, !new URL(import.meta.url).searchParams.has('mini'))
prepared.then(() => self.postMessage({ type: 'ready' }), report)
self.onmessage = ({ data: { id, epoch, index, input } }) => {
  busy = busy
    .then(async () => {
      const separate = await prepared
      const result = await separate(input)
      self.postMessage({ type: 'chunk', id, epoch, index, result }, [result.buffer])
    })
    .catch(report)
}
