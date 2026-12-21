/** Monta um CPF que fecha a conta, para não usar o número de ninguém. */
export function testCpf(base = '123456789'): string {
  const digits = base.split('').map(Number)
  for (const length of [9, 10]) {
    const sum = digits.slice(0, length).reduce((acc, d, i) => acc + d * (length + 1 - i), 0)
    const rest = (sum * 10) % 11
    digits.push(rest === 10 ? 0 : rest)
  }
  return digits.join('')
}
