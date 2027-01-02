/**
 * The hosts that may be asked for a recording: a public dataset on Hugging Face and the store it sends to.
 * Before another one joins, its robots.txt and its terms must let programs download.
 */
const hosts = ['huggingface.co', 'us.aws.cdn.hf.co']

/** Refuses an address on any other host. */
export function allow(url) {
  const { protocol, host } = new URL(url)
  if (protocol !== 'https:' || !hosts.includes(host)) throw Error(`Nothing is fetched from ${protocol}//${host}. Programs may only ask ${hosts.join(' and ')}`)
}

/** The bytes at `url`. Each address on the way is checked before it is asked. */
export async function download(url) {
  for (let hop = 0; hop < 5; hop++) {
    allow(url)
    const reply = await fetch(url, { redirect: 'manual' }), next = reply.headers.get('location')
    if (reply.ok) return Buffer.from(await reply.arrayBuffer())
    if (reply.status < 300 || reply.status >= 400 || !next) throw Error(url + ' answers ' + reply.status)
    url = new URL(next, url).href
  }
  throw Error(url + ' is sent on too often')
}
