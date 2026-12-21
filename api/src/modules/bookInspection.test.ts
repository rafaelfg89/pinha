/**
 * Formato pelos bytes e DRM. Sem banco: é tudo sobre o conteúdo do arquivo.
 *
 * O caso que mais importa é o falso positivo: o embaralhamento de fontes do
 * EPUB mora no mesmo `encryption.xml` que o DRM da Adobe, e confundir os dois
 * recusaria metade dos EPUBs comprados sem DRM.
 */

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { epub, mobi, pdf, zip } from '../test/helpers.ts'
import { bufferReader, createPdfScanner, inspectBook, type BookFormat } from './bookInspection.ts'

async function check(bytes: Buffer, format: BookFormat) {
  let verdict
  if (format === 'pdf') {
    const scanner = createPdfScanner()
    // Pedaços pequenos, para o padrão cair na emenda entre dois deles.
    for (let i = 0; i < bytes.length; i += 7) scanner.feed(bytes.subarray(i, i + 7))
    verdict = scanner.verdict()
  }
  return inspectBook(bufferReader(bytes), format, verdict)
}

const encryptionXml = (algorithm: string, extra = '') =>
  `<encryption xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><EncryptedData><EncryptionMethod Algorithm="${algorithm}"/>${extra}</EncryptedData></encryption>`

describe('inspeção de livros', () => {
  it('PDF aberto e PDF com senha comum passam', async () => {
    assert.deepEqual(await check(pdf(), 'pdf'), { ok: true, format: 'pdf' })
    assert.equal((await check(pdf('<< /Filter /Standard >> /Encrypt 5 0 R'), 'pdf')).ok, true)
  })

  it('PDF com manipulador de DRM não passa, mesmo com o nome partido entre dois pedaços', async () => {
    for (const handler of ['/EBX_HANDLER', '/FOPN_foweb', '/Adobe.APS']) {
      const result = await check(pdf(`<< /Filter ${handler} >> /Encrypt 5 0 R`), 'pdf')
      assert.equal(result.ok, false, handler)
      assert.equal(!result.ok && result.code, 'BOOK_DRM_PROTECTED')
    }
  })

  it('PDF cifrado com manipulador desconhecido é tratado como DRM', async () => {
    const result = await check(pdf('<< /Filter /SomethingElse >> /Encrypt 5 0 R'), 'pdf')
    assert.equal(!result.ok && result.code, 'BOOK_DRM_PROTECTED')
  })

  it('EPUB sem DRM passa, inclusive com fonte embaralhada', async () => {
    assert.equal((await check(epub(), 'epub')).ok, true)
    const fonts = epub([{ name: 'META-INF/encryption.xml', data: encryptionXml('http://www.idpf.org/2008/embedding') }])
    assert.equal((await check(fonts, 'epub')).ok, true)
  })

  it('EPUB com Adobe ADEPT, LCP ou FairPlay não passa', async () => {
    const cases = [
      epub([{ name: 'META-INF/rights.xml', data: '<rights/>' }]),
      epub([{ name: 'META-INF/license.lcpl', data: '{}' }]),
      epub([{ name: 'META-INF/sinf.xml', data: '<sinf/>' }]),
      epub([{ name: 'META-INF/encryption.xml', data: encryptionXml('http://www.w3.org/2001/04/xmlenc#aes128-cbc') }]),
    ]
    for (const book of cases) {
      const result = await check(book, 'epub')
      assert.equal(!result.ok && result.code, 'BOOK_DRM_PROTECTED')
    }
  })

  it('CBZ com entrada cifrada não passa; EPUB declarado como CBZ também não', async () => {
    const locked = zip([{ name: 'page01.jpg', data: 'x', encrypted: true }])
    assert.equal((await check(locked, 'cbz')).ok, false)
    const result = await check(epub(), 'cbz')
    assert.equal(!result.ok && result.code, 'BOOK_FORMAT_MISMATCH')
    assert.equal((await check(zip([{ name: 'page01.jpg', data: 'x' }]), 'cbz')).ok, true)
  })

  it('MOBI aberto passa; com criptografia Mobipocket não', async () => {
    assert.equal((await check(mobi(0), 'mobi')).ok, true)
    assert.equal((await check(mobi(0), 'azw3')).ok, true)
    const locked = await check(mobi(2), 'azw3')
    assert.equal(!locked.ok && locked.code, 'BOOK_DRM_PROTECTED')
  })

  it('FB2 em XML ou zipado passa; TXT binário não', async () => {
    assert.equal((await check(Buffer.from('<?xml version="1.0"?><FictionBook></FictionBook>'), 'fb2')).ok, true)
    assert.equal((await check(zip([{ name: 'livro.fb2', data: '<FictionBook/>' }]), 'fb2')).ok, true)
    assert.equal((await check(Buffer.from('Era uma vez.\n'), 'txt')).ok, true)
    assert.equal((await check(Buffer.from([0x4d, 0x5a, 0x00, 0x01]), 'txt')).ok, false)
  })

  it('ZIP com diretório quebrado é inválido, não aceito por engano', async () => {
    const broken = epub().subarray(0, 200)
    const result = await check(broken, 'epub')
    assert.equal(!result.ok && result.code, 'BOOK_INVALID')
  })
})
