import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { displayHost, storeOf } from './bookStores.ts'

describe('livrarias conhecidas', () => {
  it('reconhece a livraria pelo domínio e pelos subdomínios dela', () => {
    assert.equal(storeOf('https://www.amazon.com.br/dp/123'), 'Amazon')
    assert.equal(storeOf('https://amazon.co.uk/x'), 'Amazon')
    assert.equal(storeOf('https://pay.hotmart.com/X123'), 'Hotmart')
    assert.equal(storeOf('https://www.estantevirtual.com.br/livro/x'), 'Estante Virtual')
    assert.equal(storeOf('https://WWW.Fnac.PT/livro'), 'Fnac')
    assert.equal(storeOf('https://uk.bookshop.org/p/books/x'), 'Bookshop.org')
  })

  it('não se engana com nome parecido nem com a loja no meio do endereço', () => {
    for (const url of [
      'https://amazon.com.br.loja.example/x',
      'https://fakeamazon.com.br/x',
      'https://amazon-livros.com.br/x',
      'https://loja.example/amazon.com.br',
      'https://hotmart.com.example.org/x',
      'https://editora-exemplo.com.br/design',
      'não é link',
    ]) {
      assert.equal(storeOf(url), null, url)
    }
  })

  it('mostra o domínio sem www', () => {
    assert.equal(displayHost('https://www.editora-exemplo.com.br/livros/design?x=1'), 'editora-exemplo.com.br')
    assert.equal(displayHost('https://pay.hotmart.com/X'), 'pay.hotmart.com')
  })
})
