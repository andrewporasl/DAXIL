// Dragging pictures in from a web browser: reading the drop, and downloading the picture it names.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { copiedGifAddress, dropPlan, isOutsideDrag } from '../renderer/src/lib/drop.ts'
import { decodeDataUrl, fetchPicture, keepDroppedFiles, saveDroppedPicture, sniffPicture } from '../main/dropped.ts'

const drop = (over = {}) => ({ files: [], uriList: '', html: '', text: '', ...over })
// The smallest real GIF: one transparent pixel.
const GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64')
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')

test('only drags from outside DAXIL are taken as imports', () => {
  assert.ok(isOutsideDrag(['Files']))
  assert.ok(isOutsideDrag(['text/uri-list', 'text/html', 'text/plain']), 'a picture or link from a browser')
  assert.ok(!isOutsideDrag(['application/x-daxil-media', 'text/uri-list']), 'our own media pool, even with a thumbnail address')
  assert.ok(!isOutsideDrag(['text/plain']), 'dragged text is not media')
})

test('a picture dragged from a web page is downloaded from its address', () => {
  // What Chrome offers for an image inside a link: the link, the <img> markup, and no usable file.
  const steps = dropPlan(drop({ uriList: 'https://example.com/post/42', html: '<img alt="cat" src="https://media.example.com/cat.gif?w=1&amp;h=2">' }))
  assert.deepEqual(steps, [{ kind: 'picture', url: 'https://media.example.com/cat.gif?w=1&h=2' }])
  // A data: picture (Google's thumbnails often are) is used as it is.
  assert.deepEqual(dropPlan(drop({ html: "<img src='data:image/gif;base64,R0lG'>" })), [{ kind: 'picture', url: 'data:image/gif;base64,R0lG' }])
  // Only an address in the URI list, when it names a picture.
  assert.deepEqual(dropPlan(drop({ uriList: '# comment\r\nhttps://i.example.com/dance.GIF' })), [{ kind: 'picture', url: 'https://i.example.com/dance.GIF' }])
})

test('a Google Images result brings in the full-size original, not the still thumbnail', () => {
  const original = 'https://media.tenor.com/abc/dance.gif'
  const imgres = `https://www.google.com/imgres?imgurl=${encodeURIComponent(original)}&imgrefurl=${encodeURIComponent('https://tenor.com/view/dance')}&tbnid=x`
  const steps = dropPlan(drop({ uriList: imgres, html: '<img src="https://encrypted-tbn0.gstatic.com/images?q=tbn:abc">', files: [{ path: 'C:\\Temp\\images.jpg', type: 'image/jpeg' }] }))
  assert.deepEqual(steps[0], { kind: 'picture', url: original, referrer: 'https://tenor.com/view/dance' })
  // If the original can't be fetched, the browser's own copy and then the thumbnail are next.
  assert.deepEqual(steps.slice(1), [{ kind: 'files', paths: ['C:\\Temp\\images.jpg'], pictures: [] }, { kind: 'picture', url: 'https://encrypted-tbn0.gstatic.com/images?q=tbn:abc' }])
  // The /imgres link can also be in the markup.
  assert.equal(dropPlan(drop({ html: `<a href="${imgres.replace(/&/g, '&amp;')}"><img src="data:image/jpeg;base64,AA"></a>` }))[0].url, original)
  // A non-web "original" is ignored; what is left is just a link.
  assert.deepEqual(dropPlan(drop({ uriList: 'https://www.google.com/imgres?imgurl=javascript:alert(1)' })).map(step => step.kind), ['link'])
})

test("the browser's copy of the picture is used before its address, except a WebP", () => {
  const html = '<img src="https://media.example.com/cat.gif">'
  assert.deepEqual(dropPlan(drop({ html, files: [{ path: '', type: 'image/gif' }] })).map(step => step.kind), ['files', 'picture'])
  // GIPHY and friends hand Chrome a WebP for a .gif address; asked again for a GIF, they send one.
  assert.deepEqual(dropPlan(drop({ html, files: [{ path: 'C:\\Temp\\cat.webp', type: 'image/webp' }] })).map(step => step.kind), ['picture', 'files'])
  // Files from the file manager are imported as before; pictures without a usable path go by their bytes.
  assert.deepEqual(dropPlan(drop({ files: [{ path: 'D:\\clips\\a.mp4', type: 'video/mp4' }, { path: '', type: 'image/png' }, { path: 'C:\\Temp\\x.jfif', type: 'image/jpeg' }] })),
    [{ kind: 'files', paths: ['D:\\clips\\a.mp4'], pictures: [1, 2] }])
  assert.deepEqual(dropPlan(drop({ files: [{ path: 'D:\\notes.txt', type: 'text/plain' }] })), [{ kind: 'files', paths: ['D:\\notes.txt'], pictures: [] }], 'the importer explains unsupported files')
})

test('a plain link asks to edit or convert it, like pasting one', () => {
  assert.deepEqual(dropPlan(drop({ uriList: 'https://youtu.be/abc', text: 'https://youtu.be/abc' })), [{ kind: 'link', url: 'https://youtu.be/abc' }])
  assert.deepEqual(dropPlan(drop({ text: 'https://youtu.be/abc' })), [{ kind: 'link', url: 'https://youtu.be/abc' }])
  assert.deepEqual(dropPlan(drop({ text: 'see https://youtu.be/abc' })), [])
  assert.deepEqual(dropPlan(drop({ uriList: 'file:///C:/x.png' })), [], 'a local address without the file is nothing')
})

test('"Copy image" of a GIF fetches the animated original', () => {
  assert.equal(copiedGifAddress('<meta charset="utf-8"><img src="https://media.example.com/a.gif?x=1&amp;y=2" alt="">'), 'https://media.example.com/a.gif?x=1&y=2')
  assert.equal(copiedGifAddress('<img src="https://example.com/a.png">'), null)
  assert.equal(copiedGifAddress(''), null)
})

test('pictures are recognised by their bytes, whatever the server calls them', () => {
  assert.equal(sniffPicture(GIF), 'image/gif')
  assert.equal(sniffPicture(PNG), 'image/png')
  assert.equal(sniffPicture(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0])), 'image/jpeg')
  assert.equal(sniffPicture(Buffer.from('RIFF\0\0\0\0WEBPVP8 ')), 'image/webp')
  assert.equal(sniffPicture(Buffer.from('<!doctype html><html>')), null)
  assert.deepEqual(Buffer.from(decodeDataUrl(`data:image/gif;base64,${GIF.toString('base64')}`)), GIF)
  assert.equal(Buffer.from(decodeDataUrl('data:text/plain,a%20b')).toString(), 'a b')
})

test('downloading a dropped picture: real pictures only, within limits', async () => {
  const seen = []
  const server = http.createServer((request, response) => {
    seen.push({ url: request.url, accept: request.headers.accept, referer: request.headers.referer })
    if (request.url === '/cat.gif') { response.writeHead(200, { 'Content-Type': 'application/octet-stream' }); response.end(GIF) }
    else if (request.url === '/moved') { response.writeHead(302, { Location: '/cat.gif' }); response.end() }
    else if (request.url === '/page') { response.writeHead(200, { 'Content-Type': 'text/html' }); response.end('<html>not a picture</html>') }
    else if (request.url === '/big.png') { response.writeHead(200); response.write(PNG); response.end(Buffer.alloc(4096)) }
    else if (request.url === '/slow.gif') { response.writeHead(200); response.write(GIF.subarray(0, 6)) }
    else { response.writeHead(403); response.end() }
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${server.address().port}`
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'daxil drop '))
  try {
    const got = await fetchPicture(`${base}/cat.gif`, fetch, { referrer: 'https://tenor.com/view/x' })
    assert.equal(got.type, 'image/gif', 'sniffed, though served as octet-stream')
    assert.deepEqual(Buffer.from(got.bytes), GIF)
    assert.match(seen[0].accept, /^image\/gif/, 'asks for a GIF first')
    assert.equal(seen[0].referer, 'https://tenor.com/view/x')
    assert.equal((await fetchPicture(`${base}/moved`, fetch)).type, 'image/gif', 'follows redirects')
    await assert.rejects(fetchPicture(`${base}/page`, fetch), /isn't a picture/)
    await assert.rejects(fetchPicture(`${base}/nope`, fetch), /HTTP 403/)
    await assert.rejects(fetchPicture(`${base}/big.png`, fetch, { maxBytes: 1000 }), /too large/)
    await assert.rejects(fetchPicture(`${base}/slow.gif`, fetch, { timeoutMs: 300 }), /took too long/, 'a body that stalls times out too')
    await assert.rejects(fetchPicture('file:///C:/Windows/win.ini', fetch), /from the web/)
    await assert.rejects(fetchPicture('http://127.0.0.1:1/x.gif', fetch), /could not be downloaded/)

    const saved = await saveDroppedPicture(dir, `data:image/png;base64,${PNG.toString('base64')}`, fetch)
    assert.match(path.basename(saved), /^Web image .*\.png$/)
    assert.deepEqual(fs.readFileSync(saved), PNG)
    const savedGif = await saveDroppedPicture(dir, `${base}/cat.gif`, fetch)
    assert.equal(path.extname(savedGif), '.gif')
  } finally {
    server.closeAllConnections?.(); server.close()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test("a browser's temporary copy is kept somewhere that lasts; other files stay where they are", () => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'daxil keep '))
  try {
    const temp = path.join(work, 'temp'), keep = path.join(work, 'kept'), mine = path.join(work, 'mine')
    fs.mkdirSync(path.join(temp, 'chrome'), { recursive: true }); fs.mkdirSync(mine)
    const dragged = path.join(temp, 'chrome', 'dance.gif'), own = path.join(mine, 'clip.mp4')
    fs.writeFileSync(dragged, GIF); fs.writeFileSync(own, 'x')
    const [kept, same] = keepDroppedFiles(keep, [dragged, own], temp)
    assert.equal(same, own)
    assert.equal(path.dirname(kept), keep)
    assert.equal(path.basename(kept), 'dance.gif')
    fs.rmSync(dragged)
    assert.deepEqual(fs.readFileSync(kept), GIF, 'the copy outlives the browser deleting its own')
    fs.writeFileSync(dragged, GIF)
    assert.equal(path.basename(keepDroppedFiles(keep, [dragged], temp)[0]), 'dance (2).gif')
    const video = path.join(temp, 'unzipped.mp4'); fs.writeFileSync(video, 'x')
    assert.deepEqual(keepDroppedFiles(keep, [video], temp), [video], 'a video in the temp folder is used where it is')
  } finally { fs.rmSync(work, { recursive: true, force: true }) }
})
