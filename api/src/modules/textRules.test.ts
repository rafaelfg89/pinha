/** Regras de texto: o que passa por link, nome reservado e ofensa, e o que não pode ser barrado. */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { hasHateTerm, hasOffensiveTerm, looksLikeLink, nameProblem, words } from './textRules.ts'

describe('links', () => {
  it('pega link com e sem esquema, disfarçado, gritado e com letra trocada', () => {
    for (const t of [
      'entra no t.me/grupo', 'discord.gg/abc', 'x.com/fulano', 'wa.me/5511999', 'www.site', 'amazon.com.br', 'AMAZON.COM', 't[.]me/x', 'site (dot) com',
      'https://qualquer', 'loja . shop', 't.Me/grupo', 'Wa.Me/5511999', 'discord.Gg/abc', 'discord.GG', 't .me/grupo', 't. me/grupo', 't．me/x', 't。me/x',
      't.\u200bme/grupo', 't\u200b.me/grupo', 't.mе/grupo', 't{.}me', 't dot me', 'linktr.ee/fulano', 'goo.gl/x', 'forms.gle/x', 'youtu.be/abc', 'fulano@gmail.com',
    ]) {
      assert.ok(looksLikeLink(t), t)
    }
  })

  it('não barra abreviação nem ponto sem espaço', () => {
    for (const t of [
      'Gostei muito.Me lembrou de casa', 'cap.5 é o melhor', 'p.ex. o Bentinho', 'Sr.Silva chegou', 'Gostei. Com certeza', 'li 1.5 capítulos', 'Fim. De novo?', 'e.g. isso',
      'Obs.: amei', 'Li ontem.de novo', 'Terminei o livro.me emocionei', 'Lo leí ayer.es genial', 'o @autora respondeu',
    ]) {
      assert.ok(!looksLikeLink(t), t)
    }
  })
})

describe('nomes', () => {
  it('recusa marca e equipe, mesmo disfarçadas', () => {
    for (const t of ['Pinha Book Suporte', 'ClubeDoPinhaBook', 'P1nh4', 'Studio Araucária', 'Moderação', 'Suporte!', 'Pinha!', 'Admin!', 'Suporte1', 'Pіnha Book', 'Suppørt']) {
      assert.equal(nameProblem(t), 'reserved', t)
    }
  })

  it('recusa palavrão e ofensa, mesmo disfarçados, no diminutivo e no aumentativo', () => {
    for (const t of ['Clube da P0rr4', 'p o r r a', 'Merdaaa', 'fucking readers', 'Clube da Porra!', 'Merda!', 'Pоrra', 'putinha', 'merdinha', 'porrinha', 'putona', 'merdazinha']) {
      assert.equal(nameProblem(t), 'offensive', t)
    }
    assert.equal(nameProblem('ana@mail'), 'link')
  })

  it('aceita nome comum que só tem o pedaço', () => {
    for (const t of [
      'Clube do Pinhão', 'Leituras de Verão', 'Spica', 'Maricá Lê', 'Shiitake e livros', 'Putin e a Rússia', 'Clube do Philip K. Dick', 'Cone de leitura',
      'Assassinato no Expresso', 'Campinha Book Club', 'Clube da Espinha Book', 'Leitores de Araucária', 'Pinhas', 'Clube ADM UFPR', 'Staff da Livraria', 'Kike',
      'Clube do Porão', 'Clube do Cacetinho', 'Spices of India', 'Leituras do Níger', 'iPhone e livros',
    ]) {
      assert.equal(nameProblem(t), null, t)
    }
  })

  it('o rótulo de loja pode dizer "oficial", mas não ofender', () => {
    assert.ok(!hasOffensiveTerm('Loja oficial da editora'))
    assert.ok(hasOffensiveTerm('Loja de merda'))
  })
})

describe('mensagens', () => {
  it('ofensa de ódio é barrada, com pontuação, número, letra trocada ou invisível no meio', () => {
    for (const t of ['some daqui, nigger!', 'niggers!', '!nigger', 'nigger1', 'que n1gger', 'nіgger', 'nig\u200bger', 'niggggger', 'faggots']) {
      assert.ok(hasHateTerm(t), t)
    }
  })

  it('palavra comum, palavrão e termo retomado passam', () => {
    for (const t of [
      'Li um livro sobre o Níger', 'the Niger river', 'Toco fagot', 'os fagotes da orquestra', 'Spices of India', 'a chink in his armor', 'spic and span',
      'Kike dijo que sí', 'que porra de final', 'o viado do livro é o narrador', 'a estrela Spica',
    ]) {
      assert.ok(!hasHateTerm(t), t)
    }
  })

  it('a forma de comparação junta letras soltas e lê número como letra e como separador', () => {
    assert.ok(words('P.O.R.R.A').includes('porra'))
    assert.ok(words('Merda!').includes('merda'))
    assert.ok(words('P1nh4').includes('pinha'))
  })
})
